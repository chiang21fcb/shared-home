import React from 'react';
import { getAssetUrl, getLayerAssetUrl } from '@/data/assets';
import LAYERED_DATA from '@/data/v2/layered-assets.json';
import { RECIPES } from '@/data/recipes';
import type { RecipeId } from '@/types/game';

interface MealClocheVisualProps {
  recipeId: RecipeId | null;
  /** Hide the glass on the "lift" beat while keeping the tray, dish and card. */
  showGlass?: boolean;
  /** Warm halo for a meal left for the current seat. */
  glowing?: boolean;
  className?: string;
}

const FOOD = LAYERED_DATA.clocheFoodSafeZone.foodAnchorNorm;

const layerStyle: React.CSSProperties = {
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  objectFit: 'contain',
  pointerEvents: 'none',
};

/**
 * One square local coordinate container for the official cloche layers.
 * All positions derive from the delivery metadata, never from a device pixel offset.
 */
export const MealClocheVisual: React.FC<MealClocheVisualProps> = ({
  recipeId,
  showGlass = true,
  glowing = false,
  className = '',
}) => {
  const dish = recipeId ? RECIPES[recipeId] : null;
  const dishSrc = dish ? getAssetUrl(dish.dishAssetId) : null;

  return (
    <div
      className={`meal-cloche-visual ${className}`.trim()}
      data-meal-cloche="true"
      data-dish-id={recipeId ?? ''}
      data-dish-asset={dish?.dishAssetId ?? ''}
      style={{ position: 'relative', width: '100%', height: '100%', pointerEvents: 'none' }}
    >
      <img
        src={getLayerAssetUrl('obj_meal_cloche_base')}
        alt=""
        aria-hidden="true"
        data-cloche-layer="base"
        style={layerStyle}
      />
      {dishSrc && recipeId && (
        <img
          src={dishSrc}
          alt=""
          aria-hidden="true"
          data-cloche-layer="dish"
          data-dish-id={recipeId}
          style={{
            position: 'absolute',
            // The safe zone's top-left comes from foodAnchorNorm. The image uses
            // object-fit: contain, so every recipe keeps its real proportions and
            // its visible centre stays under the glass dome.
            left: `${(FOOD.cx - FOOD.maxWidth / 2) * 100}%`,
            top: `${(FOOD.bottomY - FOOD.maxHeight) * 100}%`,
            width: `${FOOD.maxWidth * 100}%`,
            height: `${FOOD.maxHeight * 100}%`,
            objectFit: 'contain',
            pointerEvents: 'none',
            filter: 'drop-shadow(0 1px 1px rgba(74, 53, 40, 0.18))',
          }}
        />
      )}
      {showGlass && (
        <img
          src={getLayerAssetUrl('obj_meal_cloche_glass')}
          alt=""
          aria-hidden="true"
          data-cloche-layer="glass"
          style={{
            ...layerStyle,
            filter: glowing
              ? 'drop-shadow(0 0 10px rgba(255, 224, 155, 0.7))'
              : 'drop-shadow(0 2px 4px rgba(74, 53, 40, 0.25))',
          }}
        />
      )}
      <img
        src={getLayerAssetUrl('obj_meal_cloche_card')}
        alt=""
        aria-hidden="true"
        data-cloche-layer="card"
        style={layerStyle}
      />
    </div>
  );
};
