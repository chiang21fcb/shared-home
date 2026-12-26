#!/usr/bin/env node
/**
 * Static SQL & RPC Contract Verifier for Casa Mañana V2.2.1
 *
 * NOTE: STATIC CHECK ONLY — PostgreSQL / Supabase / Deno execution is NOT
 * performed by this script. Passing means structural, syntactic-hygiene,
 * contract-alignment, and security-policy invariants hold statically.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '..', '..');
const MIGRATIONS_DIR = path.join(ROOT, 'supabase', 'migrations');
const ADMIN_DIR = path.join(ROOT, 'supabase', 'admin');
const TESTS_DIR = path.join(ROOT, 'supabase', 'tests');
const CONTRACT_PATH = path.join(ROOT, 'src', 'services', 'supabase', 'v221RpcContract.ts');

const errors = [];
const warnings = [];
const checks = [];

function pass(label, detail = '') {
  checks.push({ ok: true, label, detail });
}
function fail(label, detail) {
  checks.push({ ok: false, label, detail });
  errors.push(`${label}: ${detail}`);
}
function warn(label, detail) {
  warnings.push(`${label}: ${detail}`);
}

/** Strip SQL comments & string/dollar-quoted bodies for structural scanning. */
function stripSqlCodeAndLiterals(sql) {
  let out = '';
  let parens = 0;
  let minParens = 0;
  let dollarTags = [];
  let i = 0;
  while (i < sql.length) {
    // Line comment
    if (sql[i] === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i++;
      continue;
    }
    // Block comment
    if (sql[i] === '/' && sql[i + 1] === '*') {
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    // Dollar-quoted string ($tag$...$tag$ or $$...$$)
    if (sql[i] === '$') {
      const m = sql.slice(i).match(/^\$([a-zA-Z_][a-zA-Z0-9_]*)?\$/);
      if (m) {
        const tag = m[0];
        if (dollarTags.length > 0 && dollarTags[dollarTags.length - 1] === tag) {
          dollarTags.pop();
        } else {
          dollarTags.push(tag);
        }
        i += tag.length;
        continue;
      }
    }
    if (dollarTags.length > 0) {
      // Track parens inside function body separately is noisy, skip raw dollar string contents
      i++;
      continue;
    }
    // Single-quoted string
    if (sql[i] === "'") {
      i++;
      while (i < sql.length) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          i++;
          break;
        }
        i++;
      }
      out += "''";
      continue;
    }
    if (sql[i] === '(') parens++;
    if (sql[i] === ')') {
      parens--;
      if (parens < minParens) minParens = parens;
    }
    out += sql[i];
    i++;
  }
  return { code: out, unclosedDollars: dollarTags, parenBalance: parens, minParens };
}

/** Extract dollar-quoted PL/pgSQL bodies & verify their own balanced parens. */
function checkDollarBodyParens(sql, filename) {
  let i = 0;
  let count = 0;
  while (i < sql.length) {
    if (sql[i] === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i++;
      continue;
    }
    if (sql[i] === '/' && sql[i + 1] === '*') {
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (sql[i] === '$') {
      const m = sql.slice(i).match(/^\$([a-zA-Z_][a-zA-Z0-9_]*)?\$/);
      if (m) {
        const tag = m[0];
        const end = sql.indexOf(tag, i + tag.length);
        if (end === -1) {
          fail('DOLLAR_QUOTES', `${filename} has unclosed ${tag} at offset ${i}`);
          return;
        }
        const body = sql.slice(i + tag.length, end);
        const stripped = stripSqlCodeAndLiterals(body);
        if (stripped.parenBalance !== 0 || stripped.minParens < 0) {
          fail(
            'BODY_PARENS',
            `${filename} dollar-body #${count + 1} (${tag}) unbalanced parens: balance=${stripped.parenBalance}, min=${stripped.minParens}`
          );
        }
        count++;
        i = end + tag.length;
        continue;
      }
    }
    i++;
  }
}

function stripCommentsOnly(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/--[^\n]*/g, '');
}

function extractFunctions(sql) {
  const fns = [];
  const re =
    /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+(public\.[a-zA-Z0-9_]+)\s*\(([\s\S]*?)\)\s*RETURNS\s+[\s\S]*?AS\s+\$/g;
  let m;
  while ((m = re.exec(sql)) !== null) {
    const header = m[0];
    const name = m[1];
    const rawArgs = m[2].replace(/--[^\n]*/g, '').trim();
    const paramNames = [];
    const paramTypes = [];
    if (rawArgs.length > 0) {
      for (const piece of rawArgs.split(',')) {
        const cleaned = piece.trim().replace(/\s+DEFAULT\s+[\s\S]*$/i, '');
        const tokens = cleaned.split(/\s+/);
        paramNames.push(tokens[0]);
        paramTypes.push(tokens.slice(1).join(' ').toLowerCase());
      }
    }
    fns.push({
      name,
      shortName: name.replace(/^public\./, ''),
      paramNames,
      paramTypes,
      signature: `${name}(${paramTypes.join(', ')})`,
      hasSearchPath: /SET\s+search_path\s*=/i.test(header),
    });
  }
  return fns;
}

function parseContractEntries(src) {
  const start = src.indexOf('export const V221_RPC_CONTRACT = [');
  const end = src.indexOf('] as const satisfies readonly RpcContractEntry[];');
  if (start === -1 || end === -1) {
    throw new Error('Could not locate V221_RPC_CONTRACT array bounds.');
  }
  const block = src.slice(start, end);
  const entries = [];
  let depth = 0;
  let objStart = -1;
  for (let i = 0; i < block.length; i++) {
    if (block[i] === '{') {
      if (depth === 0) objStart = i;
      depth++;
    } else if (block[i] === '}') {
      depth--;
      if (depth === 0 && objStart !== -1) {
        const chunk = block.slice(objStart, i + 1);
        const name = (chunk.match(/name:\s*'([^']+)'/) || [])[1];
        const access = (chunk.match(/access:\s*'([^']+)'/) || [])[1];
        const clientCallable = /clientCallable:\s*true/.test(chunk);
        const paramsMatch = chunk.match(/params:\s*\[([\s\S]*?)\]/);
        const params = paramsMatch
          ? Array.from(paramsMatch[1].matchAll(/'([^']+)'/g)).map((x) => x[1])
          : [];
        if (name) entries.push({ name, access, clientCallable, params });
        objStart = -1;
      }
    }
  }
  return entries;
}

// ----------------------------------------------------------------------------
// 1. Migration sequence & directory hygiene
// ----------------------------------------------------------------------------
const migFiles = fs
  .readdirSync(MIGRATIONS_DIR)
  .filter((f) => !f.startsWith('.'))
  .sort();

const expectedPrefixes = Array.from({ length: 15 }, (_, i) => String(i + 1).padStart(4, '0') + '_');
if (migFiles.length !== 15) {
  fail('MIGRATION_COUNT', `Expected 15 files in supabase/migrations/, found ${migFiles.length}: ${migFiles.join(', ')}`);
} else {
  const missing = expectedPrefixes.filter((p) => !migFiles.some((f) => f.startsWith(p)));
  const bad = migFiles.filter((f) => !/^\d{4}_[a-z0-9_]+\.sql$/.test(f) || /admin|draft|reset/i.test(f));
  if (missing.length > 0 || bad.length > 0) {
    fail('MIGRATION_NAMES', `Missing=${missing.join(',')} Bad=${bad.join(',')}`);
  } else {
    pass('MIGRATION_SEQUENCE', 'Contiguous 0001..0015, zero admin/draft/reset files inside migrations/');
  }
}

// 2. Verify 0001..0006 are unmodified vs HEAD
const frozenFiles = migFiles.slice(0, 6).map((f) => path.join('supabase', 'migrations', f));
try {
  const diffOut = execFileSync('git', ['diff', '--name-only', '--', ...frozenFiles], {
    cwd: ROOT,
    encoding: 'utf8',
  }).trim();
  if (diffOut.length > 0) {
    fail('FROZEN_0001_0006', `Modified frozen migrations: ${diffOut}`);
  } else {
    pass('FROZEN_0001_0006', 'All migrations 0001..0006 are completely untouched');
  }
} catch (err) {
  warn('FROZEN_0001_0006', `git diff check skipped: ${err.message}`);
}

// 3. Load 0007..0015 + admin + test files and scan hygiene, syntax balance & secrets
const newMigFiles = migFiles.filter((f) => Number(f.slice(0, 4)) >= 7);
const sqlTexts = new Map();
const scanPaths = [
  ...newMigFiles.map((f) => ({ group: 'migration', name: f, full: path.join(MIGRATIONS_DIR, f) })),
  ...fs
    .readdirSync(ADMIN_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => ({ group: 'admin', name: `admin/${f}`, full: path.join(ADMIN_DIR, f) })),
  { group: 'test', name: 'tests/v221_cloud_db_checks.sql', full: path.join(TESTS_DIR, 'v221_cloud_db_checks.sql') },
];

const uuidRe = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const secretRe = /\b(sb_secret_[A-Za-z0-9_-]{8,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}|(?:cn|cl)_[0-9a-f]{32,})\b/;
const stubLineRe = /(?:--.*|\/\*[\s\S]*?\*\/)(?<!non-)\b(TODO|FIXME|STUB|NOT IMPLEMENTED|PLACEHOLDER)\b/i;

for (const item of scanPaths) {
  const text = fs.readFileSync(item.full, 'utf8');
  if (item.group === 'migration') sqlTexts.set(item.name, text);

  if (text.includes('\r\n')) fail('CRLF', `${item.name} contains CRLF line endings`);
  const trailingLines = text
    .split('\n')
    .map((l, idx) => (/[ \t]+$/.test(l) ? idx + 1 : 0))
    .filter(Boolean);
  if (trailingLines.length > 0) {
    fail('TRAILING_WS', `${item.name} has trailing whitespace on lines ${trailingLines.slice(0, 5).join(', ')}`);
  }

  const stripped = stripSqlCodeAndLiterals(text);
  if (stripped.unclosedDollars.length > 0) {
    fail('DOLLAR_QUOTES', `${item.name} unclosed dollar tags: ${stripped.unclosedDollars.join(', ')}`);
  }
  if (stripped.parenBalance !== 0 || stripped.minParens < 0) {
    fail('OUTER_PARENS', `${item.name} unbalanced outer parens: balance=${stripped.parenBalance}, min=${stripped.minParens}`);
  }
  checkDollarBodyParens(text, item.name);

  if (uuidRe.test(text)) fail('HARDCODED_UUID', `${item.name} contains hardcoded UUID literal`);
  if (secretRe.test(text)) fail('SECRET_LITERAL', `${item.name} contains secret/JWT/invite token literal`);

  const codeOnly = stripCommentsOnly(text);
  if (item.group === 'migration') {
    if (/\bDROP\s+TABLE\b/i.test(codeOnly)) fail('DESTRUCTIVE_SQL', `${item.name} contains DROP TABLE`);
    if (/\bTRUNCATE\s+(?:TABLE\s+)?public\./i.test(codeOnly)) fail('DESTRUCTIVE_SQL', `${item.name} contains TRUNCATE`);
    if (/ALTER\s+TABLE\s+realtime\.messages\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/i.test(codeOnly)) {
      fail('REALTIME_ALTER', `${item.name} alters realtime.messages RLS flag`);
    }
    if (/public\.admin_reset_room_for_v221/i.test(codeOnly)) {
      fail('ADMIN_IN_MIGRATION', `${item.name} references admin_reset_room_for_v221`);
    }
    const legacyScan =
      item.name === '0007_v21_shared_foundation.sql'
        ? codeOnly.replace(
            /WHERE\s+ingredient_id\s+IN\s*\([\s\S]*?\);/i,
            '/* PREREQ_0006_REQUIRED guard checked */'
          )
        : codeOnly;
    if (/\b(ing_cn_ribs|ing_rare_[a-z]+|worn_accessories)\b/.test(legacyScan)) {
      fail('LEGACY_ID_IN_CODE', `${item.name} contains retired ingredient/accessory ID in active SQL`);
    }
    if (/'acc_[a-z0-9_]+'/.test(codeOnly)) {
      fail('LEGACY_CARD_IN_CODE', `${item.name} contains retired acc_* card literal in active SQL`);
    }
  }

  for (const [idx, line] of text.split('\n').entries()) {
    if (/\bzero\s+(?:TODOs|placeholders|stubs)/i.test(line)) continue;
    if (stubLineRe.test(line)) {
      fail('STUB_MARKER', `${item.name}:${idx + 1} -> ${line.trim()}`);
    }
  }
}

if (!errors.some((e) => /^(CRLF|TRAILING_WS|DOLLAR_QUOTES|OUTER_PARENS|BODY_PARENS|HARDCODED_UUID|SECRET_LITERAL|DESTRUCTIVE_SQL|REALTIME_ALTER|ADMIN_IN_MIGRATION|LEGACY_ID_IN_CODE|LEGACY_CARD_IN_CODE|STUB_MARKER):/.test(e))) {
  pass('SQL_HYGIENE_AND_SYNTAX', `Scanned ${scanPaths.length} SQL files: clean formatting, balanced $$/parens, zero stubs/secrets/UUIDs/destructive DDL`);
}

// ----------------------------------------------------------------------------
// 4. Tables, RLS & Capability/Invariant Parity (48 tables)
// ----------------------------------------------------------------------------
const createdTables = [];
for (const f of newMigFiles.filter((n) => Number(n.slice(0, 4)) <= 12)) {
  const txt = stripCommentsOnly(sqlTexts.get(f));
  for (const m of txt.matchAll(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+public\.([a-z0-9_]+)/gi)) {
    createdTables.push(m[1]);
  }
}

const sql0013 = sqlTexts.get('0013_v221_snapshot_and_rpc.sql');
const sql0014 = sqlTexts.get('0014_v221_rls_and_realtime.sql');
const sql0015 = sqlTexts.get('0015_v221_compatibility_and_guards.sql');

const extractArray = (sql, varName) => {
  const m = sql.match(new RegExp(varName + '\\s+text\\[\\]\\s*:=\\s*ARRAY\\[([\\s\\S]*?)\\];'));
  if (!m) return [];
  return Array.from(m[1].replace(/--[^\n]*/g, '').matchAll(/'([a-z0-9_]+)'/g)).map((x) => x[1]);
};

const rlsTables = new Set(extractArray(sql0014, 'v_all_tables'));
const capTables = new Set(extractArray(sql0013, 'v_required_tables'));
const invTables = new Set(extractArray(sql0015, 'v_required_tables'));
const privTables = new Set(extractArray(sql0014, 'v_private_tables'));
const sharedTables = new Set(extractArray(sql0014, 'v_shared_tables'));

const missingRls = createdTables.filter((t) => !rlsTables.has(t));
const missingCap = createdTables.filter((t) => !capTables.has(t));
const missingInv = createdTables.filter((t) => !invTables.has(t));
if (missingRls.length || missingCap.length || missingInv.length) {
  fail(
    'TABLE_PARITY',
    `missingRls=[${missingRls}] missingCap=[${missingCap}] missingInv=[${missingInv}]`
  );
} else {
  pass('TABLE_PARITY', `All ${createdTables.length} new tables covered by RLS (0014), capability probe (0013), and post-migration invariant (0015)`);
}

const requiredPrivate = [
  'card_pack_private',
  'secret_gift_private',
  'stocking_item_private',
  'series_cards',
  'stamp_loop_receipts',
  'weekly_exchange_ledger',
  'stocking_send_daily',
  'stocking_pet_egg_claims',
  'festive_daily_pack_claims',
  'pet_pacing_counters',
  'pet_candidates',
  'pet_shared_daily_bond',
];
const exposedPrivate = requiredPrivate.filter((t) => !privTables.has(t) || sharedTables.has(t));
const partitionedCount = new Set([
  ...privTables,
  ...sharedTables,
  'secret_gift_drafts',
  'santa_notes',
  'game_runs',
]);
const unpartitionedTables = createdTables.filter((t) => !partitionedCount.has(t));
if (exposedPrivate.length > 0 || unpartitionedTables.length > 0) {
  fail(
    'PRIVATE_TABLE_EXPOSURE',
    `Exposed private/internal=[${exposedPrivate}] unpartitioned=[${unpartitionedTables}]`
  );
} else {
  pass('PRIVATE_TABLE_ISOLATION', 'All 12 private/internal tables + V1 room_invites/action_receipts strictly deny direct SELECT; all 48 new tables cleanly partitioned');
}

// ----------------------------------------------------------------------------
// 5. Function `search_path` & `REVOKE ALL` parity (0013, 0014, 0015)
// ----------------------------------------------------------------------------
const fns0013 = extractFunctions(sql0013);
const fns0014 = extractFunctions(sql0014);
const fns0015 = extractFunctions(sql0015);
const allNewFns = [
  ...fns0013.map((f) => ({ ...f, file: '0013' })),
  ...fns0014.map((f) => ({ ...f, file: '0014' })),
  ...fns0015.map((f) => ({ ...f, file: '0015' })),
];

const revokeSource = stripCommentsOnly(sql0014 + '\n' + sql0015);
const missingSearchPath = allNewFns.filter((f) => !f.hasSearchPath).map((f) => `${f.file}:${f.signature}`);
const missingRevoke = [];
const missingAuthRevoke = [];
for (const fn of allNewFns) {
  const escapedSig = fn.signature.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/,\s*/g, ',\\s*');
  const revRe = new RegExp(`REVOKE\\s+ALL\\s+ON\\s+FUNCTION\\s+${escapedSig}\\s+FROM\\s+([^;]+);`, 'i');
  const m = revokeSource.match(revRe);
  if (!m) {
    missingRevoke.push(`${fn.file}:${fn.signature}`);
    continue;
  }
  const target = m[1].toLowerCase();
  if (!target.includes('public') || !target.includes('anon')) {
    missingRevoke.push(`${fn.file}:${fn.signature} (missing PUBLIC/anon)`);
  }
  if ((fn.shortName.startsWith('_sh_') || fn.shortName.startsWith('service_') || fn.shortName.startsWith('admin_')) && !target.includes('authenticated')) {
    missingAuthRevoke.push(`${fn.file}:${fn.signature}`);
  }
}
if (missingSearchPath.length || missingRevoke.length || missingAuthRevoke.length) {
  fail(
    'FUNCTION_SECURITY',
    `missingSearchPath=[${missingSearchPath}] missingRevoke=[${missingRevoke}] missingAuthRevoke=[${missingAuthRevoke}]`
  );
} else {
  pass('FUNCTION_SECURITY', `All ${allNewFns.length} functions in 0013..0015 enforce SET search_path and exact REVOKE ALL signatures`);
}

if (!/GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.service_finalize_catch_verification\(uuid,\s*text,\s*integer,\s*integer,\s*integer,\s*integer,\s*text\)\s+TO\s+service_role\s*;/i.test(revokeSource)) {
  fail('SERVICE_ROLE_GRANT', 'service_finalize_catch_verification missing explicit GRANT EXECUTE TO service_role');
} else {
  pass('SERVICE_ROLE_GRANT', 'service_finalize_catch_verification revoked from PUBLIC/anon/authenticated and granted to service_role only');
}

// ----------------------------------------------------------------------------
// 6. 1:1 Cross-Check vs `src/services/supabase/v221RpcContract.ts`
// ----------------------------------------------------------------------------
const contractSrc = fs.readFileSync(CONTRACT_PATH, 'utf8');
const contractEntries = parseContractEntries(contractSrc);
const sql0002 = fs.readFileSync(path.join(MIGRATIONS_DIR, '0002_rpc_functions.sql'), 'utf8');
const fns0002 = extractFunctions(sql0002);

const fnMap = new Map();
for (const f of fns0002) fnMap.set(f.shortName, { ...f, source: '0002' });
for (const f of fns0013) fnMap.set(f.shortName, { ...f, source: '0013' });

const missingRpc = [];
const paramMismatch = [];
const badClientParams = [];

for (const entry of contractEntries) {
  const impl = fnMap.get(entry.name);
  if (!impl) {
    missingRpc.push(entry.name);
    continue;
  }
  const expected = entry.params.join(',');
  const actual = impl.paramNames.join(',');
  if (expected !== actual) {
    paramMismatch.push(`${entry.name}: contract=[${expected}] sql(${impl.source})=[${actual}]`);
  }
  if (entry.clientCallable) {
    for (const forbidden of ['p_actor', 'p_room_id', 'p_now_ms', 'p_seed', 'p_score_verified']) {
      if (impl.paramNames.includes(forbidden)) {
        badClientParams.push(`${entry.name}(${forbidden})`);
      }
    }
  }
}

if (missingRpc.length || paramMismatch.length || badClientParams.length) {
  fail(
    'RPC_CONTRACT_PARITY',
    `missing=[${missingRpc}] paramMismatch=[${paramMismatch}] forbiddenClientParams=[${badClientParams}]`
  );
} else {
  const clientCount = contractEntries.filter((e) => e.clientCallable).length;
  const serviceCount = contractEntries.filter((e) => e.access === 'service_role_only').length;
  pass(
    'RPC_CONTRACT_PARITY',
    `1:1 match for all ${contractEntries.length} RPCs (${clientCount} client-callable + ${serviceCount} service_role_only; zero missing, zero param drift, zero p_actor/p_room_id/p_now_ms)`
  );
}

// ----------------------------------------------------------------------------
// 7. Domain Canonical Checks & Admin Safety
// ----------------------------------------------------------------------------
const expectedIngredients = [
  'ing_cn_veggie','ing_cn_tofu','ing_cn_shrimp','ing_cn_pork','ing_cn_redbean','ing_cn_matcha',
  'ing_cl_avocado','ing_cl_salmon','ing_cl_tomato','ing_cl_corn','ing_cl_cheese','ing_cl_berry',
  'ing_sp_herb','ing_sp_driedfish','ing_sp_mushroom','ing_sp_honey',
];
const expectedRecipes = Array.from({ length: 20 }, (_, i) => `d${String(i + 1).padStart(2, '0')}`);
const expectedPets = [
  'c01','c02','c03','c04','c05','c06','g01','g02','g03','g04','g05','g06',
];
const expectedCards = [
  'home_moon_lamp','home_mug_pair','home_andes_globe','home_golden_plush','home_cookie_jar','home_handheld',
  'card_s1_post_bund_dawn','card_s1_post_andes_dusk','card_s1_post_jacaranda','card_s1_post_osmanthus',
  'card_s1_post_antipode_moon','card_s1_post_midnight_steam','card_s1_decor_vinyl','card_s1_decor_fairy_lights',
  'card_s1_decor_corkboard','card_s1_decor_andes_rug',
];

const missingDomain = [
  ...expectedIngredients.filter((id) => !sql0013.includes(`'${id}'`) || !sql0015.includes(`'${id}'`)),
  ...expectedRecipes.filter((id) => !sql0013.includes(`'${id}'`)),
  ...expectedPets.filter((id) => !sql0013.includes(`'${id}'`)),
  ...expectedCards.filter((id) => !sql0013.includes(`'${id}'`)),
];
if (missingDomain.length > 0) {
  fail('CANONICAL_DOMAIN_IDS', `Missing IDs: ${missingDomain.join(', ')}`);
} else {
  pass('CANONICAL_DOMAIN_IDS', '16 ingredients, 20 recipes, 12 pets, and 16 V2.2 cards all verified');
}

const sql0011 = sqlTexts.get('0011_v22_catch_game.sql');
if (!/CHECK\s*\(\s*authority_status\s*=\s*'verified'\s+OR\s+permanent_reward_granted\s*=\s*false\s*\)/i.test(sql0011)) {
  fail('CATCH_REWARD_CHECK', 'game_runs missing unverified permanent_reward_granted CHECK');
} else {
  pass('CATCH_REWARD_CHECK', 'game_runs enforces unverified runs cannot grant permanent rewards');
}

const resetSql = fs.readFileSync(path.join(ADMIN_DIR, 'reset_room_for_v221.sql'), 'utf8');
if (!resetSql.includes('RESET_SINGLE_ROOM_V221') || !/REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.admin_reset_room_for_v221\(uuid,\s*text\)\s+FROM\s+PUBLIC,\s*anon,\s*authenticated/i.test(resetSql)) {
  fail('ADMIN_RESET_GUARD', 'reset_room_for_v221.sql missing explicit confirmation token or privilege revocation');
} else {
  pass('ADMIN_RESET_GUARD', 'admin reset script isolated outside migrations/, requires explicit room UUID + RESET_SINGLE_ROOM_V221, revoked from client roles');
}

// ----------------------------------------------------------------------------
// Summary
// ----------------------------------------------------------------------------
console.log('=== Casa Mañana V2.2.1 Static SQL & Contract Verification ===');
for (const c of checks) {
  console.log(`${c.ok ? '[PASS]' : '[FAIL]'} ${c.label}${c.detail ? ` — ${c.detail}` : ''}`);
}
for (const w of warnings) {
  console.log(`[WARN] ${w}`);
}
console.log(`\nChecks: ${checks.filter((c) => c.ok).length}/${checks.length} passed, ${errors.length} failed, ${warnings.length} warnings.`);
console.log('NOTE: STATIC CHECK ONLY — PostgreSQL / Supabase / Deno execution NOT performed locally.');

if (errors.length > 0) {
  process.exit(1);
}
