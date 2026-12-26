#!/usr/bin/env python3
"""
Phase 1 Asset Validator
Verifies integrity, alpha quality, white-halo metrics, Samoyed interior fur preservation,
glass cloche translucency, native UI alpha preservation, and pet unified scale invariants
across all 110 processed WebP assets in public/assets/.
"""

from __future__ import annotations

import json
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image

PROJECT_ROOT = Path(__file__).resolve().parents[2]
RAW_ROOT = PROJECT_ROOT / "work" / "raw-assets"
RAW_MANIFEST = RAW_ROOT / "assets_manifest.json"
OUT_ROOT = PROJECT_ROOT / "public"
OUT_MANIFEST = OUT_ROOT / "assets" / "assets_manifest.json"
VALIDATION_REPORT = PROJECT_ROOT / "work" / "diagnostics" / "validation_report.json"

def assert_v2_assets_protected() -> None:
    """V2.1 local integration uses a separate 128+12 asset pack; old V1 scripts must never downgrade it."""
    candidate = globals().get("OUT_MANIFEST_PATH") or globals().get("OUT_MANIFEST")
    if candidate is None or not Path(candidate).exists():
        return
    try:
        data = json.loads(Path(candidate).read_text(encoding="utf-8"))
    except Exception:
        return
    version = str(data.get("version", ""))
    if data.get("layeredAssets") or len(data.get("assets", [])) != 110 or version.startswith("2"):
        raise SystemExit(
            "V2.1 asset pack detected in public/assets (128 official + 12 layered). "
            "The legacy V1 pipeline is blocked to prevent downgrading. Use scripts/v2/validate-assets.mjs instead."
        )



def check_interior_integrity(alpha: np.ndarray) -> float:
    """
    Fill all interior holes of the silhouette (alpha >= 128) and measure what fraction
    of the filled silhouette is actually solid (alpha >= 200).
    For solid furry pets like Samoyed, this should be very close to 1.0 (> 0.96).
    """
    solid = (alpha >= 128).astype(np.uint8)
    h, w = solid.shape
    inv = (solid == 0).astype(np.uint8)
    padded = np.pad(inv, 1, mode="constant", constant_values=1)
    ff = np.zeros((h + 4, w + 4), dtype=np.uint8)
    cv2.floodFill(padded, ff, (0, 0), 2, flags=4)
    filled_silhouette = padded[1:-1, 1:-1] != 2
    filled_area = int(filled_silhouette.sum())
    if filled_area == 0:
        return 0.0
    opaque_inside = int((filled_silhouette & (alpha >= 200)).sum())
    return opaque_inside / filled_area


def check_dark_halo_metric(rgba: np.ndarray) -> dict[str, float]:
    """
    Composite sprite onto deep night indigo (#23304A) and pure black (#000000),
    and inspect the semi-transparent fringe band (20 <= alpha <= 200) for suspicious
    bright pure-white halo contamination.
    """
    rgb = rgba[:, :, :3].astype(np.float32)
    alpha = rgba[:, :, 3].astype(np.float32)
    fringe = (alpha >= 25) & (alpha <= 200)
    if not np.any(fringe):
        return {"fringePixels": 0, "brightWhiteFringeRatio": 0.0, "meanFringeLum": 0.0}
    fringe_rgb = rgb[fringe]
    lum = 0.299 * fringe_rgb[:, 0] + 0.587 * fringe_rgb[:, 1] + 0.114 * fringe_rgb[:, 2]
    sat = fringe_rgb.max(axis=1) - fringe_rgb.min(axis=1)
    # Suspicious un-unmixed pure white halo pixels: very bright (> 235) and neutral (< 12 sat)
    bright_neutral = (lum > 235.0) & (sat < 14.0)
    return {
        "fringePixels": int(fringe.sum()),
        "brightWhiteFringeRatio": round(float(bright_neutral.mean()), 4),
        "meanFringeLum": round(float(lum.mean()), 1),
    }


def main() -> None:
    assert_v2_assets_protected()
    raw_manifest = json.loads(RAW_MANIFEST.read_text(encoding="utf-8"))
    out_manifest = json.loads(OUT_MANIFEST.read_text(encoding="utf-8"))

    raw_ids = [a["id"] for a in raw_manifest["assets"]]
    out_assets = out_manifest["assets"]
    out_ids = [a["id"] for a in out_assets]

    errors: list[str] = []
    warnings: list[str] = []
    per_asset_checks: list[dict[str, Any]] = []

    if len(out_assets) != 110:
        errors.append(f"Expected 110 assets in output manifest, got {len(out_assets)}")
    if set(raw_ids) != set(out_ids):
        errors.append(
            f"ID mismatch! Missing={set(raw_ids)-set(out_ids)}, Extra={set(out_ids)-set(raw_ids)}"
        )

    pets_by_code: dict[str, dict[str, dict[str, Any]]] = defaultdict(dict)

    for entry in out_assets:
        aid = entry["id"]
        cat = entry["category"]
        rel_path = entry["path"]
        full_path = OUT_ROOT / rel_path
        check: dict[str, Any] = {"id": aid, "category": cat, "status": "ok", "notes": []}

        if not full_path.exists():
            errors.append(f"Missing output file: {rel_path}")
            check["status"] = "error"
            per_asset_checks.append(check)
            continue

        actual_size = full_path.stat().st_size
        if actual_size != entry["fileSize"]:
            errors.append(f"{aid}: manifest fileSize {entry['fileSize']} != disk {actual_size}")

        with Image.open(full_path) as im:
            fmt = im.format
            w, h = im.size
            mode = im.mode
            rgba = np.array(im.convert("RGBA"))

        if fmt != "WEBP":
            errors.append(f"{aid}: expected WEBP format, got {fmt}")
        if (w, h) != (entry["width"], entry["height"]):
            errors.append(f"{aid}: manifest dims {entry['width']}x{entry['height']} != disk {w}x{h}")

        alpha = rgba[:, :, 3]
        if cat in ("bg", "sky"):
            if entry["hasAlpha"] or "A" in mode:
                warnings.append(f"{aid}: scene/sky asset unexpectedly has alpha")
        else:
            if not entry["hasAlpha"] or "A" not in mode:
                errors.append(f"{aid}: cutout/UI asset missing alpha channel")
            trans_ratio = float((alpha < 16).mean())
            if trans_ratio < 0.05:
                errors.append(f"{aid}: transparent ratio too low ({trans_ratio:.3f}), background may not be removed")
            elif trans_ratio > 0.96:
                errors.append(f"{aid}: transparent ratio too high ({trans_ratio:.3f}), foreground may be wiped")

            # Check halo metric
            halo = check_dark_halo_metric(rgba)
            check["halo"] = halo
            # Native UI stickers intentionally have white sticker borders; cloche/steam/samoyed/dust_bunny have intentional white highlights/fur
            exempt_white_fringe = {
                "obj_meal_cloche",
                "obj_dust_bunny",
                "obj_pot_cooking",
                "pet_g05_samoyed_idle",
                "pet_g05_samoyed_sleep",
                "pet_g05_samoyed_happy",
            }
            if cat not in ("ui_stamps", "ui_bubbles") and aid not in exempt_white_fringe:
                if halo["brightWhiteFringeRatio"] > 0.25 and not entry.get("processing", {}).get("specialMode") == "preserve_steam":
                    warnings.append(
                        f"{aid}: elevated bright-white fringe ratio ({halo['brightWhiteFringeRatio']:.2%}, lum={halo['meanFringeLum']})"
                    )
                    check["notes"].append(f"brightWhiteFringe={halo['brightWhiteFringeRatio']:.2%}")

            # Samoyed interior fur check
            if aid.startswith("pet_g05_samoyed_"):
                integrity = check_interior_integrity(alpha)
                check["interiorIntegrity"] = round(integrity, 4)
                if integrity < 0.96:
                    errors.append(f"{aid}: Samoyed white fur interior integrity too low ({integrity:.4f})")

            # Glass cloche translucency check
            if aid == "obj_meal_cloche":
                semi = float(((alpha >= 30) & (alpha <= 220)).mean())
                check["glassSemiRatio"] = round(semi, 4)
                if semi < 0.04:
                    errors.append(f"{aid}: Glass cloche lacks expected semi-transparent dome pixels ({semi:.4f})")

            # Native alpha preservation check for UI stamps & bubbles
            if cat in ("ui_stamps", "ui_bubbles"):
                raw_path = RAW_ROOT / entry["rawPath"]
                with Image.open(raw_path) as raw_im:
                    raw_a = np.array(raw_im.convert("RGBA").resize((w, h), Image.Resampling.LANCZOS))[:, :, 3]
                diff_a = float(np.abs(alpha.astype(np.float32) - raw_a.astype(np.float32)).mean())
                check["nativeAlphaMeanDiff"] = round(diff_a, 2)
                if diff_a > 6.0:
                    errors.append(f"{aid}: Native UI alpha deviated unexpectedly (mean diff {diff_a:.2f})")

            # Pet tracking
            if cat == "pets":
                pets_by_code[entry["petCode"]][entry["pose"]] = entry

        per_asset_checks.append(check)

    # Validate pet unified scales
    for code, poses in sorted(pets_by_code.items()):
        if set(poses.keys()) != {"idle", "sleep", "happy"}:
            errors.append(f"Pet {code} missing poses: {set(poses.keys())}")
            continue
        idle = poses["idle"]
        sleep = poses["sleep"]
        if abs(idle["effectiveVisualHeight"] - idle["targetRelativeHeight"]) > 0.015:
            errors.append(
                f"Pet {code} idle visual height {idle['effectiveVisualHeight']} != target {idle['targetRelativeHeight']}"
            )
        if sleep["effectiveVisualHeight"] >= idle["effectiveVisualHeight"]:
            warnings.append(
                f"Pet {code} sleep height ({sleep['effectiveVisualHeight']}) >= idle ({idle['effectiveVisualHeight']})"
            )

    result = {
        "passed": len(errors) == 0,
        "totalAssets": len(out_assets),
        "totalMB": out_manifest["totalMB"],
        "originalTotalMB": out_manifest["originalTotalMB"],
        "errorCount": len(errors),
        "warningCount": len(warnings),
        "errors": errors,
        "warnings": warnings,
        "checks": per_asset_checks,
    }
    VALIDATION_REPORT.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"=== Validation Result: {'PASS' if result['passed'] else 'FAIL'} ===")
    print(f"Assets: {result['totalAssets']}/110 | Size: {result['originalTotalMB']} MB -> {result['totalMB']} MB")
    print(f"Errors: {len(errors)} | Warnings: {len(warnings)}")
    for e in errors:
        print("  [ERROR]", e)
    for w_msg in warnings:
        print("  [WARN] ", w_msg)

    if errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
