import type { PetAnchorTag } from '@/data/pets';

/**
 * Pixel-calibrated 1F scene coordinate system (1344 x 756).
 * Every coordinate below was directly measured from work/raw-assets/assets/bg/bg_1f_day.png & bg_1f_night.png.
 */
export const SCENE_WIDTH = 1344;
export const SCENE_HEIGHT = 756;

export interface RectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Exact SVG mask geometry for the Big Living-Room Window (12 glass panes)
 * WITH exact occlusion cutouts for the green window-seat pillow and the floor lamp shade/pole!
 */
export const BIG_WINDOW_LAYOUT = {
  bounds: { x: 386, y: 266, width: 224, height: 162 } as RectBox,
  panes: [
    // Row 0 (top)
    { x: 393.5, y: 272.5, width: 45, height: 43 },
    { x: 446.5, y: 272.5, width: 48.5, height: 43 },
    { x: 503.5, y: 272.5, width: 48.5, height: 43 },
    { x: 560.5, y: 272.5, width: 44, height: 43 },
    // Row 1 (mid)
    { x: 393.5, y: 323.5, width: 45, height: 46 },
    { x: 446.5, y: 323.5, width: 48.5, height: 46 },
    { x: 503.5, y: 323.5, width: 48.5, height: 46 },
    { x: 560.5, y: 323.5, width: 44, height: 46 },
    // Row 2 (bottom)
    { x: 393.5, y: 377.5, width: 45, height: 45 },
    { x: 446.5, y: 377.5, width: 48.5, height: 45 },
    { x: 503.5, y: 377.5, width: 48.5, height: 45 },
    { x: 560.5, y: 377.5, width: 44, height: 45 },
  ],
  /** Foreground objects sitting in front of the big window glass (masked OUT in black) */
  occluders: {
    // Green cushion on bottom-left window seat
    pillowPath: 'M 388 394 L 398 393 L 407 424 L 388 424 Z',
    // Warm floor lamp shade + rim + wooden pole on bottom-right
    lampShadePath:
      'M 566 361 Q 584 358 602 361 L 611 404 Q 584 412 556 404 Z',
    lampPoleRect: { x: 580, y: 403, width: 9, height: 24 },
  },
} as const;

/**
 * Exact perspective SVG paths for the Arched Kitchen Antipode Window (6 panes)
 * measured directly from zoom_arch_window_day.png.
 */
export const ARCH_WINDOW_LAYOUT = {
  bounds: { x: 1094, y: 246, width: 58, height: 168 } as RectBox,
  panePaths: [
    // Top-left arch pane
    'M 1100 297 L 1116 296 L 1116 255 Q 1102 266 1100 297 Z',
    // Top-right arch pane
    'M 1125 254 Q 1143 263 1145 295 L 1125 295 Z',
    // Mid-left pane
    'M 1100 307 L 1116 307 L 1116 353 L 1100 351 Z',
    // Mid-right pane
    'M 1125 307 L 1145 307 L 1145 355 L 1125 353 Z',
    // Bottom-left pane
    'M 1100 360 L 1116 361 L 1116 400 L 1100 396 Z',
    // Bottom-right pane
    'M 1125 362 L 1145 364 L 1145 407 L 1125 402 Z',
  ],
} as const;

/**
 * Exact 6 perspective glass panes on the far-right backyard wooden door
 * (synced subtly with viewer's local sky, with hanging wood sign placed cleanly in front).
 */
export const BACKDOOR_GLASS_LAYOUT = {
  bounds: { x: 1208, y: 325, width: 46, height: 162 } as RectBox,
  panePaths: [
    'M 1210 331 L 1226 333 L 1226 373 L 1210 370 Z',
    'M 1232 334 L 1249 336 L 1249 378 L 1232 375 Z',
    'M 1210 381 L 1226 384 L 1226 424 L 1210 420 Z',
    'M 1232 385 L 1249 388 L 1249 430 L 1232 426 Z',
    'M 1210 431 L 1226 435 L 1226 474 L 1210 468 Z',
    'M 1232 436 L 1249 441 L 1249 482 L 1232 476 Z',
  ],
} as const;

/** Dual wall clocks (measured from 4x zoom_clocks.png) */
export const DUAL_CLOCKS_LAYOUT = {
  cn: { cx: 897.5, cy: 283.5, innerRadius: 20.8, clickRadius: 34 },
  cl: { cx: 974.5, cy: 283.5, innerRadius: 20.8, clickRadius: 34 },
} as const;

/** Interactive hotspots & dynamic scene prop anchors (1344 x 756) */
export const SCENE_PROPS = {
  stairSign: { x: 234, y: 492, width: 54, height: 34, rotateDeg: -11 },
  backdoorSign: { x: 1207, y: 386, width: 42, height: 28, rotateDeg: -8 },
  displayCabinet: { x: 228, y: 338, width: 104, height: 230 },
  /** 16 collectible display slots neatly inside the 3 open wooden shelves of the display cabinet */
  cabinetSlots: [
    // Top shelf (4 shared milestone trinkets, interior width x ≈ 271..329)
    { x: 279, y: 386, size: 19 },
    { x: 294, y: 386, size: 19 },
    { x: 309, y: 386, size: 19 },
    { x: 323, y: 386, size: 18 },
    // Mid shelf (6 pet keepsakes)
    { x: 278, y: 432, size: 18 },
    { x: 289, y: 432, size: 18 },
    { x: 300, y: 432, size: 18 },
    { x: 311, y: 432, size: 18 },
    { x: 322, y: 432, size: 18 },
    { x: 284, y: 421, size: 16 },
    // Lower shelf (6 pet keepsakes)
    { x: 278, y: 478, size: 18 },
    { x: 289, y: 478, size: 18 },
    { x: 300, y: 478, size: 18 },
    { x: 311, y: 478, size: 18 },
    { x: 322, y: 478, size: 18 },
    { x: 306, y: 467, size: 16 },
  ],
  floorLamp: { cx: 584, cy: 388, baseX: 584, baseY: 536 },
  mailbox: { x: 620, y: 478, width: 54, height: 60 },
  /** Wall hooks (left = CN current season, right = CL current season, auto-swapping!) */
  hooks: {
    rail: { x: 710, y: 324, width: 120, height: 96 },
    leftSlot: { cx: 740, top: 326, width: 66 },
    rightSlot: { cx: 798, top: 326, width: 66 },
  },
  /** Entryway morning baskets on entryway rug */
  baskets: {
    cn: { cx: 632, bottom: 582, width: 68 },
    cl: { cx: 682, bottom: 588, width: 66 },
  },
  /** Dining table cloche (when partner left a meal) & attracting dish */
  diningTable: {
    hotspot: { x: 722, y: 484, width: 164, height: 74 },
    cloche: { cx: 802, bottom: 530, width: 96 },
    attractingDish: { cx: 760, bottom: 525, width: 54 },
  },
  /** Shared refrigerator (door notes, rescue note, mood stamps) */
  fridge: {
    hotspot: { x: 846, y: 356, width: 108, height: 198 },
    rescueNote: { x: 874, y: 369, width: 54 },
    stickyNotes: [
      { x: 866, y: 444, rotateDeg: -4 },
      { x: 904, y: 448, rotateDeg: 3 },
      { x: 870, y: 486, rotateDeg: 2 },
      { x: 906, y: 490, rotateDeg: -3 },
    ],
    stamps: [
      { x: 916, y: 374, size: 28 },
      { x: 866, y: 400, size: 26 },
      { x: 912, y: 412, size: 26 },
      { x: 892, y: 520, size: 28 },
    ],
  },
  /** Kitchen stovetop & cutting board (daily + fusion cooking) */
  kitchenStove: { x: 970, y: 448, width: 126, height: 64 },
  /**
   * Independent slow cooker / relay pot spot:
   * Painted idle pot sits at x=1101..1164, y=447..498.
   * When idle: we ONLY expose the hotspot (no duplicate pot sprite!).
   * When cooking/warming: overlay obj_pot_cooking matched cleanly to the painted pot's bottom & width!
   */
  relayPot: {
    hotspot: { x: 1090, y: 432, width: 86, height: 80 },
    activeOverlay: { cx: 1133, bottom: 511, width: 106 },
  },
  /** Kitchen arched windowsill herbs (2 mini terracotta pots) */
  herbs: {
    cx: 1109,
    bottom: 423,
    width: 72,
    hotspot: { x: 1072, y: 364, width: 76, height: 64 },
  },
  /** 48h+ away paw note on sofa cushion */
  sofaPawNote: {
    cx: 454,
    bottom: 524,
    width: 48,
  },
  /** Default spawn coordinates for 24h+ dust bunnies (floor corners) */
  dustBunnySpots: [
    { x: 356, y: 616 },
    { x: 942, y: 626 },
    { x: 598, y: 632 },
  ],
} as const;

export interface PetActivityAnchor {
  id: string;
  tag: PetAnchorTag;
  x: number;
  y: number; // ground contact Y in 1344x756 coordinates!
  allowDogs: boolean;
  allowLargeDogs: boolean;
  sleepPreferred?: boolean;
}

/**
 * Named walkable anchors on the 1F floor (and sofa cushion for napping cats).
 * Carefully avoids colliding with the dining table legs, kitchen counter, and fridge.
 */
export const PET_ANCHORS: PetActivityAnchor[] = [
  { id: 'entry_1', tag: 'entry_rug', x: 648, y: 612, allowDogs: true, allowLargeDogs: true },
  { id: 'entry_2', tag: 'entry_rug', x: 604, y: 624, allowDogs: true, allowLargeDogs: true },
  { id: 'living_1', tag: 'living_rug', x: 452, y: 616, allowDogs: true, allowLargeDogs: true },
  { id: 'living_2', tag: 'living_rug', x: 392, y: 628, allowDogs: true, allowLargeDogs: true },
  { id: 'living_3', tag: 'living_rug', x: 516, y: 626, allowDogs: true, allowLargeDogs: true },
  { id: 'sofa_front_1', tag: 'sofa_front', x: 434, y: 592, allowDogs: true, allowLargeDogs: false },
  { id: 'sofa_front_2', tag: 'sofa_front', x: 508, y: 594, allowDogs: true, allowLargeDogs: false },
  { id: 'sofa_seat_1', tag: 'sofa_seat', x: 446, y: 528, allowDogs: false, allowLargeDogs: false, sleepPreferred: true },
  { id: 'lamp_1', tag: 'lamp_side', x: 566, y: 602, allowDogs: true, allowLargeDogs: true },
  { id: 'window_1', tag: 'window_area', x: 344, y: 602, allowDogs: true, allowLargeDogs: true },
  { id: 'dining_1', tag: 'dining_side', x: 752, y: 644, allowDogs: true, allowLargeDogs: true },
  { id: 'dining_2', tag: 'dining_side', x: 846, y: 646, allowDogs: true, allowLargeDogs: true },
  { id: 'fridge_1', tag: 'fridge_front', x: 924, y: 616, allowDogs: true, allowLargeDogs: true },
  { id: 'kitchen_1', tag: 'kitchen_front', x: 1018, y: 636, allowDogs: true, allowLargeDogs: true },
  { id: 'kitchen_2', tag: 'kitchen_front', x: 1106, y: 638, allowDogs: true, allowLargeDogs: true },
];

/** Reference visual pixel height for a large_dog (scale 1.00) in 1344x756 scene space */
export const LARGE_DOG_REF_VISUAL_HEIGHT = 114;

/** Walkable open floor horizontal & vertical safety clamp */
export const WALKABLE_FLOOR_BOUNDS = {
  minX: 295,
  maxX: 1145,
  minY: 590,
  maxY: 652,
} as const;
