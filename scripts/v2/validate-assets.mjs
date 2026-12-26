#!/usr/bin/env node
/**
 * V2.1 asset validation — intentionally separate from the V1 processing/validation scripts.
 * Validates the 128 official WebPs + 12 derived layers, exact bytes, dimensions, duplicate IDs,
 * runtime paths/casing, the public manifest, the bundled src manifest and the read-only delivery
 * reference copy. Never writes to the delivery package or regenerates any artwork.
 *
 * Usage: node scripts/v2/validate-assets.mjs [--delivery <path>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUBLIC_ROOT = path.join(ROOT, 'public');
const PUBLIC_ASSETS = path.join(PUBLIC_ROOT, 'assets');
const DELIVERY = process.argv.includes('--delivery')
  ? path.resolve(process.argv[process.argv.indexOf('--delivery') + 1])
  : path.resolve(ROOT, '..', 'v2_assets_review2', 'delivery');

const errors = [];
const notes = [];

function fail(message) {
  errors.push(message);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function webpDimensions(buffer) {
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') {
    throw new Error('not a RIFF/WEBP file');
  }
  const chunk = buffer.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    return {
      width: 1 + buffer.readUIntLE(24, 3),
      height: 1 + buffer.readUIntLE(27, 3),
    };
  }
  if (chunk === 'VP8L') {
    const bits = buffer.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8 ') {
    return {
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

const manifestPath = path.join(PUBLIC_ASSETS, 'assets_manifest.json');
const srcManifestPath = path.join(ROOT, 'src', 'data', 'assetManifest.json');
if (!fs.existsSync(manifestPath)) fail('Missing public/assets/assets_manifest.json');
if (!fs.existsSync(srcManifestPath)) fail('Missing src/data/assetManifest.json');
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}

const manifest = readJson(manifestPath);
const srcManifest = readJson(srcManifestPath);
if (JSON.stringify(manifest) !== JSON.stringify(srcManifest)) {
  fail('public/assets/assets_manifest.json and src/data/assetManifest.json differ');
}

const official = manifest.assets ?? [];
const layers = manifest.layeredAssets ?? [];
const all = [...official, ...layers];

if (official.length !== 128) fail(`Expected 128 official assets, got ${official.length}`);
if (layers.length !== 12) fail(`Expected 12 derived layers, got ${layers.length}`);
if (manifest.total !== 128) fail(`Manifest total should be 128, got ${manifest.total}`);
if (manifest.layeredTotal !== 12) fail(`Manifest layeredTotal should be 12, got ${manifest.layeredTotal}`);

const ids = new Set();
const paths = new Set();
let officialBytes = 0;
let layerBytes = 0;

for (const entry of all) {
  if (!entry.id) fail('Asset entry without id');
  if (ids.has(entry.id)) fail(`Duplicate asset id: ${entry.id}`);
  ids.add(entry.id);
  if (!entry.path || !entry.path.endsWith('.webp')) fail(`Bad path for ${entry.id}: ${entry.path}`);
  if (paths.has(entry.path)) fail(`Duplicate path: ${entry.path}`);
  paths.add(entry.path);
  if (!exactPathCase(entry.path)) {
    fail(`Path/casing not found under public/assets exactly: ${entry.path}`);
    continue;
  }
  const disk = path.join(ROOT, 'public', entry.path);
  const buffer = fs.readFileSync(disk);
  if (buffer.length !== entry.fileSize) {
    fail(`${entry.id} byte mismatch: manifest ${entry.fileSize}, disk ${buffer.length}`);
  }
  try {
    const dims = webpDimensions(buffer);
    if (dims.width !== entry.width || dims.height !== entry.height) {
      fail(
        `${entry.id} dimensions mismatch: manifest ${entry.width}x${entry.height}, disk ${dims.width}x${dims.height}`
      );
    }
  } catch (error) {
    fail(`${entry.id} decode header failed: ${error.message}`);
  }
  if (layers.includes(entry)) layerBytes += buffer.length;
  else officialBytes += buffer.length;
}

if (officialBytes !== manifest.totalBytes) {
  fail(`Official total bytes mismatch: manifest ${manifest.totalBytes}, disk ${officialBytes}`);
}
if (manifest.totalWithLayersBytes && officialBytes + layerBytes !== manifest.totalWithLayersBytes) {
  fail(`Total with layers mismatch: manifest ${manifest.totalWithLayersBytes}, disk ${officialBytes + layerBytes}`);
}

// public/assets must contain only the manifest + runtime webp files (no raw PNG/masks/diagnostics).
const unexpected = [];
function walk(dir, rel = '') {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const childRel = rel ? `${rel}/${name}` : name;
    if (fs.statSync(full).isDirectory()) walk(full, childRel);
    else if (name === 'assets_manifest.json') continue;
    else if (!name.endsWith('.webp')) unexpected.push(childRel);
  }
}
walk(PUBLIC_ASSETS);
if (unexpected.length) fail(`Unexpected non-webp files under public/assets: ${unexpected.join(', ')}`);

// Compare with the read-only delivery reference if present.
const deliveryManifestPath = path.join(DELIVERY, 'assets', 'assets_manifest.json');
if (fs.existsSync(deliveryManifestPath)) {
  const deliveryManifest = readJson(deliveryManifestPath);
  if (JSON.stringify(deliveryManifest) !== JSON.stringify(manifest)) {
    fail('public manifest differs from delivery/assets/assets_manifest.json reference');
  }
  const currentManifestBytes = fs.readFileSync(manifestPath);
  const deliveryManifestBytes = fs.readFileSync(deliveryManifestPath);
  if (!currentManifestBytes.equals(deliveryManifestBytes)) {
    fail('manifest bytes differ from the read-only delivery manifest');
  }
  for (const rel of ['metadata/pet-anchors.json', 'metadata/accessory-mappings.json', 'metadata/scene-layout-v2.json', 'metadata/layered-assets.json']) {
    const src = path.join(DELIVERY, rel);
    const dst = path.join(ROOT, 'src', 'data', 'v2', path.basename(rel));
    if (!fs.existsSync(src) || !fs.existsSync(dst)) {
      fail(`Missing metadata copy for ${rel}`);
    } else if (!fs.readFileSync(src).equals(fs.readFileSync(dst))) {
      fail(`Metadata copy differs from delivery: ${path.basename(rel)}`);
    }
  }
  notes.push(`Delivery reference verified read-only: ${path.relative(ROOT, DELIVERY)}`);
} else {
  notes.push('Delivery reference not present; validated project copies only.');
}

const categories = {};
for (const entry of official) categories[entry.category] = (categories[entry.category] ?? 0) + 1;

if (errors.length) {
  console.error('V2.1 ASSET VALIDATION FAILED');
  console.error(errors.join('\n'));
  process.exit(1);
}

console.log('V2.1 ASSET VALIDATION PASS');
console.log(JSON.stringify({
  official: official.length,
  layers: layers.length,
  officialBytes,
  layerBytes,
  totalBytes: officialBytes + layerBytes,
  categories,
  notes,
}, null, 2));
