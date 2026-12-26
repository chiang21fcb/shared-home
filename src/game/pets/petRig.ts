import rawAnchors from '@/data/v2/pet-anchors.json';
import { LARGE_DOG_REF_VISUAL_HEIGHT } from '@/data/sceneLayout';
import type { PetId, PetPose } from '@/types/game';

export interface PetPoseAnchorData {
  assetId: string;
  petId: PetId;
  pose: PetPose;
  canvasSize: { width: number; height: number };
  visibleBoundingBox: { x: number; y: number; width: number; height: number };
  groundAnchor: { px: { x: number; y: number }; norm: { x: number; y: number } };
  headAnchor: { px: { x: number; y: number }; norm: { x: number; y: number } };
  headWidthNorm: number;
  eyeAnchor: { px: { x: number; y: number }; norm: { x: number; y: number } };
  eyeDistNorm: number;
  eyeAngleDeg: number;
  neckAnchor: { px: { x: number; y: number }; norm: { x: number; y: number } };
  neckWidthNorm: number;
  poseScale: number;
  displayScale: number;
}

export interface PetAnchorSet {
  petId: PetId;
  zhName: string;
  displayScale: number;
  earType: string;
  hasBuiltInCollar: boolean;
  collarlessLayerPrefix: string | null;
  poses: Record<PetPose, PetPoseAnchorData>;
}

interface RawPetAnchors {
  referenceLargeDogVisualHeight1344x756: number;
  pets: Record<PetId, PetAnchorSet>;
}

export const PET_ANCHORS_V2 = rawAnchors as unknown as RawPetAnchors;

export function getPetAnchorSet(petId: PetId): PetAnchorSet {
  const data = PET_ANCHORS_V2.pets[petId];
  if (!data) throw new Error(`Missing pet anchors for ${petId}`);
  return data;
}

export function getPetPoseAnchor(petId: PetId, pose: PetPose): PetPoseAnchorData {
  return getPetAnchorSet(petId).poses[pose];
}

/**
 * Canvas box in 1344x756 scene pixels. Calibrated against the idle visible bbox so a
 * large dog renders at 114px visual height, then poseScale gently keeps 3 poses coherent.
 * V2.2 removes all pet wearables/accessories/collar-swaps while preserving real scale & foot anchors.
 */
export function computePetCanvasPx(petId: PetId, pose: PetPose): number {
  const set = getPetAnchorSet(petId);
  const idle = set.poses.idle;
  const poseData = set.poses[pose];
  const idleCanvasPx =
    LARGE_DOG_REF_VISUAL_HEIGHT *
    set.displayScale *
    (idle.canvasSize.height / idle.visibleBoundingBox.height);
  return idleCanvasPx * poseData.poseScale;
}
