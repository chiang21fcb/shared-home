#!/usr/bin/env python3
"""
Phase 1 Preview & Report Generator
Generates:
  1. previews/assets-review.html — self-contained interactive visual QA page (works both via HTTP server and direct file:// open)
  2. previews/reports/phase1-assets-report.md — human-readable processing report
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parents[2]
OUT_MANIFEST_PATH = PROJECT_ROOT / "public" / "assets" / "assets_manifest.json"
VALIDATION_PATH = PROJECT_ROOT / "work" / "diagnostics" / "validation_report.json"
PREVIEW_HTML_PATH = PROJECT_ROOT / "previews" / "assets-review.html"
REPORT_MD_PATH = PROJECT_ROOT / "previews" / "reports" / "phase1-assets-report.md"


def fmt_kb(n_bytes: int) -> str:
    if n_bytes >= 1024 * 1024:
        return f"{n_bytes / (1024 * 1024):.2f} MB"
    return f"{n_bytes / 1024:.1f} KB"


def write_markdown_report(manifest: dict[str, Any], validation: dict[str, Any]) -> None:
    REPORT_MD_PATH.parent.mkdir(parents=True, exist_ok=True)
    lines: list[str] = [
        "# 阶段 1 素材处理与抠图压缩报告",
        "",
        "## 一、总体处理统计",
        "",
        f"- **素材总数**：{manifest['total']} 张",
        f"- **成功数量**：{manifest['total'] - validation['errorCount']} 张",
        f"- **失败数量**：{validation['errorCount']} 张",
        f"- **校验警告**：{validation['warningCount']} 条",
        f"- **原始总大小**：{manifest['originalTotalMB']:.2f} MB（`{manifest['originalTotalBytes']:,}` bytes）",
        f"- **处理后 WebP 总大小**：{manifest['totalMB']:.2f} MB（`{manifest['totalBytes']:,}` bytes）",
        f"- **总压缩率**：{(1.0 - manifest['totalBytes'] / manifest['originalTotalBytes']) * 100:.1f}%",
        f"- **本地验收页路径**：`previews/assets-review.html`",
        "",
        "## 二、各分类体积统计",
        "",
        "| 分类 | 数量 | 原始大小 | WebP 大小 | 节省体积 |",
        "| :--- | :---: | :---: | :---: | :---: |",
    ]

    cat_order = [
        "bg",
        "sky",
        "pets",
        "objects",
        "trinkets",
        "ingredients",
        "dishes",
        "ui_stamps",
        "ui_bubbles",
    ]
    for cat in cat_order:
        if cat not in manifest["categories"]:
            continue
        s = manifest["categories"][cat]
        lines.append(
            f"| `{cat}` | {s['count']} | {s['rawMB']:.2f} MB | {s['webpMB']:.2f} MB | -{s['savedPercent']:.1f}% |"
        )

    lines.extend(
        [
            "",
            "## 三、高风险与重点素材处理说明",
            "",
            "| 素材 ID | 中文名 | 尺寸 | 原始 → WebP | 处理方式与重点说明 |",
            "| :--- | :--- | :---: | :---: | :--- |",
        ]
    )

    for a in manifest["assets"]:
        if a.get("isHighRisk"):
            lines.append(
                f"| `{a['id']}` | {a['zhName']} | {a['width']}×{a['height']} | "
                f"{fmt_kb(a['originalFileSize'])} → {fmt_kb(a['fileSize'])} | {a.get('notes') or a['processing'].get('specialMode', '')} |"
            )

    lines.extend(
        [
            "",
            "## 四、透明重建与技术声明",
            "",
            "- 12 张原生透明 UI 素材（`ui_stamps` / `ui_bubbles`）未执行二次去白，完整保留原有贴纸白边与原始透明通道，采用预乘 Alpha Float32 Lanczos 重采样缩放至 `256×256`。",
            "- 91 张独立白底/米白底素材均采用画布边缘采样 + 4 连通轮廓保护泛洪 + 人工核验镂空孔洞（锅耳、篮柄、围巾环、松果结、盆栽叶隙等）+ 边缘前景色反解去白边（Color Unmixing），绝不使用全局删白。",
            "- **`obj_meal_cloche`（玻璃餐罩）说明**：原始素材为纯白底 PNG，玻璃透明度信息在合成白底时已不可逆丢失；本脚本采用局部区域遮罩与反光/蒸汽分离方案**重建**了上方玻璃罩的半透明质感与白色弧形反光，并挖通左右木托盘提手镂空，使其在白天与夜景深色背景下均能自然透出房间光影。",
            "- **`trinket_fish_cookie`（小鱼饼干）说明**：原始底色为浅米白纸纹（中位 RGB 约 `[249, 248, 243]`），已单独按实际纸纹底色与噪声分布去底，内部白色釉面高光完整保留。",
            "",
            "## 五、需要人工确认的项目",
            "",
        ]
    )

    if validation["warnings"]:
        for w in validation["warnings"]:
            lines.append(f"- ⚠️ {w}")
    else:
        lines.append("- 自动校验未发现错误或异常警告。")

    lines.extend(
        [
            "- 请在 `previews/assets-review.html` 中切换到 **深靛蓝底（`#23304A`）** 与 **纯黑底（`#000000`）** 重点目检：",
            "  1. 纯白萨摩耶三态（`pet_g05_samoyed_*`）白毛边缘与耳朵/尾巴完整度。",
            "  2. 玻璃餐罩（`obj_meal_cloche`）在夜景餐桌上的玻璃通透感与白色反光。",
            "  3. 慢炖锅（`obj_pot_cooking`）与热菜（`dish_d09`, `dish_d17`, `dish_d18`, `dish_d19`）的热气卷纹与星点保留。",
            "  4. 毛球（`obj_dust_bunny`）细碎毛丝边缘及小鱼饼干（`trinket_fish_cookie`）米白纸纹清除度。",
            "  5. 12 只宠物同屏统一比例与三态脚底对齐基准。",
            "",
        ]
    )

    REPORT_MD_PATH.write_text("\n".join(lines), encoding="utf-8")


HTML_TEMPLATE = r"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>我们的小家 · 阶段 1 素材抠图与 WebP 验收台</title>
  <style>
    :root {
      --bg-page: #FAF3E3;
      --bg-card: #FFFDF8;
      --ink: #4A3528;
      --ink-soft: #7B604E;
      --border: #E2D2BC;
      --accent: #D98A5F;
      --accent-green: #6E9C59;
      --shadow: 0 6px 20px rgba(74, 53, 40, 0.08);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, -apple-system, sans-serif;
      background: var(--bg-page);
      color: var(--ink);
      line-height: 1.5;
    }
    header {
      position: sticky;
      top: 0;
      z-index: 50;
      background: rgba(250, 243, 227, 0.94);
      backdrop-filter: blur(8px);
      border-bottom: 1.5px solid var(--border);
      padding: 14px 20px;
    }
    .header-inner {
      max-width: 1480px;
      margin: 0 auto;
      display: flex;
      flex-wrap: wrap;
      gap: 12px 18px;
      align-items: center;
      justify-content: space-between;
    }
    h1 {
      margin: 0;
      font-size: 20px;
      font-weight: 700;
      letter-spacing: 0.3px;
    }
    .subtitle {
      font-size: 13px;
      color: var(--ink-soft);
    }
    .controls {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .pill-group {
      display: inline-flex;
      background: #EFE4CE;
      padding: 3px;
      border-radius: 999px;
      border: 1px solid var(--border);
      gap: 2px;
    }
    .pill {
      border: none;
      background: transparent;
      color: var(--ink);
      padding: 5px 11px;
      border-radius: 999px;
      font-size: 12.5px;
      cursor: pointer;
      transition: all 0.15s ease;
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .pill:hover { background: rgba(255,255,255,0.6); }
    .pill.active {
      background: #4A3528;
      color: #FAF3E3;
      font-weight: 600;
    }
    .swatch {
      width: 12px;
      height: 12px;
      border-radius: 50%;
      border: 1px solid rgba(74,53,40,0.35);
      display: inline-block;
    }
    .swatch.checker {
      background-image:
        linear-gradient(45deg, #ccc 25%, transparent 25%),
        linear-gradient(-45deg, #ccc 25%, transparent 25%),
        linear-gradient(45deg, transparent 75%, #ccc 75%),
        linear-gradient(-45deg, transparent 75%, #ccc 75%);
      background-size: 8px 8px;
      background-position: 0 0, 0 4px, 4px -4px, -4px 0;
      background-color: #fff;
    }
    main {
      max-width: 1480px;
      margin: 0 auto;
      padding: 18px 20px 64px;
    }
    .stats-bar {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
      gap: 12px;
      margin-bottom: 22px;
    }
    .stat-card {
      background: var(--bg-card);
      border: 1.5px solid var(--border);
      border-radius: 14px;
      padding: 12px 16px;
      box-shadow: var(--shadow);
    }
    .stat-label { font-size: 12px; color: var(--ink-soft); }
    .stat-value { font-size: 22px; font-weight: 700; margin-top: 2px; }
    .stat-sub { font-size: 12px; color: var(--accent-green); }

    .section-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 18px;
      border-bottom: 1.5px solid var(--border);
      padding-bottom: 12px;
    }
    .tab-btn {
      border: 1.5px solid var(--border);
      background: var(--bg-card);
      color: var(--ink);
      padding: 8px 15px;
      border-radius: 12px;
      font-size: 13.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .tab-btn.active {
      background: #4A3528;
      color: #FAF3E3;
      border-color: #4A3528;
    }

    .panel { display: none; }
    .panel.active { display: block; }

    /* Surface background classes */
    .surface-checker {
      background-color: #f4f4f4;
      background-image:
        linear-gradient(45deg, #dcdcdc 25%, transparent 25%),
        linear-gradient(-45deg, #dcdcdc 25%, transparent 25%),
        linear-gradient(45deg, transparent 75%, #dcdcdc 75%),
        linear-gradient(-45deg, transparent 75%, #dcdcdc 75%);
      background-size: 20px 20px;
      background-position: 0 0, 0 10px, 10px -10px, -10px 0;
    }
    .surface-black { background: #000000; }
    .surface-indigo { background: #23304A; }
    .surface-wood { background: #8C5A3C; }
    .surface-cream { background: #FAF3E3; }

    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      margin-bottom: 16px;
      background: var(--bg-card);
      padding: 12px 14px;
      border-radius: 14px;
      border: 1.5px solid var(--border);
    }
    .search-input {
      flex: 1 1 240px;
      padding: 8px 12px;
      border-radius: 10px;
      border: 1.5px solid var(--border);
      background: #FFFDF8;
      color: var(--ink);
      font-size: 13.5px;
      outline: none;
    }
    .search-input:focus { border-color: var(--accent); }
    .cat-filters {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .cat-chip {
      border: 1px solid var(--border);
      background: #FAF3E3;
      color: var(--ink);
      padding: 5px 10px;
      border-radius: 999px;
      font-size: 12px;
      cursor: pointer;
    }
    .cat-chip.active {
      background: #D98A5F;
      color: #fff;
      border-color: #D98A5F;
      font-weight: 600;
    }
    .toggle-label {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12.5px;
      cursor: pointer;
      user-select: none;
      padding: 4px 8px;
      border-radius: 8px;
      background: #F4EAD8;
    }

    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
      gap: 14px;
    }
    .grid.compare-mode {
      grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
    }
    .card {
      background: var(--bg-card);
      border: 1.5px solid var(--border);
      border-radius: 14px;
      overflow: hidden;
      box-shadow: var(--shadow);
      display: flex;
      flex-direction: column;
      cursor: pointer;
      transition: transform 0.14s ease, border-color 0.14s ease;
    }
    .card:hover {
      transform: translateY(-2px);
      border-color: var(--accent);
    }
    .card.high-risk {
      border-color: #D98A5F;
    }
    .card-stage {
      height: 210px;
      display: flex;
      align-items: center;
      justify-content: center;
      position: relative;
      padding: 10px;
      overflow: hidden;
    }
    .card-stage.split {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px;
      padding: 6px;
    }
    .split-pane {
      height: 196px;
      display: flex;
      align-items: center;
      justify-content: center;
      position: relative;
      border-radius: 8px;
      overflow: hidden;
    }
    .split-tag {
      position: absolute;
      top: 5px;
      left: 5px;
      font-size: 10.5px;
      padding: 2px 6px;
      border-radius: 6px;
      background: rgba(74, 53, 40, 0.78);
      color: #FAF3E3;
    }
    .card-stage img {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
      display: block;
    }
    .badge-risk {
      position: absolute;
      top: 8px;
      right: 8px;
      font-size: 11px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 999px;
      background: #D98A5F;
      color: #fff;
    }
    .card-body {
      padding: 10px 12px 12px;
      border-top: 1px solid #EFE4CE;
      font-size: 12px;
    }
    .card-id {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      font-weight: 700;
      color: var(--ink);
      word-break: break-all;
    }
    .card-zh {
      color: var(--ink-soft);
      margin-top: 2px;
    }
    .card-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 6px;
      font-size: 11px;
      color: var(--ink-soft);
    }
    .meta-tag {
      background: #F4EAD8;
      padding: 1px 6px;
      border-radius: 6px;
    }
    .card-note {
      margin-top: 6px;
      font-size: 11.5px;
      color: #8C5A3C;
      background: #FFF6E9;
      padding: 4px 7px;
      border-radius: 6px;
      border-left: 3px solid #D98A5F;
    }

    /* Pet 3-pose grid */
    .pet-trio-list {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .pet-trio-row {
      background: var(--bg-card);
      border: 1.5px solid var(--border);
      border-radius: 16px;
      padding: 14px 16px;
      box-shadow: var(--shadow);
    }
    .pet-trio-head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 10px;
      gap: 8px;
    }
    .pet-trio-stages {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
    }
    .pet-pose-box {
      border-radius: 12px;
      height: 220px;
      position: relative;
      overflow: hidden;
      cursor: pointer;
    }
    .pet-pose-floor {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 24px;
      height: 2px;
      background: rgba(217, 138, 95, 0.7);
      pointer-events: none;
    }
    .pet-pose-sprite {
      position: absolute;
      left: 50%;
      bottom: 24px;
      transform-origin: center bottom;
      pointer-events: none;
    }
    .pet-pose-label {
      position: absolute;
      top: 8px;
      left: 8px;
      font-size: 11.5px;
      background: rgba(74, 53, 40, 0.78);
      color: #FAF3E3;
      padding: 2px 8px;
      border-radius: 999px;
    }

    /* 12-pet unified scale lineup */
    .lineup-wrap {
      background: var(--bg-card);
      border: 1.5px solid var(--border);
      border-radius: 16px;
      padding: 16px;
      box-shadow: var(--shadow);
    }
    .lineup-stage {
      position: relative;
      min-height: 300px;
      border-radius: 14px;
      overflow-x: auto;
      padding: 20px 14px 0;
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 2px;
    }
    .lineup-floor-bar {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 42px;
      height: 2px;
      background: rgba(217, 138, 95, 0.85);
      pointer-events: none;
    }
    .lineup-item {
      flex: 0 0 auto;
      display: flex;
      flex-direction: column;
      align-items: center;
      position: relative;
      padding-bottom: 42px;
    }
    .lineup-sprite-box {
      position: relative;
      display: flex;
      align-items: flex-end;
      justify-content: center;
      height: 210px;
    }
    .lineup-caption {
      position: absolute;
      bottom: 6px;
      text-align: center;
      font-size: 11px;
      line-height: 1.25;
      color: #FAF3E3;
      background: rgba(74, 53, 40, 0.82);
      padding: 2px 6px;
      border-radius: 6px;
      white-space: nowrap;
    }

    /* Scene overlay preview */
    .scene-box {
      background: var(--bg-card);
      border: 1.5px solid var(--border);
      border-radius: 16px;
      padding: 16px;
      box-shadow: var(--shadow);
    }
    .scene-canvas {
      position: relative;
      width: 100%;
      max-width: 1344px;
      aspect-ratio: 1344 / 756;
      margin: 0 auto;
      border-radius: 12px;
      overflow: hidden;
      box-shadow: 0 10px 30px rgba(35, 48, 74, 0.22);
      background: #23304A;
    }
    .scene-canvas img.bg-layer {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .scene-sprite {
      position: absolute;
      pointer-events: none;
    }
    .scene-shadow {
      position: absolute;
      border-radius: 50%;
      background: radial-gradient(ellipse at center, rgba(50, 32, 20, 0.32) 0%, rgba(50, 32, 20, 0) 70%);
      pointer-events: none;
    }

    /* Lightbox modal */
    .modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 200;
      background: rgba(35, 25, 18, 0.78);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 18px;
    }
    .modal-backdrop.open { display: flex; }
    .modal {
      background: var(--bg-card);
      border-radius: 18px;
      width: min(1240px, 100%);
      max-height: 94vh;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border: 2px solid var(--border);
    }
    .modal-header {
      padding: 12px 18px;
      border-bottom: 1.5px solid var(--border);
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      justify-content: space-between;
      background: #FAF3E3;
    }
    .modal-body {
      flex: 1;
      overflow: auto;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .zoom-viewport {
      min-height: 460px;
      max-height: 62vh;
      overflow: auto;
      border-radius: 14px;
      border: 1.5px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      position: relative;
    }
    .zoom-compare-grid {
      display: flex;
      gap: 18px;
      align-items: center;
      justify-content: center;
      flex-wrap: wrap;
    }
    .zoom-frame {
      position: relative;
      display: inline-block;
      line-height: 0;
    }
    .zoom-frame img {
      display: block;
    }
    .zoom-frame.crisp img {
      image-rendering: pixelated;
    }
    .bbox-rect {
      position: absolute;
      border: 1.5px dashed #E76F51;
      pointer-events: none;
    }
    .anchor-dot {
      position: absolute;
      width: 12px;
      height: 12px;
      margin-left: -6px;
      margin-top: -6px;
      border-radius: 50%;
      background: #2A9D8F;
      border: 2px solid #fff;
      box-shadow: 0 0 0 1px #2A9D8F;
      pointer-events: none;
    }
    .modal-info-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 10px;
      font-size: 12.5px;
    }
    .info-cell {
      background: #FAF3E3;
      padding: 8px 11px;
      border-radius: 10px;
      border: 1px solid var(--border);
    }
    .close-btn {
      border: none;
      background: #4A3528;
      color: #FAF3E3;
      padding: 6px 14px;
      border-radius: 999px;
      cursor: pointer;
      font-size: 13px;
      font-weight: 600;
    }
    .helper-banner {
      background: #FFF6E6;
      border: 1.5px solid #E5C49F;
      border-radius: 12px;
      padding: 10px 14px;
      font-size: 13px;
      margin-bottom: 16px;
    }
  </style>
</head>
<body>
  <header>
    <div class="header-inner">
      <div>
        <h1>🏠 我们的小家 · 阶段 1 素材抠图验收台</h1>
        <div class="subtitle">110 张正式手绘素材 · 智能去背 / 去白边 / WebP 压缩质量目检（验收通过后再进入阶段 2）</div>
      </div>
      <div class="controls">
        <span style="font-size:12.5px;color:#7B604E;">背景底色：</span>
        <div class="pill-group" id="globalBgPicker">
          <button class="pill active" data-bg="surface-checker"><span class="swatch checker"></span>棋盘格</button>
          <button class="pill" data-bg="surface-indigo"><span class="swatch" style="background:#23304A"></span>深靛蓝夜景</button>
          <button class="pill" data-bg="surface-black"><span class="swatch" style="background:#000"></span>纯黑</button>
          <button class="pill" data-bg="surface-wood"><span class="swatch" style="background:#8C5A3C"></span>暖木</button>
          <button class="pill" data-bg="surface-cream"><span class="swatch" style="background:#FAF3E3"></span>奶油</button>
        </div>
      </div>
    </div>
  </header>

  <main>
    <div class="stats-bar" id="statsBar"></div>

    <div class="section-tabs" id="sectionTabs">
      <button class="tab-btn active" data-tab="highrisk">⭐ 高风险重点检查区 (<span id="highRiskCount">0</span>)</button>
      <button class="tab-btn" data-tab="all">📦 全部 110 张素材</button>
      <button class="tab-btn" data-tab="pets-trio">🐾 宠物三态并排对比 (12×3)</button>
      <button class="tab-btn" data-tab="pets-lineup">📏 12 只宠物统一比例同屏预览</button>
      <button class="tab-btn" data-tab="scene-overlay">🏡 1F 日/夜场景实景叠放预览</button>
    </div>

    <!-- High Risk Tab -->
    <section class="panel active" id="panel-highrisk">
      <div class="helper-banner">
        <strong>建议检查方式：</strong>点击上方「深靛蓝夜景」和「纯黑」底色，重点检查纯白萨摩耶毛发、玻璃餐罩通透与反光、慢炖锅与菜品热气、毛球细丝、小鱼饼干去纸纹，以及贴纸白边保留。点击任意卡片可进入 <strong>100% / 200% / 400%</strong> 放大与遮罩图细节模式。
      </div>
      <div class="toolbar">
        <label class="toggle-label"><input type="checkbox" id="hrCompare" checked /> 原图 / 处理图并排对比</label>
        <label class="toggle-label"><input type="checkbox" id="hrMask" /> 切换为 Alpha 遮罩图检查（白=不透明，黑=透明）</label>
      </div>
      <div class="grid compare-mode" id="highRiskGrid"></div>
    </section>

    <!-- All Assets Tab -->
    <section class="panel" id="panel-all">
      <div class="toolbar">
        <input type="text" class="search-input" id="searchInput" placeholder="搜索英文 ID 或中文名称，例如 samoyed / cloche / dish_d15 / 抹茶..." />
        <div class="cat-filters" id="catFilters"></div>
        <label class="toggle-label"><input type="checkbox" id="allCompare" /> 原图并排对比</label>
        <label class="toggle-label"><input type="checkbox" id="allMask" /> Alpha 遮罩模式</label>
      </div>
      <div style="font-size:12.5px;color:#7B604E;margin-bottom:10px;">当前显示 <strong id="shownCount">0</strong> / 110 张素材（点击任意卡片可放大至 400% 查看边缘细节）</div>
      <div class="grid" id="allGrid"></div>
    </section>

    <!-- Pets Trio Tab -->
    <section class="panel" id="panel-pets-trio">
      <div class="helper-banner">
        每只宠物的 <code>idle</code> / <code>sleep</code> / <code>happy</code> 已按实测脚底锚点 <code>anchorY</code> 对齐至同一条地面基线（橙线），且采用统一物理缩放比例：睡觉姿态自然变矮蜷缩，切换姿态不会瞬移或悬空。
      </div>
      <div class="pet-trio-list" id="petTrioList"></div>
    </section>

    <!-- Pets Lineup Tab -->
    <section class="panel" id="panel-pets-lineup">
      <div class="lineup-wrap">
        <div class="toolbar" style="margin-bottom:14px;">
          <span style="font-size:13px;font-weight:600;">统一比例尺验证：</span>
          <span style="font-size:12.5px;color:#7B604E;">大型犬 (G01/G05/G06) = 1.00 ｜ 柴犬 (G03) = 0.82 ｜ 腊肠/柯基 (G02/G04) = 0.65 ｜ 6 只猫 (C01~C06) = 0.60</span>
          <div class="pill-group" id="lineupPosePicker" style="margin-left:auto;">
            <button class="pill active" data-pose="idle">待机 idle</button>
            <button class="pill" data-pose="sleep">睡觉 sleep</button>
            <button class="pill" data-pose="happy">开心 happy</button>
          </div>
        </div>
        <div class="lineup-stage surface-indigo" id="lineupStage"></div>
      </div>
    </section>

    <!-- Scene Overlay Tab -->
    <section class="panel" id="panel-scene-overlay">
      <div class="scene-box">
        <div class="toolbar" style="margin-bottom:14px;">
          <span style="font-size:13px;font-weight:600;">实景叠放目检：</span>
          <div class="pill-group" id="sceneTimePicker">
            <button class="pill active" data-scene="night">🌙 夜晚暖灯（最易暴露白边）</button>
            <button class="pill" data-scene="day">☀️ 白天暖光</button>
          </div>
          <span style="font-size:12px;color:#7B604E;">注：本页仅用于阶段 1 抠图边缘与透明质感预览，非正式阶段 2 坐标定稿。</span>
        </div>
        <div class="scene-canvas" id="sceneCanvas"></div>
      </div>
    </section>
  </main>

  <!-- Zoom Lightbox Modal -->
  <div class="modal-backdrop" id="modalBackdrop">
    <div class="modal">
      <div class="modal-header">
        <div>
          <strong id="modalTitle" style="font-size:15px;"></strong>
          <span id="modalSubtitle" style="font-size:12.5px;color:#7B604E;margin-left:8px;"></span>
        </div>
        <div class="controls">
          <div class="pill-group" id="modalViewPicker">
            <button class="pill active" data-view="webp">处理后 WebP</button>
            <button class="pill" data-view="compare">原图 vs 处理图</button>
            <button class="pill" data-view="mask">Alpha 遮罩</button>
          </div>
          <div class="pill-group" id="modalZoomPicker">
            <button class="pill active" data-zoom="1">100%</button>
            <button class="pill" data-zoom="2">200%</button>
            <button class="pill" data-zoom="4">400%</button>
          </div>
          <label class="toggle-label"><input type="checkbox" id="modalOverlayToggle" checked /> 轮廓框与锚点</label>
          <button class="close-btn" id="modalCloseBtn">关闭</button>
        </div>
      </div>
      <div class="modal-body">
        <div class="zoom-viewport surface-checker" id="zoomViewport"></div>
        <div class="modal-info-grid" id="modalInfoGrid"></div>
      </div>
    </div>
  </div>

  <script>
    const MANIFEST = __MANIFEST_JSON__;
    const VALIDATION = __VALIDATION_JSON__;

    const CAT_LABELS = {
      all: "全部",
      bg: "主背景",
      sky: "天空",
      pets: "宠物",
      objects: "物件",
      trinkets: "信物",
      ingredients: "食材",
      dishes: "料理",
      ui_stamps: "印章",
      ui_bubbles: "气泡"
    };

    const state = {
      bgClass: "surface-checker",
      tab: "highrisk",
      cat: "all",
      query: "",
      hrCompare: true,
      hrMask: false,
      allCompare: false,
      allMask: false,
      lineupPose: "idle",
      sceneTime: "night",
      modalAsset: null,
      modalView: "webp",
      modalZoom: 1,
      modalOverlay: true
    };

    function fmtSize(bytes) {
      if (bytes >= 1048576) return (bytes / 1048576).toFixed(2) + " MB";
      return (bytes / 1024).toFixed(1) + " KB";
    }

    function webpUrl(a) { return "../public/" + a.path; }
    function rawUrl(a) { return "../work/raw-assets/" + a.rawPath; }
    function maskUrl(a) { return "../work/masks/" + a.id + "_mask.png"; }

    // Stats bar
    function renderStats() {
      const savedPct = ((1 - MANIFEST.totalBytes / MANIFEST.originalTotalBytes) * 100).toFixed(1);
      const hrCount = MANIFEST.assets.filter(a => a.isHighRisk).length;
      document.getElementById("highRiskCount").textContent = hrCount;
      const bar = document.getElementById("statsBar");
      bar.innerHTML = `
        <div class="stat-card">
          <div class="stat-label">素材总数 / 自动校验</div>
          <div class="stat-value">${MANIFEST.total} / 110</div>
          <div class="stat-sub">${VALIDATION.passed ? "✓ 全部通过自动校验" : "✗ 存在错误"}（警告 ${VALIDATION.warningCount}）</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">原始 PNG 总大小</div>
          <div class="stat-value">${MANIFEST.originalTotalMB.toFixed(2)} MB</div>
          <div class="stat-sub">原始压缩包保持原样</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">处理后 WebP 总大小</div>
          <div class="stat-value">${MANIFEST.totalMB.toFixed(2)} MB</div>
          <div class="stat-sub">体积减少 ${savedPct}%（目标 6~10 MB 内）</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">宠物与独立物件</div>
          <div class="stat-value">36 宠 / 55 物件菜品</div>
          <div class="stat-sub">12 原生透明 UI 保留白边</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">重点人工核验素材</div>
          <div class="stat-value">${hrCount} 张</div>
          <div class="stat-sub">萨摩耶 / 玻璃罩 / 慢炖锅 / 毛球 / 鱼饼干等</div>
        </div>
      `;
    }

    function makeCard(a, compare, maskMode) {
      const card = document.createElement("div");
      card.className = "card" + (a.isHighRisk ? " high-risk" : "");
      card.addEventListener("click", () => openModal(a));

      const compPct = (a.compressionRatio * 100).toFixed(0);
      const imgSrc = (maskMode && a.hasAlpha) ? maskUrl(a) : webpUrl(a);
      const stageHtml = compare
        ? `<div class="card-stage split">
             <div class="split-pane surface-cream">
               <span class="split-tag">原图 PNG</span>
               <img src="${rawUrl(a)}" loading="lazy" alt="${a.id} raw" />
             </div>
             <div class="split-pane ${state.bgClass}">
               <span class="split-tag">${maskMode && a.hasAlpha ? "Alpha 遮罩" : "处理后 WebP"}</span>
               <img src="${imgSrc}" loading="lazy" alt="${a.id}" />
             </div>
             ${a.isHighRisk ? '<span class="badge-risk">重点</span>' : ''}
           </div>`
        : `<div class="card-stage ${state.bgClass}">
             <img src="${imgSrc}" loading="lazy" alt="${a.id}" />
             ${a.isHighRisk ? '<span class="badge-risk">重点</span>' : ''}
           </div>`;

      card.innerHTML = `
        ${stageHtml}
        <div class="card-body">
          <div class="card-id">${a.id}</div>
          <div class="card-zh">${a.zhName}</div>
          <div class="card-meta">
            <span class="meta-tag">${CAT_LABELS[a.category] || a.category}</span>
            <span class="meta-tag">${a.width}×${a.height}</span>
            <span class="meta-tag">${fmtSize(a.originalFileSize)} → ${fmtSize(a.fileSize)} (-${compPct}%)</span>
            ${a.hasAlpha ? `<span class="meta-tag">透明 ${(a.transparentRatio * 100).toFixed(0)}%</span>` : '<span class="meta-tag">不透明</span>'}
          </div>
          ${a.notes ? `<div class="card-note">${a.notes}</div>` : ''}
        </div>
      `;
      return card;
    }

    function renderHighRisk() {
      const grid = document.getElementById("highRiskGrid");
      grid.className = "grid" + (state.hrCompare ? " compare-mode" : "");
      grid.innerHTML = "";
      MANIFEST.assets.filter(a => a.isHighRisk).forEach(a => {
        grid.appendChild(makeCard(a, state.hrCompare, state.hrMask));
      });
    }

    function renderCatFilters() {
      const wrap = document.getElementById("catFilters");
      const cats = ["all", "bg", "sky", "pets", "objects", "trinkets", "ingredients", "dishes", "ui_stamps", "ui_bubbles"];
      wrap.innerHTML = cats.map(c => {
        const count = c === "all" ? MANIFEST.total : (MANIFEST.categories[c]?.count || 0);
        return `<button class="cat-chip ${state.cat === c ? 'active' : ''}" data-cat="${c}">${CAT_LABELS[c]} (${count})</button>`;
      }).join("");
      wrap.querySelectorAll(".cat-chip").forEach(btn => {
        btn.addEventListener("click", () => {
          state.cat = btn.dataset.cat;
          renderCatFilters();
          renderAllGrid();
        });
      });
    }

    function renderAllGrid() {
      const grid = document.getElementById("allGrid");
      grid.className = "grid" + (state.allCompare ? " compare-mode" : "");
      grid.innerHTML = "";
      const q = state.query.trim().toLowerCase();
      const filtered = MANIFEST.assets.filter(a => {
        if (state.cat !== "all" && a.category !== state.cat) return false;
        if (q && !a.id.toLowerCase().includes(q) && !a.zhName.toLowerCase().includes(q)) return false;
        return true;
      });
      document.getElementById("shownCount").textContent = filtered.length;
      filtered.forEach(a => grid.appendChild(makeCard(a, state.allCompare, state.allMask)));
    }

    function renderPetsTrio() {
      const container = document.getElementById("petTrioList");
      container.innerHTML = "";
      const pets = MANIFEST.assets.filter(a => a.category === "pets");
      const byCode = {};
      pets.forEach(p => {
        if (!byCode[p.petCode]) byCode[p.petCode] = {};
        byCode[p.petCode][p.pose] = p;
      });
      const order = ["g01","g05","g06","g03","g02","g04","c01","c02","c03","c04","c05","c06"];
      const REF_H = 148;
      order.forEach(code => {
        const group = byCode[code];
        if (!group) return;
        const idle = group.idle;
        const baseName = idle.zhName.replace(/（.*?）/g, "");
        const row = document.createElement("div");
        row.className = "pet-trio-row";
        row.innerHTML = `
          <div class="pet-trio-head">
            <div><strong>${code.toUpperCase()} · ${baseName}</strong> <span class="meta-tag">${idle.scaleGroup}</span> <span class="meta-tag">相对高度 ${idle.targetRelativeHeight.toFixed(2)}</span></div>
            <div style="font-size:12px;color:#7B604E;">点击任意姿态可放大检查毛发边缘与脚底锚点</div>
          </div>
          <div class="pet-trio-stages"></div>
        `;
        const stages = row.querySelector(".pet-trio-stages");
        ["idle", "sleep", "happy"].forEach(pose => {
          const a = group[pose];
          const box = document.createElement("div");
          box.className = "pet-pose-box " + state.bgClass;
          const canvasH = REF_H * a.canvasHeightMultiplier;
          // Shift down by (1 - anchorY) * canvasH so exact foot baseline lands right on bottom floor line!
          const offsetY = (1 - a.anchorY) * canvasH;
          box.innerHTML = `
            <span class="pet-pose-label">${pose} · 视觉高 ${a.effectiveVisualHeight.toFixed(2)} · anchorY ${a.anchorY}</span>
            <img class="pet-pose-sprite" src="${webpUrl(a)}"
                 style="height:${canvasH.toFixed(1)}px; width:${canvasH.toFixed(1)}px; transform: translate(-${(a.anchorX * 100).toFixed(1)}%, ${offsetY.toFixed(1)}px);" />
            <div class="pet-pose-floor"></div>
          `;
          box.addEventListener("click", () => openModal(a));
          stages.appendChild(box);
        });
        container.appendChild(row);
      });
    }

    function renderLineup() {
      const stage = document.getElementById("lineupStage");
      stage.className = "lineup-stage " + state.bgClass;
      const pets = MANIFEST.assets.filter(a => a.category === "pets" && a.pose === state.lineupPose);
      const order = ["g01","g05","g06","g03","g02","g04","c01","c02","c03","c04","c05","c06"];
      const byCode = Object.fromEntries(pets.map(p => [p.petCode, p]));
      const REF_H = 122;
      stage.innerHTML = '<div class="lineup-floor-bar"></div>';
      order.forEach(code => {
        const a = byCode[code];
        if (!a) return;
        const canvasH = REF_H * a.canvasHeightMultiplier;
        const visW = Math.max(78, REF_H * a.effectiveVisualWidth + 8);
        const offsetY = (1 - a.anchorY) * canvasH;
        const item = document.createElement("div");
        item.className = "lineup-item";
        item.style.width = visW.toFixed(0) + "px";
        item.style.cursor = "pointer";
        const shortZh = a.zhName.replace(/（.*?）/g, "");
        item.innerHTML = `
          <div class="lineup-sprite-box" style="width:${visW.toFixed(0)}px;">
            <img src="${webpUrl(a)}"
                 style="height:${canvasH.toFixed(1)}px; width:${canvasH.toFixed(1)}px; transform: translateY(${offsetY.toFixed(1)}px);" />
          </div>
          <div class="lineup-caption">${code.toUpperCase()} ${shortZh}<br/>h=${a.effectiveVisualHeight.toFixed(2)}</div>
        `;
        item.addEventListener("click", () => openModal(a));
        stage.appendChild(item);
      });
    }

    function renderSceneOverlay() {
      const canvas = document.getElementById("sceneCanvas");
      const bgId = state.sceneTime === "night" ? "bg_1f_night" : "bg_1f_day";
      const byId = Object.fromEntries(MANIFEST.assets.map(a => [a.id, a]));
      const placements = [
        // Shelf trinkets (left cabinet)
        { id: "trinket_mini_pot", left: 19.3, top: 47.2, width: 3.1 },
        { id: "trinket_star_globe", left: 21.8, top: 47.0, width: 3.0 },
        { id: "trinket_fish_cookie", left: 19.6, top: 53.5, width: 2.9 },
        { id: "trinket_sun_moon", left: 21.8, top: 53.3, width: 3.0 },
        // Hooks (wall)
        { id: "obj_hook_winter", left: 53.2, top: 43.2, width: 4.5 },
        { id: "obj_hook_summer", left: 58.2, top: 43.5, width: 4.5 },
        // Fridge rescue note & stamp
        { id: "obj_fridge_rescue_note", left: 65.2, top: 49.0, width: 4.2 },
        { id: "stamp_flower", left: 68.2, top: 58.5, width: 2.4 },
        // Dining table cloche
        { id: "obj_meal_cloche", left: 56.0, top: 61.5, width: 7.4 },
        // Slow cooker active on kitchen counter
        { id: "obj_pot_cooking", left: 80.5, top: 55.2, width: 7.2 },
        // Kitchen sill herbs
        { id: "obj_herb_healthy", left: 80.2, top: 49.2, width: 5.0 },
        // Entryway baskets
        { id: "obj_basket_china", left: 45.5, top: 71.0, width: 5.5 },
        { id: "obj_basket_chile", left: 49.5, top: 72.2, width: 5.2 },
        // Dust bunny on floor
        { id: "obj_dust_bunny", left: 25.0, top: 77.0, width: 4.0 },
        // Pets on floor (respecting relative scale!)
        { id: "pet_g05_samoyed_idle", left: 32.5, top: 68.5, width: 11.2, shadow: true },
        { id: "pet_g01_yellowdog_idle", left: 66.2, top: 69.5, width: 11.2, shadow: true },
        { id: "pet_c01_siamese_idle", left: 40.8, top: 74.2, width: 6.8, shadow: true },
        { id: "pet_c03_tuxedo_happy", left: 75.0, top: 75.0, width: 6.8, shadow: true },
        { id: "pet_c05_black_sleep", left: 29.0, top: 62.0, width: 6.6, shadow: false }
      ];
      let html = `<img class="bg-layer" src="${webpUrl(byId[bgId])}" alt="${bgId}" />`;
      placements.forEach(p => {
        const a = byId[p.id];
        if (!a) return;
        if (p.shadow) {
          html += `<div class="scene-shadow" style="left:${(p.left + p.width * 0.16).toFixed(2)}%; top:${(p.top + p.width * 1.48 * a.anchorY - 1.2).toFixed(2)}%; width:${(p.width * 0.68).toFixed(2)}%; height:2.8%;"></div>`;
        }
        html += `<img class="scene-sprite" src="${webpUrl(a)}" alt="${a.id}" style="left:${p.left}%; top:${p.top}%; width:${p.width}%;" />`;
      });
      canvas.innerHTML = html;
    }

    function openModal(a) {
      state.modalAsset = a;
      document.getElementById("modalBackdrop").classList.add("open");
      renderModal();
    }

    function renderModal() {
      const a = state.modalAsset;
      if (!a) return;
      document.getElementById("modalTitle").textContent = a.id;
      document.getElementById("modalSubtitle").textContent = `${a.zhName} · ${a.width}×${a.height}`;
      const vp = document.getElementById("zoomViewport");
      vp.className = "zoom-viewport " + state.bgClass;
      const z = state.modalZoom;
      const dispW = Math.round(a.width * z);
      const dispH = Math.round(a.height * z);
      const crispCls = z >= 2 ? " crisp" : "";

      const bb = a.visibleBoundingBox;
      const overlayHtml = (state.modalOverlay && a.hasAlpha)
        ? `<div class="bbox-rect" style="left:${bb.x * z}px;top:${bb.y * z}px;width:${bb.width * z}px;height:${bb.height * z}px;"></div>
           <div class="anchor-dot" style="left:${a.anchorX * dispW}px;top:${a.anchorY * dispH}px;" title="anchor (${a.anchorX}, ${a.anchorY})"></div>`
        : "";

      if (state.modalView === "compare") {
        vp.innerHTML = `
          <div class="zoom-compare-grid">
            <div>
              <div style="font-size:12px;margin-bottom:4px;color:#fff;background:rgba(74,53,40,0.8);padding:2px 8px;border-radius:6px;display:inline-block;">原图 PNG (${a.originalWidth}×${a.originalHeight})</div>
              <div class="zoom-frame${crispCls}" style="background:#fff;border-radius:8px;overflow:hidden;">
                <img src="${rawUrl(a)}" style="width:${dispW}px;height:${dispH}px;" />
              </div>
            </div>
            <div>
              <div style="font-size:12px;margin-bottom:4px;color:#fff;background:rgba(74,53,40,0.8);padding:2px 8px;border-radius:6px;display:inline-block;">处理后 WebP (${a.width}×${a.height})</div>
              <div class="zoom-frame${crispCls}">
                <img src="${webpUrl(a)}" style="width:${dispW}px;height:${dispH}px;" />
                ${overlayHtml}
              </div>
            </div>
          </div>
        `;
      } else if (state.modalView === "mask") {
        const src = a.hasAlpha ? maskUrl(a) : webpUrl(a);
        vp.innerHTML = `
          <div class="zoom-frame${crispCls}">
            <img src="${src}" style="width:${dispW}px;height:${dispH}px;" />
            ${overlayHtml}
          </div>
        `;
      } else {
        vp.innerHTML = `
          <div class="zoom-frame${crispCls}">
            <img src="${webpUrl(a)}" style="width:${dispW}px;height:${dispH}px;" />
            ${overlayHtml}
          </div>
        `;
      }

      document.getElementById("modalInfoGrid").innerHTML = `
        <div class="info-cell"><strong>原始大小</strong><br/>${fmtSize(a.originalFileSize)} (${a.originalWidth}×${a.originalHeight})</div>
        <div class="info-cell"><strong>WebP 大小</strong><br/>${fmtSize(a.fileSize)} (压缩 ${(a.compressionRatio * 100).toFixed(1)}%)</div>
        <div class="info-cell"><strong>透明 / 半透明占比</strong><br/>${(a.transparentRatio * 100).toFixed(1)}% / ${(a.semiTransparentRatio * 100).toFixed(2)}%</div>
        <div class="info-cell"><strong>可见轮廓框</strong><br/>x=${bb.x}, y=${bb.y}, ${bb.width}×${bb.height}</div>
        <div class="info-cell"><strong>基准锚点</strong><br/>anchorX=${a.anchorX}, anchorY=${a.anchorY}</div>
        <div class="info-cell"><strong>处理模式</strong><br/>${a.processing.specialMode || a.processing.mode}${a.processing.holesRemoved ? `（镂空×${a.processing.holesRemoved}）` : ""}</div>
        ${a.scaleGroup ? `<div class="info-cell"><strong>宠物比例组</strong><br/>${a.scaleGroup} · 目标=${a.targetRelativeHeight} · 实际视觉高=${a.effectiveVisualHeight}</div>` : ""}
        ${a.notes ? `<div class="info-cell" style="grid-column:1/-1;"><strong>处理备注</strong><br/>${a.notes}</div>` : ""}
      `;
    }

    function refreshAllViews() {
      renderHighRisk();
      renderAllGrid();
      renderPetsTrio();
      renderLineup();
      renderSceneOverlay();
      if (state.modalAsset) renderModal();
    }

    // Wire events
    document.querySelectorAll("#globalBgPicker .pill").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#globalBgPicker .pill").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        state.bgClass = btn.dataset.bg;
        refreshAllViews();
      });
    });

    document.querySelectorAll("#sectionTabs .tab-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#sectionTabs .tab-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        state.tab = btn.dataset.tab;
        document.querySelectorAll(".panel").forEach(p => p.classList.remove("active"));
        document.getElementById("panel-" + state.tab).classList.add("active");
      });
    });

    document.getElementById("hrCompare").addEventListener("change", e => { state.hrCompare = e.target.checked; renderHighRisk(); });
    document.getElementById("hrMask").addEventListener("change", e => { state.hrMask = e.target.checked; renderHighRisk(); });
    document.getElementById("allCompare").addEventListener("change", e => { state.allCompare = e.target.checked; renderAllGrid(); });
    document.getElementById("allMask").addEventListener("change", e => { state.allMask = e.target.checked; renderAllGrid(); });
    document.getElementById("searchInput").addEventListener("input", e => { state.query = e.target.value; renderAllGrid(); });

    document.querySelectorAll("#lineupPosePicker .pill").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#lineupPosePicker .pill").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        state.lineupPose = btn.dataset.pose;
        renderLineup();
      });
    });

    document.querySelectorAll("#sceneTimePicker .pill").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#sceneTimePicker .pill").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        state.sceneTime = btn.dataset.scene;
        renderSceneOverlay();
      });
    });

    document.querySelectorAll("#modalViewPicker .pill").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#modalViewPicker .pill").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        state.modalView = btn.dataset.view;
        renderModal();
      });
    });

    document.querySelectorAll("#modalZoomPicker .pill").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#modalZoomPicker .pill").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        state.modalZoom = Number(btn.dataset.zoom);
        renderModal();
      });
    });

    document.getElementById("modalOverlayToggle").addEventListener("change", e => {
      state.modalOverlay = e.target.checked;
      renderModal();
    });

    function closeModal() {
      document.getElementById("modalBackdrop").classList.remove("open");
      state.modalAsset = null;
    }
    document.getElementById("modalCloseBtn").addEventListener("click", closeModal);
    document.getElementById("modalBackdrop").addEventListener("click", e => {
      if (e.target === e.currentTarget) closeModal();
    });
    window.addEventListener("keydown", e => { if (e.key === "Escape") closeModal(); });

    // Support optional URL query params (?tab=pets-lineup&bg=surface-indigo)
    const params = new URLSearchParams(window.location.search);
    if (params.get("bg")) {
      const bgBtn = document.querySelector(`#globalBgPicker .pill[data-bg="${params.get("bg")}"]`);
      if (bgBtn) bgBtn.click();
    }
    if (params.get("tab")) {
      const tabBtn = document.querySelector(`#sectionTabs .tab-btn[data-tab="${params.get("tab")}"]`);
      if (tabBtn) tabBtn.click();
    }

    renderStats();
    renderCatFilters();
    refreshAllViews();
  </script>
</body>
</html>
"""


def main() -> None:
    manifest = json.loads(OUT_MANIFEST_PATH.read_text(encoding="utf-8"))
    validation = json.loads(VALIDATION_PATH.read_text(encoding="utf-8"))

    PREVIEW_HTML_PATH.parent.mkdir(parents=True, exist_ok=True)
    html = HTML_TEMPLATE.replace(
        "__MANIFEST_JSON__", json.dumps(manifest, ensure_ascii=False)
    ).replace(
        "__VALIDATION_JSON__", json.dumps(validation, ensure_ascii=False)
    )
    PREVIEW_HTML_PATH.write_text(html, encoding="utf-8")
    write_markdown_report(manifest, validation)

    print(f"Generated preview page: {PREVIEW_HTML_PATH}")
    print(f"Generated markdown report: {REPORT_MD_PATH}")


if __name__ == "__main__":
    main()
