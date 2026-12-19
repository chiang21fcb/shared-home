#!/usr/bin/env python3
"""
Phase 1 Asset Inspector
Validates work/raw-assets/assets_manifest.json against the 110 raw PNG assets,
measures dimensions, file sizes, alpha channels, border background statistics,
and detects candidate enclosed interior holes (e.g. pot/basket handles).
"""

from __future__ import annotations

import json
import os
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image

PROJECT_ROOT = Path(__file__).resolve().parents[2]
RAW_ROOT = PROJECT_ROOT / "work" / "raw-assets"
RAW_MANIFEST = RAW_ROOT / "assets_manifest.json"
DIAG_DIR = PROJECT_ROOT / "work" / "diagnostics"
REPORT_PATH = DIAG_DIR / "inspection_report.json"


def sample_border_pixels(rgb: np.ndarray, strip: int = 12) -> np.ndarray:
    h, w, _ = rgb.shape
    top = rgb[:strip, :, :].reshape(-1, 3)
    bottom = rgb[h - strip :, :, :].reshape(-1, 3)
    left = rgb[strip : h - strip, :strip, :].reshape(-1, 3)
    right = rgb[strip : h - strip, w - strip :, :].reshape(-1, 3)
    return np.concatenate([top, bottom, left, right], axis=0)


def detect_interior_holes(
    rgb: np.ndarray, bg_rgb: np.ndarray, bg_std: float
) -> list[dict[str, Any]]:
    """Find interior connected components matching background color (not touching border)."""
    h, w, _ = rgb.shape
    diff = np.linalg.norm(rgb.astype(np.float32) - bg_rgb.astype(np.float32), axis=2)
    # Tight threshold for identifying pure background-colored interior cavities
    thresh = max(8.0, min(22.0, bg_std * 4.0 + 6.0))
    cand = (diff <= thresh).astype(np.uint8)

    # Flood fill from all 4 canvas edges to mark exterior background
    padded = np.pad(cand, 1, mode="constant", constant_values=1)
    ff_mask = np.zeros((h + 4, w + 4), dtype=np.uint8)
    cv2.floodFill(padded, ff_mask, (0, 0), 2)
    exterior = (padded[1:-1, 1:-1] == 2)

    interior = (cand == 1) & (~exterior)
    num_labels, labels, stats, centroids = cv2.connectedComponentsWithStats(
        interior.astype(np.uint8), connectivity=8
    )

    holes: list[dict[str, Any]] = []
    for lbl in range(1, num_labels):
        area = int(stats[lbl, cv2.CC_STAT_AREA])
        if area < 40:
            continue
        x = int(stats[lbl, cv2.CC_STAT_LEFT])
        y = int(stats[lbl, cv2.CC_STAT_TOP])
        bw = int(stats[lbl, cv2.CC_STAT_WIDTH])
        bh = int(stats[lbl, cv2.CC_STAT_HEIGHT])
        cx, cy = float(centroids[lbl][0]), float(centroids[lbl][1])
        comp_pixels = rgb[labels == lbl]
        mean_rgb = comp_pixels.mean(axis=0).tolist()
        std_rgb = float(comp_pixels.std(axis=0).mean())
        # Measure how close the component is to exact pure white (255,255,255)
        dist_white = float(np.linalg.norm(comp_pixels.mean(axis=0) - np.array([255.0, 255.0, 255.0])))
        holes.append(
            {
                "area": area,
                "bbox": [x, y, bw, bh],
                "centroid": [round(cx, 1), round(cy, 1)],
                "meanRgb": [round(v, 1) for v in mean_rgb],
                "stdRgb": round(std_rgb, 2),
                "distWhite": round(dist_white, 2),
            }
        )
    holes.sort(key=lambda item: item["area"], reverse=True)
    return holes


def main() -> None:
    DIAG_DIR.mkdir(parents=True, exist_ok=True)
    manifest = json.loads(RAW_MANIFEST.read_text(encoding="utf-8"))
    assets_list = manifest["assets"]

    id_counts = Counter(a["id"] for a in assets_list)
    path_counts = Counter(a["path"] for a in assets_list)
    duplicate_ids = [k for k, v in id_counts.items() if v > 1]
    duplicate_paths = [k for k, v in path_counts.items() if v > 1]

    # Walk raw assets directory to find unindexed files
    manifest_rel_paths = {a["path"] for a in assets_list}
    actual_rel_paths: set[str] = set()
    for root, _, files in os.walk(RAW_ROOT / "assets"):
        for fname in files:
            full = Path(root) / fname
            rel = full.relative_to(RAW_ROOT).as_posix()
            actual_rel_paths.add(rel)

    unindexed_files = sorted(actual_rel_paths - manifest_rel_paths)
    missing_files = sorted(manifest_rel_paths - actual_rel_paths)

    inspected: list[dict[str, Any]] = []
    by_category: dict[str, list[dict[str, Any]]] = defaultdict(list)
    total_raw_bytes = 0

    for entry in assets_list:
        rel_path = entry["path"]
        full_path = RAW_ROOT / rel_path
        exists = full_path.exists()
        file_size = full_path.stat().st_size if exists else 0
        total_raw_bytes += file_size

        info: dict[str, Any] = {
            "index": entry["index"],
            "id": entry["id"],
            "filename": entry["filename"],
            "category": entry["category"],
            "path": rel_path,
            "zhName": entry["zh_name"],
            "exists": exists,
            "fileSize": file_size,
        }

        if exists:
            with Image.open(full_path) as im:
                w, h = im.size
                mode = im.mode
                rgba = np.array(im.convert("RGBA"))
            rgb = rgba[:, :, :3]
            alpha = rgba[:, :, 3]

            min_alpha = int(alpha.min())
            max_alpha = int(alpha.max())
            transparent_ratio = float((alpha < 250).mean())
            has_true_alpha = min_alpha < 250

            border = sample_border_pixels(rgb, strip=12)
            bg_median = np.median(border, axis=0)
            bg_mean = border.mean(axis=0)
            bg_std = float(border.std(axis=0).mean())
            bg_dist_white = float(np.linalg.norm(bg_median - np.array([255.0, 255.0, 255.0])))

            if entry["category"] in ("bg", "sky"):
                bg_type = "opaque_scene"
            elif has_true_alpha:
                bg_type = "native_alpha"
            elif bg_dist_white <= 4.0 and bg_std <= 3.0:
                bg_type = "pure_white"
            else:
                bg_type = "textured_or_tinted"

            holes = []
            if bg_type in ("pure_white", "textured_or_tinted"):
                holes = detect_interior_holes(rgb, bg_median, bg_std)

            info.update(
                {
                    "width": w,
                    "height": h,
                    "mode": mode,
                    "hasAlphaChannel": "A" in mode,
                    "hasTrueAlpha": has_true_alpha,
                    "minAlpha": min_alpha,
                    "maxAlpha": max_alpha,
                    "transparentRatio": round(transparent_ratio, 4),
                    "bgType": bg_type,
                    "bgMedianRgb": [round(float(v), 1) for v in bg_median],
                    "bgMeanRgb": [round(float(v), 1) for v in bg_mean],
                    "bgStd": round(bg_std, 2),
                    "bgDistWhite": round(bg_dist_white, 2),
                    "interiorHolesCount": len(holes),
                    "interiorHoles": holes[:8],
                }
            )
        inspected.append(info)
        by_category[entry["category"]].append(info)

    summary = {
        "manifestTotal": manifest["total"],
        "actualEntryCount": len(assets_list),
        "missingFiles": missing_files,
        "unindexedFiles": unindexed_files,
        "duplicateIds": duplicate_ids,
        "duplicatePaths": duplicate_paths,
        "totalRawBytes": total_raw_bytes,
        "totalRawMB": round(total_raw_bytes / (1024 * 1024), 2),
        "categories": {
            cat: {
                "count": len(items),
                "rawMB": round(sum(i["fileSize"] for i in items) / (1024 * 1024), 2),
                "resolutions": sorted({f"{i['width']}x{i['height']}" for i in items if i["exists"]}),
                "bgTypes": dict(Counter(i.get("bgType", "unknown") for i in items)),
            }
            for cat, items in by_category.items()
        },
        "assets": inspected,
    }

    REPORT_PATH.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"=== Inspection Summary ({len(inspected)}/{manifest['total']} assets) ===")
    print(f"Total raw size: {summary['totalRawMB']} MB ({total_raw_bytes:,} bytes)")
    print(f"Missing: {len(missing_files)}, Unindexed: {len(unindexed_files)}, Dup IDs: {len(duplicate_ids)}")
    print("\nBy category:")
    for cat, stats in summary["categories"].items():
        print(f"  {cat:12s} | n={stats['count']:2d} | {stats['rawMB']:5.2f} MB | res={stats['resolutions']} | bg={stats['bgTypes']}")

    print("\nAssets with non-pure-white light backgrounds (textured_or_tinted):")
    for item in inspected:
        if item.get("bgType") == "textured_or_tinted":
            print(f"  - {item['id']}: median={item['bgMedianRgb']}, std={item['bgStd']}, distWhite={item['bgDistWhite']}")

    print("\nAssets with candidate interior white holes (area >= 40px):")
    for item in inspected:
        if item.get("interiorHolesCount", 0) > 0:
            hole_desc = ", ".join(
                f"area={h['area']}@{h['centroid']}(wDist={h['distWhite']})"
                for h in item["interiorHoles"][:5]
            )
            print(f"  - {item['id']:34s} ({item['interiorHolesCount']}): {hole_desc}")


if __name__ == "__main__":
    main()
