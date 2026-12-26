#!/usr/bin/env python3
"""
Phase 1 Intelligent Asset Processor
Converts all 110 raw PNG assets in work/raw-assets/ to production WebP assets in
public/assets/ with:
  - Adaptive border background estimation (handles pure white & textured off-white paper)
  - 4-connected contour-guarded exterior flood fill (no global white deletion)
  - Verified interior cutout hole removal (handles, bows, herb foliage gaps)
  - Closed-form edge alpha estimation & foreground color unmixing (eliminates white halos on dark/night backgrounds)
  - Special-case handlers for pure-white Samoyed, translucent glass cloche, steaming pots/dishes, wispy dust bunny, textured fish cookie, and native-alpha UI stickers/bubbles
  - Premultiplied-alpha float32 Lanczos downsampling
  - Tight visible bounding boxes, ground-contact foot anchors, and unified pet scale factors
  - Output manifest at public/assets/assets_manifest.json + diagnostic masks in work/masks/
"""

from __future__ import annotations

import argparse
import json
import re
import time
from collections import defaultdict
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image
from scipy import ndimage

PROJECT_ROOT = Path(__file__).resolve().parents[2]
RAW_ROOT = PROJECT_ROOT / "work" / "raw-assets"
RAW_MANIFEST = RAW_ROOT / "assets_manifest.json"
OVERRIDES_PATH = PROJECT_ROOT / "scripts" / "assets" / "asset_overrides.json"
OUT_ASSETS_ROOT = PROJECT_ROOT / "public" / "assets"
OUT_MANIFEST_PATH = OUT_ASSETS_ROOT / "assets_manifest.json"
MASKS_DIR = PROJECT_ROOT / "work" / "masks"
PROCESSED_DIR = PROJECT_ROOT / "work" / "processed"
DIAG_DIR = PROJECT_ROOT / "work" / "diagnostics"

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



def sample_border_bg(rgb: np.ndarray, strip: int = 14) -> tuple[np.ndarray, float]:
    h, w, _ = rgb.shape
    top = rgb[:strip, :, :].reshape(-1, 3)
    bottom = rgb[h - strip :, :, :].reshape(-1, 3)
    left = rgb[strip : h - strip, :strip, :].reshape(-1, 3)
    right = rgb[strip : h - strip, w - strip :, :].reshape(-1, 3)
    border = np.concatenate([top, bottom, left, right], axis=0)
    median = np.median(border, axis=0).astype(np.float32)
    std = float(border.std(axis=0).mean())
    # If very close to pure white with low variance, snap cleanly to (255, 255, 255)
    if np.linalg.norm(median - 255.0) <= 3.5 and std <= 2.5:
        median = np.array([255.0, 255.0, 255.0], dtype=np.float32)
    return median, std


def flood_fill_exterior(bg_eligible: np.ndarray) -> np.ndarray:
    """4-connected flood fill from padded canvas border."""
    h, w = bg_eligible.shape
    padded = np.pad(bg_eligible.astype(np.uint8), 1, mode="constant", constant_values=1)
    ff_mask = np.zeros((h + 4, w + 4), dtype=np.uint8)
    cv2.floodFill(padded, ff_mask, (0, 0), 2, flags=4)
    return padded[1:-1, 1:-1] == 2


def add_interior_holes(
    rgb: np.ndarray,
    bg_rgb: np.ndarray,
    d_rgb: np.ndarray,
    bg_mask: np.ndarray,
    cfg: dict[str, Any],
) -> tuple[np.ndarray, int]:
    """Remove explicitly verified interior holes (handles/loops) or foliage gaps."""
    h, w = bg_mask.shape
    out_bg = bg_mask.copy()
    holes_added = 0

    seeds = cfg.get("interiorHoleSeeds", [])
    hole_thresh = float(cfg.get("holeThresh", max(12.0, float(cfg.get("bgThresh", 11.0)) + 2.0)))

    if seeds:
        cand = (d_rgb <= hole_thresh) & (~out_bg)
        for sx, sy in seeds:
            ix, iy = int(round(sx)), int(round(sy))
            if not (0 <= ix < w and 0 <= iy < h):
                continue
            # If exact seed is slightly off by a few pixels, snap to nearest matching pixel in 9x9 window
            if not cand[iy, ix]:
                y0, y1 = max(0, iy - 6), min(h, iy + 7)
                x0, x1 = max(0, ix - 6), min(w, ix + 7)
                sub = cand[y0:y1, x0:x1]
                ys, xs = np.where(sub)
                if len(xs) == 0:
                    continue
                dists = (xs + x0 - ix) ** 2 + (ys + y0 - iy) ** 2
                best = int(np.argmin(dists))
                ix, iy = int(xs[best] + x0), int(ys[best] + y0)

            work = cand.astype(np.uint8)
            ff_mask = np.zeros((h + 2, w + 2), dtype=np.uint8)
            area, _, _, _ = cv2.floodFill(work, ff_mask, (ix, iy), 2, flags=4)
            # Safety cap: never allow runaway interior flood > 45000px (china basket arch is ~26500px)
            if 0 < area <= 45000:
                hole_pixels = work == 2
                out_bg |= hole_pixels
                cand &= ~hole_pixels
                holes_added += 1

    if cfg.get("autoInteriorHoles", False):
        bg_thresh = float(cfg.get("bgThresh", 10.0))
        min_area = int(cfg.get("autoHoleMinArea", 20))
        max_wdist = float(cfg.get("autoHoleMaxWDist", 6.0))
        max_dist_from_bg = cfg.get("autoHoleMaxDistFromBg", None)
        ext_dist = (
            ndimage.distance_transform_edt(~out_bg) if max_dist_from_bg is not None else None
        )
        cand = (d_rgb <= bg_thresh) & (~out_bg)
        n_lbl, labels, stats, _ = cv2.connectedComponentsWithStats(cand.astype(np.uint8), connectivity=4)
        for lbl in range(1, n_lbl):
            area = int(stats[lbl, cv2.CC_STAT_AREA])
            if area < min_area or area > 15000:
                continue
            comp = labels == lbl
            if ext_dist is not None and float(ext_dist[comp].min()) > float(max_dist_from_bg):
                continue
            mean_rgb = rgb[comp].mean(axis=0)
            wdist = float(np.linalg.norm(mean_rgb - 255.0))
            if wdist <= max_wdist:
                out_bg |= comp
                holes_added += 1

    return out_bg, holes_added


def compute_cutout_rgba(
    rgb_u8: np.ndarray, cfg: dict[str, Any]
) -> tuple[np.ndarray, dict[str, Any]]:
    """
    Core intelligent cutout + closed-form color unmixing pipeline.
    Returns float32 RGBA in [0..255] range and diagnostic metadata.
    """
    h, w, _ = rgb_u8.shape
    rgb = rgb_u8.astype(np.float32)
    bg_rgb, bg_std = sample_border_bg(rgb)

    special_mode = cfg.get("specialMode", "")
    bg_thresh = float(cfg.get("bgThresh", 11.0))
    band_px = int(cfg.get("bandPx", 3))
    close_gaps = int(cfg.get("closeGaps", 0))
    unmix_strength = float(cfg.get("unmixStrength", 0.92))
    preserve_steam = bool(cfg.get("preserveSteam", False))
    protect_white_interior = bool(cfg.get("protectWhiteInterior", False))

    diff_vec = rgb - bg_rgb[None, None, :]
    d_rgb = np.linalg.norm(diff_vec, axis=2)

    # For textured paper (trinket_fish_cookie), also consider max channel deviation + subtle blur
    if special_mode == "textured_paper":
        smooth = cv2.GaussianBlur(rgb, (5, 5), 0)
        d_smooth = np.linalg.norm(smooth - bg_rgb[None, None, :], axis=2)
        d_eff = 0.65 * d_rgb + 0.35 * d_smooth
    else:
        d_eff = d_rgb

    # Build background-eligible mask with optional conservative gap closing on outline barrier
    bg_eligible = d_eff <= bg_thresh
    if close_gaps > 0:
        barrier = (d_eff > bg_thresh * 1.15).astype(np.uint8)
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
        closed = cv2.morphologyEx(barrier, cv2.MORPH_CLOSE, kernel, iterations=close_gaps)
        gap_bridges = (closed == 1) & (barrier == 0)
        bg_eligible = bg_eligible & (~gap_bridges)

    bg_mask = flood_fill_exterior(bg_eligible)

    # For textured_paper, gently clean stray 1-2px isolated paper specks completely outside the main subject
    if special_mode == "textured_paper":
        fg_temp = (~bg_mask).astype(np.uint8)
        n_lbl, labels, stats, _ = cv2.connectedComponentsWithStats(fg_temp, connectivity=8)
        if n_lbl > 2:
            areas = stats[1:, cv2.CC_STAT_AREA]
            max_area = int(areas.max())
            for lbl in range(1, n_lbl):
                if stats[lbl, cv2.CC_STAT_AREA] < max(120, int(max_area * 0.002)):
                    bg_mask |= labels == lbl

    # Verified interior cutout holes
    bg_mask, holes_added = add_interior_holes(rgb, bg_rgb, d_eff, bg_mask, cfg)

    fg_raw = ~bg_mask
    dist_to_bg = ndimage.distance_transform_edt(fg_raw)

    # Geodesic V-notch fringe detection:
    # Expand from bg_mask into narrow bright anti-aliased V-notches (e.g. between dark cat fur tufts)
    # WITHOUT ever crossing the warm-brown outline barrier into white fur/tofu/porcelain interiors!
    if special_mode in ("wispy_fur", "glass_cloche"):
        geodesic_fringe = np.zeros_like(bg_mask)
    else:
        if preserve_steam:
            notch_thresh = max(bg_thresh + 6.0, 18.0)
            notch_max_dist = 3.0
        elif protect_white_interior:
            notch_thresh = max(bg_thresh + 10.0, 22.0)
            notch_max_dist = 3.5
        else:
            notch_thresh = max(bg_thresh + 42.0, 56.0)
            notch_max_dist = 7.0

        # Pixels reachable from bg_mask via bright non-outline pixels within notch_max_dist
        passable = bg_mask | (fg_raw & (d_eff <= notch_thresh) & (dist_to_bg <= notch_max_dist))
        # Keep only components connected to bg_mask
        n_c, lbl_c = cv2.connectedComponents(passable.astype(np.uint8), connectivity=4)
        bg_labels = np.unique(lbl_c[bg_mask])
        bg_labels = bg_labels[bg_labels > 0]
        connected_passable = np.isin(lbl_c, bg_labels)
        geodesic_fringe = connected_passable & fg_raw

    # Identify definite foreground core (`sure_fg`) for clean color propagation:
    # 1. Deep interior pixels NOT in geodesic_fringe (dist_to_bg > band_px)
    # 2. Strong dark/saturated stroke ridges (preserves thin whiskers, wagging lines, sparkles!)
    if special_mode == "wispy_fur":
        sure_fg = (dist_to_bg > 6.0) | (fg_raw & (d_rgb >= 85.0))
    elif preserve_steam:
        sure_fg = ((dist_to_bg > band_px) & (~geodesic_fringe)) | (
            fg_raw & (~geodesic_fringe) & (dist_to_bg > 1.2) & (d_rgb >= 42.0)
        )
    else:
        sure_fg = ((dist_to_bg > band_px) & (~geodesic_fringe)) | (
            fg_raw & (~geodesic_fringe) & (dist_to_bg > 1.0) & (d_rgb >= 52.0)
        )

    # Fallback if an unusually tiny element has no sure_fg
    if not np.any(sure_fg):
        sure_fg = fg_raw

    # Nearest-neighbor propagation of definite foreground color into the edge transition band
    _, nearest_idx = ndimage.distance_transform_edt(~sure_fg, return_indices=True)
    f_est = rgb[nearest_idx[0], nearest_idx[1]]
    # Slightly smooth f_est inside the edge band to prevent single-pixel color chatter
    f_est_smooth = cv2.GaussianBlur(f_est, (3, 3), 0.7)
    edge_band = (fg_raw & (~sure_fg)) | geodesic_fringe
    f_est = np.where(edge_band[..., None], f_est_smooth, f_est)

    # Solve C = alpha * F_est + (1 - alpha) * B via least-squares projection onto (F_est - B)
    fb = f_est - bg_rgb[None, None, :]
    cb = rgb - bg_rgb[None, None, :]
    fb_sq = np.sum(fb * fb, axis=2)
    fb_norm = np.sqrt(fb_sq)
    dot_cb_fb = np.sum(cb * fb, axis=2)

    alpha_proj = np.clip(dot_cb_fb / (fb_sq + 1e-6), 0.0, 1.0)

    # Initialize alpha: 1.0 in sure_fg, 0.0 in bg_mask
    alpha = np.where(fg_raw, 1.0, 0.0).astype(np.float32)

    if special_mode == "wispy_fur":
        # Smooth delicate hair alpha for dust bunny outer hairs without losing curl tips
        hair_zone = fg_raw & (dist_to_bg <= 6.0)
        alpha_hair = np.clip((d_rgb - 4.0) / 72.0, 0.0, 1.0)
        core_blend = np.clip((dist_to_bg - 2.0) / 4.0, 0.0, 1.0)
        alpha_wispy = np.maximum(alpha_hair, core_blend)
        strong_hair = fb_norm >= 55.0
        alpha_edge = np.where(strong_hair, np.maximum(alpha_proj, alpha_wispy * 0.85), alpha_wispy)
        alpha = np.where(hair_zone, alpha_edge, alpha)
    else:
        distinct_fg = fb_norm >= 42.0
        if protect_white_interior:
            # Never chew into Samoyed's white fur! Gentle 1px AA only at outermost boundary
            pale_alpha = np.clip((dist_to_bg - 0.15) / 1.25, 0.0, 1.0)
            edge_alpha = np.where(distinct_fg, alpha_proj, pale_alpha)
        elif preserve_steam:
            # Allow delicate semi-transparent soft transition on pale steam edges
            steam_alpha = np.clip((d_rgb - (bg_thresh * 0.45)) / 26.0, 0.0, 1.0)
            steam_alpha = np.where(dist_to_bg > 2.2, np.maximum(steam_alpha, 0.68), steam_alpha)
            edge_alpha = np.where(distinct_fg, alpha_proj, steam_alpha)
        else:
            pale_alpha = np.clip((dist_to_bg - 0.15) / 1.35, 0.0, 1.0)
            edge_alpha = np.where(distinct_fg, alpha_proj, pale_alpha)

        # Protect interior of edge band from accidental pinholes, EXCEPT inside geodesic V-notches
        # (where trapped white background must stay transparent) and steam wisps
        if not preserve_steam:
            deep_edge = edge_band & (~geodesic_fringe) & (dist_to_bg > max(1.8, band_px - 0.7))
            edge_alpha = np.where(deep_edge, np.maximum(edge_alpha, 0.92), edge_alpha)

        # Inside geodesic V-notches, trust alpha_proj directly and drop very bright background spill cleanly
        notch_alpha = np.where(distinct_fg, alpha_proj, np.clip((d_rgb - bg_thresh) / 36.0, 0.0, 1.0))
        edge_alpha = np.where(geodesic_fringe, np.minimum(edge_alpha, notch_alpha), edge_alpha)

        alpha = np.where(edge_band, edge_alpha, alpha)

    # Remove near-invisible dust pixels cleanly
    alpha = np.where(alpha < 0.04, 0.0, alpha)

    # Unmix foreground RGB in semi-transparent boundary pixels to eradicate white halo on dark backgrounds!
    # C = a * F + (1 - a) * B  =>  F_exact = (C - (1 - a) * B) / a
    semi_mask = (alpha > 0.04) & (alpha < 0.985) & (fb_norm >= 32.0)
    safe_a = np.maximum(alpha, 0.12)[..., None]
    f_exact = np.clip((rgb - (1.0 - alpha[..., None]) * bg_rgb[None, None, :]) / safe_a, 0.0, 255.0)
    blend_w = np.clip((alpha - 0.18) / 0.50, 0.0, 1.0)[..., None]
    f_reconstructed = blend_w * f_exact + (1.0 - blend_w) * f_est
    rgb_out = np.where(
        semi_mask[..., None],
        unmix_strength * f_reconstructed + (1.0 - unmix_strength) * rgb,
        rgb,
    )

    # For pale steam pixels with partial alpha, gently lift toward warm cream so steam stays soft & warm on dark bg
    if preserve_steam:
        pale_semi = (alpha > 0.04) & (alpha < 0.96) & (fb_norm < 32.0)
        warm_cream = np.array([252.0, 248.0, 240.0], dtype=np.float32)
        rgb_out = np.where(pale_semi[..., None], 0.5 * rgb + 0.5 * warm_cream, rgb_out)

    # Zero RGB where fully transparent for clean compression
    rgb_out = np.where((alpha > 0.0)[..., None], rgb_out, 0.0)

    rgba = np.dstack([np.clip(rgb_out, 0.0, 255.0), np.clip(alpha * 255.0, 0.0, 255.0)]).astype(np.float32)

    # Special localized glass dome translucency reconstruction for obj_meal_cloche
    if special_mode == "glass_cloche":
        rgba = apply_glass_cloche_matting(rgb, rgba)

    diag = {
        "bgRgb": [round(float(v), 1) for v in bg_rgb],
        "bgStd": round(bg_std, 2),
        "holesRemoved": holes_added,
        "specialMode": special_mode or ("preserve_steam" if preserve_steam else "standard"),
    }
    return rgba, diag


def apply_glass_cloche_matting(raw_rgb: np.ndarray, rgba: np.ndarray) -> np.ndarray:
    """
    Reconstruct realistic hand-drawn translucent glass alpha for the upper air cavity
    of obj_meal_cloche.png (strictly inside the dome and above the wooden tray/plate),
    preserving:
      - opaque warm-brown dome outline & top glass knob
      - luminous curved white specular reflections on the glass
      - delicate rising steam wisps inside the dome
      - 100% opaque wooden tray, ceramic plate, omelet, parsley, and heart note card.
    """
    h, w, _ = raw_rgb.shape
    out = rgba.copy()
    r, g, b = raw_rgb[:, :, 0], raw_rgb[:, :, 1], raw_rgb[:, :, 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    warmth = r - b
    sat = np.max(raw_rgb, axis=2) - np.min(raw_rgb, axis=2)

    # Identify obstacles that bound the upper glass air cavity:
    # 1. Exterior background (already transparent)
    # 2. Dark warm-brown outlines (dome rim, knob base, plate rim, tray rim)
    # 3. Warm wooden tray & omelet & green parsley (warmth > 20 or high saturation or dark)
    gray_u8 = lum.astype(np.uint8)
    gx = cv2.Sobel(gray_u8, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray_u8, cv2.CV_32F, 0, 1, ksize=3)
    grad = np.sqrt(gx * gx + gy * gy)

    # Glass air pixels are bright (lum >= 198), low saturation (sat <= 34), not strongly warm wood (warmth <= 22),
    # and strictly above the lower plate/tray area (y < 525) and inside x in [210..790]
    yy, xx = np.mgrid[0:h, 0:w]
    in_upper_dome_box = (xx >= 210) & (xx <= 790) & (yy >= 230) & (yy <= 530)

    # Wooden tray & dark brown outlines act as hard barrier
    is_wood_or_food = (warmth > 22.0) & (lum < 236.0)
    is_outline = lum < 172.0
    # Elliptical mask for top glass knob & collar so there is never a rectangular seam under the knob
    is_knob = (((xx - 500.0) / 62.0) ** 2 + ((yy - 210.0) / 62.0) ** 2) <= 1.0

    # Candidate clear/tinted glass cavity pixels
    glass_cand = (
        in_upper_dome_box
        & (out[:, :, 3] > 200.0)
        & (~is_wood_or_food)
        & (~is_outline)
        & (~is_knob)
        & (sat <= 40.0)
        & (lum >= 175.0)
    )

    # Flood fill from verified center-upper glass dome seeds (left, top-center, right of steam)
    # so we ONLY touch the contiguous upper glass air cavity and NEVER touch the ceramic plate or note card!
    glass_region = np.zeros((h, w), dtype=bool)
    for sx, sy in [(350, 355), (500, 305), (640, 345), (275, 420), (725, 415)]:
        if glass_cand[sy, sx]:
            work = glass_cand.astype(np.uint8)
            ff = np.zeros((h + 2, w + 2), dtype=np.uint8)
            cv2.floodFill(work, ff, (sx, sy), 2, flags=4)
            glass_region |= (work == 2)

    # Smoothly fill any small internal cavities (e.g. inside steam lines) without leaking outside dome
    k11 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))
    glass_region_closed = cv2.morphologyEx(glass_region.astype(np.uint8), cv2.MORPH_CLOSE, k11).astype(bool)
    glass_region = glass_region_closed & (~is_outline) & (~is_wood_or_food) & (~is_knob) & in_upper_dome_box & (out[:, :, 3] > 180.0)

    # Soft mask feathering so transition from translucent glass to opaque dome rim / wooden tray is buttery smooth
    glass_weight = cv2.GaussianBlur(glass_region.astype(np.float32), (11, 11), 2.8)

    # Smooth continuous glass opacity inside the dome cavity (no harsh luminance cliffs or blotches):
    spec_zone = (
        ((xx >= 240) & (xx <= 435) & (yy >= 275) & (yy <= 505))  # Left curved reflection streak
        | ((xx >= 660) & (xx <= 768) & (yy >= 300) & (yy <= 475))  # Right subtle rim reflection
    ).astype(np.float32)
    spec_zone_soft = cv2.GaussianBlur(spec_zone, (17, 17), 4.5)
    lum_for_spec = cv2.GaussianBlur(lum, (5, 5), 1.2)
    spec_ramp = np.clip((lum_for_spec - 245.5) / 8.5, 0.0, 1.0) * np.clip((16.0 - sat) / 10.0, 0.0, 1.0)
    is_specular_soft = cv2.GaussianBlur(spec_ramp * spec_zone_soft, (13, 13), 3.0)

    # Smooth warm rising steam wisps inside dome center
    in_steam_zone = ((xx >= 400) & (xx <= 600) & (yy >= 320) & (yy <= 480)).astype(np.float32)
    steam_zone_soft = cv2.GaussianBlur(in_steam_zone, (17, 17), 4.5)
    steam_ramp = np.clip((lum_for_spec - 236.0) / 14.0, 0.0, 1.0) * np.clip((warmth - 1.5) / 8.0, 0.0, 1.0)
    is_steam_soft = cv2.GaussianBlur(steam_ramp * steam_zone_soft, (11, 11), 2.5)

    # Base glass alpha from subtle inner rim shading (higher clean floor = 0.28 so no dark blotches)
    lum_smooth = cv2.GaussianBlur(lum, (13, 13), 3.2)
    shade_factor = np.clip((248.0 - lum_smooth) / 56.0, 0.0, 1.0)
    glass_alpha = 0.28 + 0.40 * shade_factor
    glass_alpha = np.maximum(glass_alpha, 0.28 + 0.48 * is_specular_soft)
    glass_alpha = np.maximum(glass_alpha, 0.28 + 0.26 * is_steam_soft)
    glass_alpha = np.clip(glass_alpha, 0.28, 0.82)

    # Glass RGB: smooth luminous cool-warm glass tint + creamy white glare
    glass_rgb = raw_rgb.copy()
    rim_boost = np.clip(shade_factor, 0.0, 1.0)[..., None]
    cool_tint = np.array([224.0, 232.0, 236.0], dtype=np.float32)
    glass_rgb = (1.0 - 0.30 * rim_boost) * glass_rgb + (0.30 * rim_boost) * cool_tint
    spec_white = np.array([255.0, 254.0, 250.0], dtype=np.float32)
    glass_rgb = (1.0 - is_specular_soft[..., None]) * glass_rgb + is_specular_soft[..., None] * spec_white
    steam_cream = np.array([255.0, 251.0, 242.0], dtype=np.float32)
    glass_rgb = (1.0 - 0.65 * is_steam_soft[..., None]) * glass_rgb + (0.65 * is_steam_soft[..., None]) * steam_cream

    # Blend glass reconstruction into output using feathered glass_weight
    orig_alpha_01 = out[:, :, 3] / 255.0
    target_alpha_01 = orig_alpha_01 * (1.0 - glass_weight) + (orig_alpha_01 * glass_alpha) * glass_weight
    out[:, :, :3] = out[:, :, :3] * (1.0 - glass_weight[..., None]) + glass_rgb * glass_weight[..., None]
    out[:, :, 3] = np.clip(target_alpha_01 * 255.0, 0.0, 255.0)
    return out


def resize_premultiplied_rgba(rgba_f32: np.ndarray, target_size: tuple[int, int]) -> Image.Image:
    """High-quality Lanczos resize in premultiplied float32 alpha space (prevents dark/white halo bleeding)."""
    tw, th = target_size
    h, w, _ = rgba_f32.shape
    if (w, h) == (tw, th):
        return Image.fromarray(np.clip(np.round(rgba_f32), 0, 255).astype(np.uint8), mode="RGBA")

    rgb = rgba_f32[:, :, :3] / 255.0
    a = rgba_f32[:, :, 3] / 255.0
    rgb_pre = rgb * a[..., None]

    channels = []
    for c in range(3):
        ch_img = Image.fromarray(rgb_pre[:, :, c].astype(np.float32), mode="F")
        ch_res = ch_img.resize((tw, th), resample=Image.Resampling.LANCZOS)
        channels.append(np.array(ch_res, dtype=np.float32))
    a_img = Image.fromarray(a.astype(np.float32), mode="F")
    a_res = np.clip(np.array(a_img.resize((tw, th), resample=Image.Resampling.LANCZOS), dtype=np.float32), 0.0, 1.0)

    rgb_pre_res = np.stack(channels, axis=2)
    rgb_out = np.zeros((th, tw, 3), dtype=np.float32)
    valid = a_res > 1e-4
    rgb_out[valid] = np.clip(rgb_pre_res[valid] / a_res[valid, None], 0.0, 1.0)

    # Clean tiny Lanczos ringing noise in fully transparent exterior
    a_res = np.where(a_res < 0.008, 0.0, a_res)
    rgb_out[a_res == 0.0] = 0.0

    rgba_u8 = np.dstack([
        np.clip(np.round(rgb_out * 255.0), 0, 255),
        np.clip(np.round(a_res * 255.0), 0, 255),
    ]).astype(np.uint8)
    return Image.fromarray(rgba_u8, mode="RGBA")


def compute_bbox_and_anchor(
    img: Image.Image, category: str, has_alpha: bool
) -> tuple[dict[str, int], float, float]:
    w, h = img.size
    if not has_alpha:
        return {"x": 0, "y": 0, "width": w, "height": h}, 0.5, 0.5

    alpha = np.array(img.getchannel("A"))
    # Use alpha >= 20 for visible bbox, alpha >= 120 for solid foot baseline on pets
    vis_ys, vis_xs = np.where(alpha >= 20)
    if len(vis_xs) == 0:
        return {"x": 0, "y": 0, "width": w, "height": h}, 0.5, 0.5

    x0, x1 = int(vis_xs.min()), int(vis_xs.max())
    y0, y1 = int(vis_ys.min()), int(vis_ys.max())
    bbox = {"x": x0, "y": y0, "width": x1 - x0 + 1, "height": y1 - y0 + 1}

    if category == "pets":
        # Ground baseline: bottom of solid paw pixels (alpha >= 120), ignoring tiny trailing AA pixels
        solid_ys, solid_xs = np.where(alpha >= 120)
        if len(solid_ys) > 0:
            foot_y = int(solid_ys.max()) + 1
            # Foot horizontal center: mean X of solid pixels in the bottom 18% of the pet's height
            band_top = foot_y - max(8, int((foot_y - int(solid_ys.min())) * 0.18))
            foot_xs = solid_xs[solid_ys >= band_top]
            foot_x = float(foot_xs.mean()) if len(foot_xs) > 0 else (x0 + x1) / 2.0
            anchor_x = round(foot_x / w, 4)
            anchor_y = round(min(1.0, foot_y / h), 4)
        else:
            anchor_x = round(((x0 + x1) / 2.0) / w, 4)
            anchor_y = round((y1 + 1) / h, 4)
    elif category in ("objects", "trinkets"):
        anchor_x = round(((x0 + x1) / 2.0) / w, 4)
        anchor_y = round((y1 + 1) / h, 4)
    else:
        anchor_x = round(((x0 + x1) / 2.0) / w, 4)
        anchor_y = round(((y0 + y1) / 2.0) / h, 4)

    return bbox, anchor_x, anchor_y


def parse_pet_meta(asset_id: str) -> tuple[str, str] | None:
    m = re.match(r"^pet_([cg]\d{2})_[a-z]+_(idle|sleep|happy)$", asset_id)
    if not m:
        return None
    return m.group(1), m.group(2)


def main() -> None:
    assert_v2_assets_protected()
    parser = argparse.ArgumentParser(description="Process raw PNG assets into production WebPs.")
    parser.add_argument("--only", type=str, default="", help="Comma-separated asset IDs to reprocess incrementally.")
    args = parser.parse_args()
    only_ids = {s.strip() for s in args.only.split(",") if s.strip()}

    t0 = time.time()
    MASKS_DIR.mkdir(parents=True, exist_ok=True)
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    DIAG_DIR.mkdir(parents=True, exist_ok=True)

    raw_manifest = json.loads(RAW_MANIFEST.read_text(encoding="utf-8"))
    overrides_doc = json.loads(OVERRIDES_PATH.read_text(encoding="utf-8"))
    cat_defaults = overrides_doc["categoryDefaults"]
    asset_overrides = overrides_doc["assetOverrides"]
    pet_scale_groups = overrides_doc["petScaleGroups"]
    high_risk_set = set(overrides_doc["highRiskIds"])

    existing_by_id: dict[str, dict[str, Any]] = {}
    if only_ids and OUT_MANIFEST_PATH.exists():
        prev = json.loads(OUT_MANIFEST_PATH.read_text(encoding="utf-8"))
        existing_by_id = {a["id"]: a for a in prev.get("assets", [])}

    processed_entries: list[dict[str, Any]] = []
    cat_stats: dict[str, dict[str, Any]] = defaultdict(
        lambda: {"count": 0, "rawBytes": 0, "webpBytes": 0}
    )

    total_raw_bytes = 0
    total_webp_bytes = 0

    for entry in raw_manifest["assets"]:
        aid = entry["id"]
        cat = entry["category"]
        if only_ids and aid not in only_ids and aid in existing_by_id:
            item = existing_by_id[aid]
            processed_entries.append(item)
            total_raw_bytes += item["originalFileSize"]
            total_webp_bytes += item["fileSize"]
            cat_stats[cat]["count"] += 1
            cat_stats[cat]["rawBytes"] += item["originalFileSize"]
            cat_stats[cat]["webpBytes"] += item["fileSize"]
            continue
        raw_rel = entry["path"]
        raw_path = RAW_ROOT / raw_rel
        orig_size = raw_path.stat().st_size
        total_raw_bytes += orig_size

        cfg = dict(cat_defaults[cat])
        if aid in asset_overrides:
            cfg.update(asset_overrides[aid])

        mode = cfg["mode"]
        tw, th = cfg["targetSize"]
        webp_q = int(cfg.get("webpQuality", 88))
        alpha_q = int(cfg.get("alphaQuality", 100))

        # Determine output path (same folder hierarchy under public/assets/, .webp extension)
        rel_inside_assets = Path(raw_rel).relative_to("assets").with_suffix(".webp")
        out_path = OUT_ASSETS_ROOT / rel_inside_assets
        out_path.parent.mkdir(parents=True, exist_ok=True)

        diag_info: dict[str, Any] = {"mode": mode}

        with Image.open(raw_path) as raw_im:
            orig_w, orig_h = raw_im.size
            if mode == "opaque":
                rgb_im = raw_im.convert("RGB")
                if (orig_w, orig_h) != (tw, th):
                    out_im = rgb_im.resize((tw, th), resample=Image.Resampling.LANCZOS)
                else:
                    out_im = rgb_im
                has_alpha = False
                out_im.save(out_path, format="WEBP", quality=webp_q, method=6)
            elif mode == "preserve_alpha":
                rgba_arr = np.array(raw_im.convert("RGBA"), dtype=np.float32)
                out_im = resize_premultiplied_rgba(rgba_arr, (tw, th))
                has_alpha = True
                # Save alpha mask for visual inspection in review page
                out_im.getchannel("A").save(MASKS_DIR / f"{aid}_mask.png")
                out_im.save(
                    out_path,
                    format="WEBP",
                    quality=webp_q,
                    alpha_quality=alpha_q,
                    method=6,
                )
            elif mode == "cutout":
                rgb_arr = np.array(raw_im.convert("RGB"))
                rgba_f32, diag_cut = compute_cutout_rgba(rgb_arr, cfg)
                diag_info.update(diag_cut)
                out_im = resize_premultiplied_rgba(rgba_f32, (tw, th))
                has_alpha = True
                # Save mask for review page mask-inspection mode
                out_im.getchannel("A").save(MASKS_DIR / f"{aid}_mask.png")
                out_im.save(
                    out_path,
                    format="WEBP",
                    quality=webp_q,
                    alpha_quality=alpha_q,
                    method=6,
                )
            else:
                raise ValueError(f"Unknown processing mode: {mode} for {aid}")

        webp_size = out_path.stat().st_size
        total_webp_bytes += webp_size
        bbox, anchor_x, anchor_y = compute_bbox_and_anchor(out_im, cat, has_alpha)

        # Compute transparent pixel ratio for diagnostics
        if has_alpha:
            a_arr = np.array(out_im.getchannel("A"))
            transparent_ratio = round(float((a_arr < 16).mean()), 4)
            semi_ratio = round(float(((a_arr >= 16) & (a_arr < 240)).mean()), 4)
        else:
            transparent_ratio = 0.0
            semi_ratio = 0.0

        item: dict[str, Any] = {
            "id": aid,
            "category": cat,
            "path": f"assets/{rel_inside_assets.as_posix()}",
            "rawPath": raw_rel,
            "width": tw,
            "height": th,
            "originalWidth": orig_w,
            "originalHeight": orig_h,
            "fileSize": webp_size,
            "originalFileSize": orig_size,
            "compressionRatio": round(1.0 - (webp_size / orig_size), 4),
            "hasAlpha": has_alpha,
            "visibleBoundingBox": bbox,
            "anchorX": anchor_x,
            "anchorY": anchor_y,
            "scaleGroup": None,
            "zhName": entry["zh_name"],
            "isHighRisk": aid in high_risk_set,
            "notes": cfg.get("notes", ""),
            "transparentRatio": transparent_ratio,
            "semiTransparentRatio": semi_ratio,
            "processing": diag_info,
        }

        pet_meta = parse_pet_meta(aid)
        if pet_meta:
            pet_code, pose = pet_meta
            sg = pet_scale_groups[pet_code]
            item["petCode"] = pet_code
            item["pose"] = pose
            item["scaleGroup"] = sg["scaleGroup"]
            item["targetRelativeHeight"] = sg["targetRelativeHeight"]

        processed_entries.append(item)
        cat_stats[cat]["count"] += 1
        cat_stats[cat]["rawBytes"] += orig_size
        cat_stats[cat]["webpBytes"] += webp_size

    # Second pass for pets: derive consistent per-pet worldScale from each pet's idle visible body height
    # so all 12 pets strictly obey Section 9.2 relative heights (G01/G05/G06=1.0, G03=0.82, G02/G04=0.65, Cats=0.60)
    # and sleep pose naturally stays shorter instead of getting blown up!
    pet_idle_by_code: dict[str, dict[str, Any]] = {}
    for item in processed_entries:
        if item.get("category") == "pets" and item.get("pose") == "idle":
            pet_idle_by_code[item["petCode"]] = item

    for item in processed_entries:
        if item.get("category") != "pets":
            continue
        code = item["petCode"]
        pose = item["pose"]
        idle_item = pet_idle_by_code[code]
        target_h = float(idle_item["targetRelativeHeight"])
        idle_bbox_h_norm = idle_item["visibleBoundingBox"]["height"] / float(idle_item["height"])
        idle_bbox_w_norm = idle_item["visibleBoundingBox"]["width"] / float(idle_item["width"])

        # Base canvas height multiplier so idle's visible body equals `target_h` (where 1.0 = large_dog reference)
        base_canvas_scale = target_h / idle_bbox_h_norm

        cur_bbox_h_norm = item["visibleBoundingBox"]["height"] / float(item["height"])
        cur_bbox_w_norm = item["visibleBoundingBox"]["width"] / float(item["width"])

        if pose == "idle":
            pose_canvas_scale = base_canvas_scale
        elif pose == "happy":
            # Keep same physical animal size as idle; gently compensate only if raw drawing zoom differs significantly
            h_ratio = cur_bbox_h_norm / idle_bbox_h_norm
            if h_ratio > 1.18 or h_ratio < 0.85:
                # Gently pull halfway toward idle height while preserving natural happy stretch/hop
                pose_canvas_scale = base_canvas_scale * (1.0 / np.clip(h_ratio, 0.88, 1.15))
            else:
                pose_canvas_scale = base_canvas_scale
        else:  # sleep
            # Curled sleep naturally becomes shorter (~0.55-0.72 of idle height) and ~1.0-1.3x idle width.
            # Keep physical body consistent with idle: calibrate gently if raw sleep drawing was zoomed too big/small
            # by checking width ratio (curled dog/cat shouldn't look wider than ~1.35x its sitting width).
            w_ratio = cur_bbox_w_norm / max(idle_bbox_w_norm, 0.1)
            if w_ratio > 1.38:
                pose_canvas_scale = base_canvas_scale * (1.32 / w_ratio)
            elif w_ratio < 0.88:
                pose_canvas_scale = base_canvas_scale * (0.95 / w_ratio)
            else:
                pose_canvas_scale = base_canvas_scale

        item["canvasHeightMultiplier"] = round(float(pose_canvas_scale), 4)
        item["effectiveVisualHeight"] = round(float(pose_canvas_scale * cur_bbox_h_norm), 4)
        item["effectiveVisualWidth"] = round(float(pose_canvas_scale * cur_bbox_w_norm), 4)

    # Write frontend-facing manifest (clean, comprehensive)
    out_manifest = {
        "project": "我们的小家 / Nuestro Hogar (1F)",
        "version": 1,
        "total": len(processed_entries),
        "totalBytes": total_webp_bytes,
        "totalMB": round(total_webp_bytes / (1024 * 1024), 2),
        "originalTotalBytes": total_raw_bytes,
        "originalTotalMB": round(total_raw_bytes / (1024 * 1024), 2),
        "categories": {
            cat: {
                "count": s["count"],
                "rawBytes": s["rawBytes"],
                "rawMB": round(s["rawBytes"] / (1024 * 1024), 2),
                "webpBytes": s["webpBytes"],
                "webpMB": round(s["webpBytes"] / (1024 * 1024), 2),
                "savedPercent": round((1.0 - s["webpBytes"] / s["rawBytes"]) * 100.0, 1),
            }
            for cat, s in cat_stats.items()
        },
        "assets": processed_entries,
    }

    OUT_MANIFEST_PATH.write_text(
        json.dumps(out_manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    elapsed = time.time() - t0
    print(f"=== Phase 1 Processing Complete in {elapsed:.1f}s ===")
    print(
        f"Total: {len(processed_entries)} assets | "
        f"{out_manifest['originalTotalMB']:.2f} MB -> {out_manifest['totalMB']:.2f} MB "
        f"({(1.0 - total_webp_bytes / total_raw_bytes) * 100:.1f}% saved)"
    )
    print("\nBy category:")
    for cat, s in out_manifest["categories"].items():
        print(
            f"  {cat:12s} | n={s['count']:2d} | {s['rawMB']:5.2f} MB -> {s['webpMB']:4.2f} MB (-{s['savedPercent']:4.1f}%)"
        )

    print("\nPet unified scale verification (idle / sleep / happy effective visual heights):")
    grouped_pets = defaultdict(dict)
    for item in processed_entries:
        if item["category"] == "pets":
            grouped_pets[item["petCode"]][item["pose"]] = item
    for code in sorted(grouped_pets.keys()):
        p = grouped_pets[code]
        print(
            f"  {code} ({p['idle']['scaleGroup']:10s} target={p['idle']['targetRelativeHeight']:.2f}) | "
            f"idle: h={p['idle']['effectiveVisualHeight']:.2f} ay={p['idle']['anchorY']:.3f} | "
            f"sleep: h={p['sleep']['effectiveVisualHeight']:.2f} ay={p['sleep']['anchorY']:.3f} | "
            f"happy: h={p['happy']['effectiveVisualHeight']:.2f} ay={p['happy']['anchorY']:.3f}"
        )


if __name__ == "__main__":
    main()
