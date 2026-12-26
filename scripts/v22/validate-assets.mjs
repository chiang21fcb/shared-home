#!/usr/bin/env node
/**
 * V2.2 asset validation — intentionally separate from V2.1 (scripts/v2/validate-assets.mjs).
 * Validates:
 *   - Exact 63 unique V2.2 asset IDs and paths in src/data/v22/assetsManifest.json
 *   - Exact category counts, legacyToGoods mapping, and required metadata fields
 *   - WebP container header decode, actual dimensions, alpha flag parity (54 RGBA / 9 RGB), and bytes
 *   - Exact path casing under public/ (GitHub Pages /shared-home/ safe)
 *   - Special normalized rects: catchMouthRectNorm, 5x hitboxNorm, pinnableInnerRectNorm
 *   - Same-group variant dimension parity and anchor drift <= 2px (winter_tree_1..5 grounded)
 *   - Zero ref_pets_check, raw PNG, zip, html, json, or stray files inside public/assets/v22/
 *   - Read-only byte-for-byte parity with ../v22_assets/delivery when present
 *
 * Usage: node scripts/v22/validate-assets.mjs [--delivery <path>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUBLIC_ROOT = path.join(ROOT, 'public');
const PUBLIC_V22 = path.join(PUBLIC_ROOT, 'assets', 'v22');
const MANIFEST_PATH = path.join(ROOT, 'src', 'data', 'v22', 'assetsManifest.json');
const DELIVERY = process.argv.includes('--delivery')
  ? path.resolve(process.argv[process.argv.indexOf('--delivery') + 1])
  : path.resolve(ROOT, '..', 'v22_assets', 'delivery');

const EXPECTED_CATEGORIES = {
  goods: 12,
  decor: 4,
  fest: 11,
  wrap: 4,
  gifts: 6,
  food: 6,
  catch: 8,
  album: 8,
  stickers: 4,
};

const EXPECTED_LEGACY_TO_GOODS = {
  acc_straw_hat: 'home_moon_lamp',
  acc_sunglasses: 'home_mug_pair',
  acc_matcha_scarf: 'home_andes_globe',
  acc_red_bow: 'home_golden_plush',
  acc_chef_hat: 'home_cookie_jar',
  acc_star_beret: 'home_handheld',
};

const CATCH_DROPS = ['catch_box', 'catch_star', 'catch_cookie', 'catch_candy', 'catch_bauble'];

const errors = [];
const notes = [];

function fail(message) {
  errors.push(message);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function parseWebpHeader(buffer) {
  if (buffer.length < 30) {
    throw new Error(`truncated file (${buffer.length} bytes)`);
  }
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') {
    throw new Error('not a RIFF/WEBP file');
  }
  const riffSize = buffer.readUInt32LE(4) + 8;
  if (riffSize !== buffer.length) {
    throw new Error(`RIFF length mismatch: header ${riffSize}, disk ${buffer.length}`);
  }
  const chunk = buffer.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    const flags = buffer[20];
    return {
      chunk,
      hasAlpha: Boolean(flags & 0x10),
      width: 1 + buffer.readUIntLE(24, 3),
      height: 1 + buffer.readUIntLE(27, 3),
    };
  }
  if (chunk === 'VP8L') {
    const bits = buffer.readUInt32LE(21);
    return {
      chunk,
      hasAlpha: Boolean((bits >> 28) & 0x1),
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }
  if (chunk === 'VP8 ') {
    if (buffer[23] !== 0x9d || buffer[24] !== 0x01 || buffer[25] !== 0x2a) {
      throw new Error('invalid VP8 frame start code');
    }
    return {
      chunk,
      hasAlpha: false,
      width: buffer.readUInt16LE(26) & 0x3fff,
      height: buffer.readUInt16LE(28) & 0x3fff,
    };
  }
  throw new Error(`unsupported WebP chunk ${chunk}`);
}

function exactPathCase(relPath) {
  const parts = relPath.split('/').filter(Boolean);
  let current = PUBLIC_ROOT;
  for (const part of parts) {
    if (!fs.existsSync(current)) return false;
    const entries = fs.readdirSync(current);
    if (!entries.includes(part)) return false;
    current = path.join(current, part);
  }
  return true;
}

function isValidNormRect(rect) {
  if (!rect || typeof rect !== 'object') return false;
  const { x, y, w, h } = rect;
  return (
    [x, y, w, h].every((v) => typeof v === 'number' && Number.isFinite(v)) &&
    x >= 0 &&
    y >= 0 &&
    w > 0 &&
    h > 0 &&
    x + w <= 1.001 &&
    y + h <= 1.001
  );
}

function isValidPixelRect(rect, maxW, maxH) {
  if (!rect || typeof rect !== 'object') return false;
  const { x, y, w, h } = rect;
  return (
    [x, y, w, h].every((v) => typeof v === 'number' && Number.isFinite(v)) &&
    x >= 0 &&
    y >= 0 &&
    w > 0 &&
    h > 0 &&
    x + w <= maxW &&
    y + h <= maxH
  );
}

if (!fs.existsSync(MANIFEST_PATH)) {
  console.error('Missing src/data/v22/assetsManifest.json');
  process.exit(1);
}
if (!fs.existsSync(PUBLIC_V22)) {
  console.error('Missing public/assets/v22 directory');
  process.exit(1);
}

const manifest = readJson(MANIFEST_PATH);
const assets = manifest.assets ?? [];

if (manifest.total !== 63 || assets.length !== 63) {
  fail(`Expected 63 assets, got manifest.total=${manifest.total}, assets.length=${assets.length}`);
}
if (manifest.transparentCount !== 54) {
  fail(`Expected transparentCount=54, got ${manifest.transparentCount}`);
}
if (manifest.opaqueCount !== 9) {
  fail(`Expected opaqueCount=9, got ${manifest.opaqueCount}`);
}

const legacyKeys = Object.keys(manifest.legacyToGoods ?? {}).sort();
const expectedLegacyKeys = Object.keys(EXPECTED_LEGACY_TO_GOODS).sort();
if (JSON.stringify(legacyKeys) !== JSON.stringify(expectedLegacyKeys)) {
  fail(`legacyToGoods keys mismatch: ${legacyKeys.join(', ')}`);
} else {
  for (const [k, v] of Object.entries(EXPECTED_LEGACY_TO_GOODS)) {
    if (manifest.legacyToGoods[k] !== v) {
      fail(`legacyToGoods.${k} mismatch: expected ${v}, got ${manifest.legacyToGoods[k]}`);
    }
  }
}

const ids = new Set();
const paths = new Set();
const byId = new Map();
const groups = new Map();
const categories = {};
let totalBytes = 0;
let rgbaCount = 0;
let rgbCount = 0;

for (const entry of assets) {
  const label = entry.id || '<missing-id>';
  if (!entry.id) fail('Asset entry missing id');
  if (ids.has(entry.id)) fail(`Duplicate asset id: ${entry.id}`);
  ids.add(entry.id);
  byId.set(entry.id, entry);

  for (const key of ['n', 'batch', 'name', 'category', 'file', 'path', 'rawFile', 'width', 'height', 'rawWidth', 'rawHeight', 'bytes', 'alpha', 'bbox', 'bboxNorm', 'anchor', 'qaStatus']) {
    if (entry[key] === undefined || entry[key] === null) {
      fail(`${label}: missing required field "${key}"`);
    }
  }
  if (entry.file !== entry.path) {
    fail(`${label}: file ("${entry.file}") and path ("${entry.path}") must match`);
  }
  if (!/^assets\/v22\/[a-z]+\/[a-z0-9_]+\.webp$/.test(entry.path)) {
    fail(`${label}: invalid normalized runtime path "${entry.path}"`);
  }
  if (paths.has(entry.path)) fail(`Duplicate runtime path: ${entry.path}`);
  paths.add(entry.path);

  if (!isValidPixelRect(entry.bbox, entry.width, entry.height)) {
    fail(`${label}: invalid bbox ${JSON.stringify(entry.bbox)} for ${entry.width}x${entry.height}`);
  }
  if (!isValidNormRect(entry.bboxNorm)) {
    fail(`${label}: invalid bboxNorm ${JSON.stringify(entry.bboxNorm)}`);
  }
  if (
    !Array.isArray(entry.anchor) ||
    entry.anchor.length !== 2 ||
    !entry.anchor.every((v) => typeof v === 'number' && v >= 0 && v <= 1)
  ) {
    fail(`${label}: invalid anchor ${JSON.stringify(entry.anchor)}`);
  }
  if (entry.qaStatus !== 'PASS') {
    fail(`${label}: qaStatus is ${entry.qaStatus}`);
  }

  categories[entry.category] = (categories[entry.category] ?? 0) + 1;
  if (entry.alpha) rgbaCount += 1;
  else rgbCount += 1;

  if (entry.variantGroup) {
    const list = groups.get(entry.variantGroup) ?? [];
    list.push(entry);
    groups.set(entry.variantGroup, list);
  }

  if (!exactPathCase(entry.path)) {
    fail(`${label}: missing or case-mismatched file under public/: ${entry.path}`);
    continue;
  }

  const disk = path.join(PUBLIC_ROOT, entry.path);
  const buffer = fs.readFileSync(disk);
  totalBytes += buffer.length;

  if (buffer.length !== entry.bytes) {
    fail(`${label}: byte mismatch manifest=${entry.bytes}, disk=${buffer.length}`);
  }

  try {
    const info = parseWebpHeader(buffer);
    if (info.width !== entry.width || info.height !== entry.height) {
      fail(`${label}: dimensions mismatch manifest=${entry.width}x${entry.height}, disk=${info.width}x${info.height}`);
    }
    if (info.hasAlpha !== entry.alpha) {
      fail(`${label}: alpha mismatch manifest=${entry.alpha}, webp(${info.chunk})=${info.hasAlpha}`);
    }
  } catch (err) {
    fail(`${label}: WebP decode/header failed: ${err.message}`);
  }
}

if (rgbaCount !== 54 || rgbCount !== 9) {
  fail(`Expected 54 RGBA / 9 RGB entries, got ${rgbaCount} RGBA / ${rgbCount} RGB`);
}
if (totalBytes !== manifest.totalWebpBytes) {
  fail(`Total bytes mismatch: manifest=${manifest.totalWebpBytes}, disk=${totalBytes}`);
}
if (totalBytes > 5 * 1024 * 1024) {
  fail(`Total bytes ${totalBytes} exceeds 5 MiB budget`);
}
for (const [cat, expectedCount] of Object.entries(EXPECTED_CATEGORIES)) {
  if (categories[cat] !== expectedCount) {
    fail(`Category "${cat}" count mismatch: expected ${expectedCount}, got ${categories[cat] ?? 0}`);
  }
}
if (Object.keys(categories).length !== Object.keys(EXPECTED_CATEGORIES).length) {
  fail(`Unexpected categories present: ${Object.keys(categories).join(', ')}`);
}

// Special normalized rect checks
const catchSock = byId.get('catch_sock');
if (!catchSock || !isValidNormRect(catchSock.catchMouthRectNorm) || !isValidPixelRect(catchSock.catchMouthRect, catchSock.width, catchSock.height)) {
  fail('catch_sock missing valid catchMouthRect / catchMouthRectNorm');
}
for (const dropId of CATCH_DROPS) {
  const drop = byId.get(dropId);
  if (!drop || !isValidNormRect(drop.hitboxNorm) || !isValidPixelRect(drop.hitbox, drop.width, drop.height)) {
    fail(`${dropId} missing valid hitbox / hitboxNorm`);
  }
}
const board = byId.get('decor_board_room');
if (!board || !isValidNormRect(board.pinnableInnerRectNorm) || !isValidPixelRect(board.pinnableInnerRect, board.width, board.height)) {
  fail('decor_board_room missing valid pinnableInnerRect / pinnableInnerRectNorm');
}

// Variant group alignment & canvas dimension checks
for (const [groupName, members] of groups.entries()) {
  const base = members[0];
  for (const member of members.slice(1)) {
    if (member.width !== base.width || member.height !== base.height) {
      fail(`Variant group "${groupName}" size mismatch: ${base.id} (${base.width}x${base.height}) vs ${member.id} (${member.width}x${member.height})`);
    }
    const dx = Math.abs(member.anchor[0] - base.anchor[0]) * base.width;
    const dy = Math.abs(member.anchor[1] - base.anchor[1]) * base.height;
    if (dx > 2 || dy > 2) {
      fail(`Variant group "${groupName}" anchor drift > 2px: ${base.id} vs ${member.id} (dx=${dx.toFixed(2)}, dy=${dy.toFixed(2)})`);
    }
  }
}

// Verify winter_tree_1..5 grounded invariants
const treeBase = byId.get('winter_tree_1');
for (let stage = 1; stage <= 5; stage += 1) {
  const tree = byId.get(`winter_tree_${stage}`);
  if (!tree || !treeBase) {
    fail(`Missing winter_tree_${stage}`);
    continue;
  }
  if (tree.width !== 576 || tree.height !== 768) {
    fail(`winter_tree_${stage}: expected 576x768, got ${tree.width}x${tree.height}`);
  }
  if (tree.anchor[0] !== treeBase.anchor[0] || tree.anchor[1] !== treeBase.anchor[1]) {
    fail(`winter_tree_${stage}: anchor mismatch ${JSON.stringify(tree.anchor)} vs ${JSON.stringify(treeBase.anchor)}`);
  }
  const bottomY = tree.bbox.y + tree.bbox.h;
  const baseBottomY = treeBase.bbox.y + treeBase.bbox.h;
  if (Math.abs(bottomY - baseBottomY) > 1) {
    fail(`winter_tree_${stage}: skirt baseline mismatch ${bottomY} vs ${baseBottomY}`);
  }
}

// public/assets/v22 must contain ONLY the exact 63 official .webp files
const forbidden = [];
const diskFiles = [];
function walk(dir, rel = '') {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const childRel = rel ? `${rel}/${name}` : name;
    if (name.toLowerCase().includes('ref_pets_check')) {
      forbidden.push(childRel);
    }
    if (fs.statSync(full).isDirectory()) {
      walk(full, childRel);
    } else {
      diskFiles.push(`assets/v22/${childRel}`);
      if (!name.endsWith('.webp')) {
        forbidden.push(childRel);
      }
    }
  }
}
walk(PUBLIC_V22);
if (forbidden.length) {
  fail(`Forbidden non-runtime files in public/assets/v22: ${forbidden.join(', ')}`);
}
if (diskFiles.length !== 63) {
  fail(`Expected exactly 63 files in public/assets/v22, found ${diskFiles.length}`);
}
for (const file of diskFiles) {
  if (!paths.has(file)) {
    fail(`Unlisted stray file in public/assets/v22: ${file}`);
  }
}

// Read-only parity check with ../v22_assets/delivery
const deliveryMetaPath = path.join(DELIVERY, 'metadata', 'v22_assets.json');
if (fs.existsSync(deliveryMetaPath)) {
  const deliveryMeta = readJson(deliveryMetaPath);
  if (deliveryMeta.total !== manifest.total || deliveryMeta.totalWebpBytes !== manifest.totalWebpBytes) {
    fail('Manifest totals differ from read-only delivery metadata');
  }
  if (JSON.stringify(deliveryMeta.legacyToGoods) !== JSON.stringify(manifest.legacyToGoods)) {
    fail('legacyToGoods differs from read-only delivery metadata');
  }
  const dById = new Map((deliveryMeta.assets ?? []).map((a) => [a.id, a]));
  if (dById.size !== 63) {
    fail(`Expected 63 entries in delivery metadata, got ${dById.size}`);
  }
  for (const entry of assets) {
    const dEntry = dById.get(entry.id);
    if (!dEntry) {
      fail(`${entry.id}: missing in delivery metadata`);
      continue;
    }
    for (const k of ['file', 'rawFile', 'width', 'height', 'bytes', 'alpha', 'variantGroup', 'qaStatus']) {
      if (dEntry[k] !== entry[k]) {
        fail(`${entry.id}: field "${k}" differs from delivery metadata`);
      }
    }
    for (const k of ['bbox', 'bboxNorm', 'anchor', 'catchMouthRect', 'catchMouthRectNorm', 'hitbox', 'hitboxNorm', 'pinnableInnerRect', 'pinnableInnerRectNorm']) {
      if (JSON.stringify(dEntry[k]) !== JSON.stringify(entry[k])) {
        fail(`${entry.id}: field "${k}" differs from delivery metadata`);
      }
    }
    const pubBuf = fs.readFileSync(path.join(PUBLIC_ROOT, entry.path));
    const delFile = path.join(DELIVERY, dEntry.file);
    if (!fs.existsSync(delFile)) {
      fail(`${entry.id}: missing delivery WebP ${delFile}`);
    } else if (!pubBuf.equals(fs.readFileSync(delFile))) {
      fail(`${entry.id}: runtime WebP differs byte-for-byte from delivery copy`);
    }
  }
  notes.push(`Delivery reference verified read-only (byte-for-byte): ${path.relative(ROOT, DELIVERY)}`);
} else {
  notes.push(`Delivery reference not found at ${DELIVERY}; validated project copies only.`);
}

if (errors.length) {
  console.error('V2.2 ASSET VALIDATION FAILED');
  console.error(errors.join('\n'));
  process.exit(1);
}

console.log('V2.2 ASSET VALIDATION PASS');
console.log(
  JSON.stringify(
    {
      total: assets.length,
      rgba: rgbaCount,
      rgb: rgbCount,
      totalBytes,
      totalMiB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
      categories,
      variantGroups: groups.size,
      notes,
    },
    null,
    2
  )
);
