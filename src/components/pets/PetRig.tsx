import React from 'react';
import { getPetPoseUrl } from '@/data/assets';
import type { PetId, PetPose } from '@/types/game';

interface PetRigProps {
  petId: PetId;
  pose: PetPose;
  /** Optional per-pet animation class applied to the static rig. */
  className?: string;
  style?: React.CSSProperties;
  alt?: string;
}

/**
 * Single source of truth for pet rendering (V2.2: canonical pets only, no dress-up layers).
 * Room, pet detail, codex, plush preview, and dev matrix all render through PetRig.
 */
export const PetRig: React.FC<PetRigProps> = ({
  petId,
  pose,
  className,
  style,
  alt,
}) => {
  return (
    <div
      className={className}
      data-pet-rig={petId}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        ...style,
      }}
    >
      <img
        src={getPetPoseUrl(petId, pose)}
        alt={alt ?? petId}
        draggable={false}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'contain',
          display: 'block',
          pointerEvents: 'none',
          userSelect: 'none',
        }}
      />
    </div>
  );
};
