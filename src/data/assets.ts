import rawManifest from '@/data/assetManifest.json';
import type { AssetManifestEntry, PetId, PetPose } from '@/types/game';

export interface RawManifestShape {
  project: string;
  version: number | string;
  total: number;
  layeredTotal?: number;
  totalBytes: number;
  totalMB: number;
  totalWithLayersBytes?: number;
  totalWithLayersMB?: number;
  assets: AssetManifestEntry[];
  layeredAssets?: AssetManifestEntry[];
}

export const ASSET_MANIFEST = rawManifest as unknown as RawManifestShape;
export const LAYERED_ASSETS: AssetManifestEntry[] = ASSET_MANIFEST.layeredAssets ?? [];

const byId = new Map<string, AssetManifestEntry>();
const layerById = new Map<string, AssetManifestEntry>();
const byPetPose = new Map<string, AssetManifestEntry>();

for (const entry of ASSET_MANIFEST.assets) {
  byId.set(entry.id, entry);
  // V2.1 manifest keeps IDs compatible but no longer mirrors petCode/pose fields.
  // Derive them from the canonical pet_<id>_<breed>_<pose> naming convention.
  const petMatch =
    entry.category === 'pets' ? entry.id.match(/^pet_(c\d{2}|g\d{2})_[a-z]+_(idle|sleep|happy)$/) : null;
  if (petMatch) {
    entry.petCode = petMatch[1] as PetId;
    entry.pose = petMatch[2] as PetPose;
    byPetPose.set(`${entry.petCode}:${entry.pose}`, entry);
  } else if (entry.petCode && entry.pose) {
    byPetPose.set(`${entry.petCode}:${entry.pose}`, entry);
  }
}
for (const entry of LAYERED_ASSETS) {
  layerById.set(entry.id, entry);
}

/**
 * Resolves a public/assets relative path respecting Vite base URL
 * (works on '/', './', and GitHub Pages '/shared-home/').
 */
export function resolvePublicUrl(relPath: string): string {
  const base = import.meta.env.BASE_URL || './';
  const cleanRel = relPath.replace(/^\/+/, '');
  if (base.endsWith('/')) {
    return `${base}${cleanRel}`;
  }
  return `${base}/${cleanRel}`;
}

export function getAssetMeta(id: string): AssetManifestEntry {
  const entry = byId.get(id);
  if (!entry) {
    throw new Error(`Unknown asset id: ${id}`);
  }
  return entry;
}

export function getAssetUrl(id: string): string {
  return resolvePublicUrl(getAssetMeta(id).path);
}

/** Retrieves a derived layer (cloche/pot/scarf/no-collar) that is not one of the 128 official assets. */
export function getLayerAssetMeta(id: string): AssetManifestEntry {
  const entry = layerById.get(id);
  if (!entry) {
    throw new Error(`Unknown layered asset id: ${id}`);
  }
  return entry;
}

export function getLayerAssetUrl(id: string): string {
  return resolvePublicUrl(getLayerAssetMeta(id).path);
}

export function getAssetMetaPaths(): string[] {
  return [...ASSET_MANIFEST.assets, ...LAYERED_ASSETS].map((entry) => entry.path);
}

export function getPetPoseMeta(petId: PetId, pose: PetPose): AssetManifestEntry {
  const entry = byPetPose.get(`${petId}:${pose}`);
  if (!entry) {
    throw new Error(`Unknown pet pose: ${petId}:${pose}`);
  }
  return entry;
}

export function getPetPoseUrl(petId: PetId, pose: PetPose): string {
  return resolvePublicUrl(getPetPoseMeta(petId, pose).path);
}
