import rawManifest from '@/data/assetManifest.json';
import type { AssetManifestEntry, PetId, PetPose } from '@/types/game';

interface RawManifestShape {
  project: string;
  version: number;
  total: number;
  totalBytes: number;
  totalMB: number;
  assets: AssetManifestEntry[];
}

export const ASSET_MANIFEST = rawManifest as unknown as RawManifestShape;

const byId = new Map<string, AssetManifestEntry>();
const byPetPose = new Map<string, AssetManifestEntry>();

for (const entry of ASSET_MANIFEST.assets) {
  byId.set(entry.id, entry);
  if (entry.petCode && entry.pose) {
    byPetPose.set(`${entry.petCode}:${entry.pose}`, entry);
  }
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
