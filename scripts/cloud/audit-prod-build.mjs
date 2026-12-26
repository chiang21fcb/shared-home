#!/usr/bin/env node
/**
 * Production & offline build auditor for Casa Mañana V2.2.1.
 * Usage:
 *   node scripts/cloud/audit-prod-build.mjs [targetDir=dist] [--expected-base=/shared-home/] [--check-missing-config]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const targetArg = args.find((a) => !a.startsWith('--')) ?? 'dist';
const expectedBaseArg = args.find((a) => a.startsWith('--expected-base='));
const expectedBaseRaw = expectedBaseArg ? expectedBaseArg.slice('--expected-base='.length).trim() : null;
const expectedBase = expectedBaseRaw
  ? expectedBaseRaw.endsWith('/')
    ? expectedBaseRaw
    : `${expectedBaseRaw}/`
  : null;
const checkMissingConfig = args.includes('--check-missing-config');

const targetDir = path.resolve(process.cwd(), targetArg);
const errors = [];
const warnings = [];

function fail(msg) {
  errors.push(msg);
}

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

if (!fs.existsSync(targetDir)) {
  console.error(`AUDIT FAIL: Build directory not found: ${targetDir}`);
  process.exit(1);
}

const allFiles = walkFiles(targetDir);
const relFiles = allFiles.map((f) => path.relative(targetDir, f).replace(/\\/g, '/'));

// 1. Required entry artifacts
for (const req of ['index.html', 'manifest.webmanifest', 'sw.js', 'sw-offline-cleanup.js']) {
  if (!relFiles.includes(req)) {
    fail(`Missing required artifact: ${req}`);
  }
}

// 2. Zero retired dress-up/accessory or reference asset files shipped
for (const rel of relFiles) {
  if (
    rel.startsWith('assets/accessories/') ||
    rel.startsWith('assets/layers/acc_') ||
    rel.includes('_nocollar') ||
    rel.includes('ref_pets_check')
  ) {
    fail(`Retired or reference asset leaked into build output: ${rel}`);
  }
}

// 3. Validate sw.js syntax, closure hygiene, and NetworkOnly Supabase rule
const swPath = path.join(targetDir, 'sw.js');
if (fs.existsSync(swPath)) {
  try {
    execFileSync(process.execPath, ['--check', swPath], { stdio: 'pipe' });
  } catch (err) {
    fail(`sw.js syntax check failed: ${err.message}`);
  }
  const swText = fs.readFileSync(swPath, 'utf8');
  if (/\bisOffline\b/.test(swText)) {
    fail('sw.js contains unserialized closure variable "isOffline"');
  }
  if (!swText.includes('supabase')) {
    fail('sw.js is missing Supabase NetworkOnly runtime caching rule');
  }
  if (!swText.includes('sw-offline-cleanup.js')) {
    fail('sw.js does not import sw-offline-cleanup.js');
  }
}

// 3b. Eviction helper must force a one-shot takeover and must not unregister.
const cleanupPath = path.join(targetDir, 'sw-offline-cleanup.js');
if (fs.existsSync(cleanupPath)) {
  const cleanupText = fs.readFileSync(cleanupPath, 'utf8');
  if (!cleanupText.includes('skipWaiting')) {
    fail('sw-offline-cleanup.js must skipWaiting so prompt-mode workers cannot pin the old app');
  }
  if (!cleanupText.includes('clients.claim')) {
    fail('sw-offline-cleanup.js must clients.claim() after cache eviction');
  }
  if (!cleanupText.includes('casa-manana-sw-eviction-v221')) {
    fail('sw-offline-cleanup.js is missing the one-shot eviction flag cache name');
  }
  if (/\.unregister\s*\(/.test(cleanupText)) {
    fail('sw-offline-cleanup.js must not unregister the service worker');
  }
}

// 4. Validate manifest.webmanifest & icon resolution
const manifestPath = path.join(targetDir, 'manifest.webmanifest');
if (fs.existsSync(manifestPath)) {
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (!manifest.name || !manifest.start_url || !manifest.scope) {
      fail('manifest.webmanifest missing name/start_url/scope');
    }
    if (expectedBase && expectedBase !== './' && manifest.scope !== expectedBase) {
      fail(`manifest.webmanifest scope "${manifest.scope}" !== expected "${expectedBase}"`);
    }
    if (!Array.isArray(manifest.icons) || manifest.icons.length === 0) {
      fail('manifest.webmanifest has no icons');
    } else {
      for (const icon of manifest.icons) {
        const clean = String(icon.src || '').replace(/^\.?\//, '');
        if (!relFiles.includes(clean)) {
          fail(`manifest icon missing in build output: ${icon.src}`);
        }
      }
    }
  } catch (err) {
    fail(`manifest.webmanifest invalid JSON: ${err.message}`);
  }
}

// 5. Validate index.html local refs & base path
const indexPath = path.join(targetDir, 'index.html');
if (fs.existsSync(indexPath)) {
  const html = fs.readFileSync(indexPath, 'utf8');
  const attrRe = /\b(?:src|href)="([^"]+)"/g;
  let m;
  while ((m = attrRe.exec(html)) !== null) {
    const ref = m[1];
    if (/^(?:https?:|data:|mailto:|#)/.test(ref)) continue;
    if (expectedBase && expectedBase !== './') {
      if (ref.startsWith('./')) {
        const rel = ref.slice(2).split(/[?#]/)[0];
        if (rel && !relFiles.includes(rel)) {
          fail(`index.html relative asset "${ref}" does not exist in build output`);
        }
        continue;
      }
      if (!ref.startsWith(expectedBase)) {
        fail(`index.html asset "${ref}" does not use expected base "${expectedBase}"`);
        continue;
      }
      const rel = ref.slice(expectedBase.length).split(/[?#]/)[0];
      if (rel && !relFiles.includes(rel)) {
        fail(`index.html asset "${ref}" does not exist in build output`);
      }
    } else {
      const rel = ref.replace(/^\.?\//, '').split(/[?#]/)[0];
      if (rel && !relFiles.includes(rel)) {
        fail(`index.html asset "${ref}" does not exist in build output`);
      }
    }
  }
}

// 6. Scan JS/CSS/HTML bundles for DEV leaks & real secrets
const DEV_PATTERNS = [
  'DEV 时差调试台',
  'DevTimezonePanel',
  'DevClocheMatrix',
  'DevPetMatrix',
  'V2.2.1 慢养',
  'dev=pet-matrix',
];
const SECRET_PATTERNS = [
  /sb_secret_[A-Za-z0-9_-]{8,}/,
  /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/,
  /cn_feb06[A-Za-z0-9_-]*/,
  /cl_e03f[A-Za-z0-9_-]*/,
  /eyJ[A-Za-z0-9_-]{24,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}/,
];

let foundMissingConfigCopy = false;
const textFiles = allFiles.filter((f) => /\.(js|mjs|css|html|json|webmanifest)$/i.test(f));
for (const file of textFiles) {
  const rel = path.relative(targetDir, file).replace(/\\/g, '/');
  const content = fs.readFileSync(file, 'utf8');
  for (const needle of DEV_PATTERNS) {
    if (content.includes(needle)) {
      fail(`DEV debug leak "${needle}" found in ${rel}`);
    }
  }
  for (const re of SECRET_PATTERNS) {
    if (re.test(content)) {
      fail(`Potential secret pattern ${re} found in ${rel}`);
    }
  }
  // Reject any service_role key/role/reference except the two known harmless client literals:
  // (a) supabaseClient.ts defensive check `.includes("service_role")`
  // (b) v221RpcContract.ts enum literal `"service_role_only"`
  const serviceRoleCheckText = content
    .replaceAll('.includes("service_role")', '')
    .replaceAll(".includes('service_role')", '')
    .replaceAll('service_role_only', '');
  if (/service_role/i.test(serviceRoleCheckText)) {
    fail(`Forbidden "service_role" reference found in ${rel}`);
  }
  if (
    content.includes('missingConfig') ||
    content.includes('尚未配置云端连接') ||
    content.includes('Falta configurar la conexión')
  ) {
    foundMissingConfigCopy = true;
  }
}

if (checkMissingConfig && !foundMissingConfigCopy) {
  fail('Missing-config hard error screen copy not found in cloud build bundle');
}

// 7. Quick V2.2 first-paint asset presence check
for (const fp of [
  'assets/v22/goods/home_moon_lamp.webp',
  'assets/v22/goods/home_mug_pair.webp',
  'assets/v22/fest/winter_tree_1.webp',
  'assets/v22/catch/catch_backdrop.webp',
]) {
  if (!relFiles.includes(fp)) {
    warnings.push(`Expected V2.2 first-paint asset missing: ${fp}`);
  }
}

if (warnings.length > 0) {
  for (const w of warnings) console.warn(`WARN: ${w}`);
}

if (errors.length > 0) {
  console.error(`PROD BUILD AUDIT FAIL (${errors.length} issue(s)) for ${targetArg}:`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(
  `PROD BUILD AUDIT PASS: dir=${targetArg}, files=${relFiles.length}, base=${expectedBase ?? 'auto'}, checkMissingConfig=${checkMissingConfig}`
);
