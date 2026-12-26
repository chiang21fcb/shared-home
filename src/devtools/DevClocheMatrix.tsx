import React from 'react';
import { MealClocheVisual } from '@/components/kitchen/MealClocheVisual';
import { RECIPE_LIST } from '@/data/recipes';
import { pickText } from '@/i18n';

/**
 * DEV-only: render all 20 dishes through the exact shared MealClocheVisual
 * used by the 1F scene and the cloche drawer.
 */
export const DevClocheMatrix: React.FC = () => (
  <div className="dev-matrix-page">
    <header className="dev-matrix-head">
      <h1>V2.1 餐桌餐罩 × 20 道料理矩阵</h1>
      <p>
        正式 MealClocheVisual × 正式 clocheFoodSafeZone 锚点；20 道菜逐一做 DOM、资源 ID、
        透明图可见中心、防越界与卡片/贴纸检查。此页只在 DEV 入口出现，不影响正式房间。
      </p>
    </header>
    <div className="dev-matrix-grid">
      {RECIPE_LIST.map((recipe) => (
        <div
          key={recipe.id}
          className="dev-matrix-cell"
          data-cloche-matrix={recipe.id}
        >
          <div className="dev-matrix-stage" style={{ width: 112, height: 112 }}>
            <MealClocheVisual recipeId={recipe.id} glowing />
          </div>
          <div className="dev-matrix-label">
            {recipe.code} · {pickText(recipe.name, 'zh-CN')}
            <br />
            {recipe.id} · {recipe.dishAssetId}
          </div>
        </div>
      ))}
    </div>
  </div>
);

export default DevClocheMatrix;
