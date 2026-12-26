import type { PetAnchorTag } from '@/data/pets';
import sceneData from '@/data/v2/scene-layout-v2.json';
import petAnchorData from '@/data/v2/pet-anchors.json';
import {
  CORKBOARD_PINNABLE_INNER_RECT_NORM,
  WINTER_TREE_ANCHOR,
} from '@/data/v22/assets';
import type { PlaceableGoodId, RoomSlotId } from '@/types/game';

/**
 * Pixel-calibrated V2.1 1F scene coordinate system (1344 x 756).
 * Source: v2_assets_review2/delivery/metadata/scene-layout-v2.json
 * Every coordinate is measured against the new bg_1f_day.webp / bg_1f_night.webp.
 */
export const SCENE_WIDTH = 1344;
export const SCENE_HEIGHT = 756;

export interface RectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowPane {
  rect: RectBox;
  polygon: number[][];
  svgPath: string;
  areaPx?: number;
}

export interface BigWindowOccluder {
  polygon: number[][];
  svgPath: string;
}

const windows = sceneData.windows;

/** 4 x 4 = 16 glass panes; window seat cushion and sofa-back occlude the lower panes. */
export const BIG_WINDOW_LAYOUT = {
  bounds: windows.bigLivingWindow.bounds as RectBox,
  panes: windows.bigLivingWindow.panes as WindowPane[],
  occluders: {
    greenCushion: windows.bigLivingWindow.occluders.greenCushion as BigWindowOccluder,
    sofaBack: windows.bigLivingWindow.occluders.sofaBack as BigWindowOccluder,
  },
};

/**
 * 2 x 3 = 6 arched kitchen window panes (synced with current viewer sky).
 * Pixel-calibrated directly against bg_1f_day.png / bg_1f_night.png so the sky clips
 * cover every glass & inner anti-aliased rim pixel while keeping wooden mullions crisp.
 * (Original V2 metadata in src/data/v2/scene-layout-v2.json stays untouched.)
 */
export const ARCH_WINDOW_LAYOUT = {
  bounds: { x: 1142, y: 287, width: 39, height: 117 } as RectBox,
  panes: [
    {
      rect: { x: 1143, y: 291, width: 13, height: 35 },
      polygon: [
        [1153, 291], [1152, 292], [1151, 293], [1150, 295], [1149, 296], [1148, 298],
        [1147, 299], [1146, 302], [1145, 305], [1144, 310], [1143, 316], [1143, 326],
        [1150, 326], [1154, 325], [1156, 324], [1156, 293], [1155, 292],
      ],
      svgPath:
        'M 1153 291 H 1155 V 292 H 1153 Z M 1152 292 H 1156 V 293 H 1152 Z M 1151 293 H 1156 V 295 H 1151 Z M 1150 295 H 1156 V 296 H 1150 Z M 1149 296 H 1156 V 298 H 1149 Z M 1148 298 H 1156 V 299 H 1148 Z M 1147 299 H 1156 V 302 H 1147 Z M 1146 302 H 1156 V 305 H 1146 Z M 1145 305 H 1156 V 310 H 1145 Z M 1144 310 H 1156 V 316 H 1144 Z M 1143 316 H 1156 V 324 H 1143 Z M 1143 324 H 1154 V 325 H 1143 Z M 1143 325 H 1150 V 326 H 1143 Z',
      areaPx: 350,
    },
    {
      rect: { x: 1164, y: 287, width: 17, height: 36 },
      polygon: [
        [1165, 287], [1164, 288], [1164, 319], [1165, 321], [1165, 323], [1170, 323],
        [1177, 322], [1180, 321], [1181, 319], [1180, 318], [1179, 309], [1178, 304],
        [1177, 300], [1176, 297], [1175, 294], [1174, 292], [1173, 291], [1172, 289],
        [1169, 288],
      ],
      svgPath:
        'M 1165 287 H 1169 V 288 H 1165 Z M 1164 288 H 1172 V 289 H 1164 Z M 1164 289 H 1173 V 291 H 1164 Z M 1164 291 H 1174 V 292 H 1164 Z M 1164 292 H 1175 V 294 H 1164 Z M 1164 294 H 1176 V 297 H 1164 Z M 1164 297 H 1177 V 300 H 1164 Z M 1164 300 H 1178 V 304 H 1164 Z M 1164 304 H 1179 V 309 H 1164 Z M 1164 309 H 1180 V 318 H 1164 Z M 1164 318 H 1181 V 319 H 1164 Z M 1164 319 H 1180 V 321 H 1164 Z M 1165 321 H 1177 V 322 H 1165 Z M 1165 322 H 1170 V 323 H 1165 Z',
      areaPx: 478,
    },
    {
      rect: { x: 1164, y: 329, width: 17, height: 34 },
      polygon: [
        [1175, 329], [1168, 330], [1165, 331], [1164, 332], [1164, 360], [1165, 363],
        [1179, 363], [1181, 360], [1181, 331], [1180, 330],
      ],
      svgPath:
        'M 1175 329 H 1180 V 330 H 1175 Z M 1168 330 H 1181 V 331 H 1168 Z M 1165 331 H 1181 V 332 H 1165 Z M 1164 332 H 1181 V 360 H 1164 Z M 1164 360 H 1180 V 361 H 1164 Z M 1165 361 H 1180 V 362 H 1165 Z M 1165 362 H 1179 V 363 H 1165 Z',
      areaPx: 555,
    },
    {
      rect: { x: 1142, y: 332, width: 14, height: 31 },
      polygon: [
        [1148, 332], [1144, 333], [1143, 334], [1142, 335], [1143, 363], [1155, 363],
        [1156, 360], [1156, 334], [1155, 333],
      ],
      svgPath:
        'M 1148 332 H 1155 V 333 H 1148 Z M 1144 333 H 1156 V 334 H 1144 Z M 1143 334 H 1156 V 335 H 1143 Z M 1142 335 H 1156 V 360 H 1142 Z M 1143 360 H 1156 V 361 H 1143 Z M 1143 361 H 1155 V 363 H 1143 Z',
      areaPx: 419,
    },
    {
      rect: { x: 1142, y: 370, width: 14, height: 31 },
      polygon: [
        [1144, 370], [1143, 371], [1142, 372], [1143, 399], [1146, 401], [1155, 401],
        [1156, 399], [1155, 371],
      ],
      svgPath:
        'M 1144 370 H 1155 V 371 H 1144 Z M 1143 371 H 1155 V 372 H 1143 Z M 1142 372 H 1156 V 399 H 1142 Z M 1143 399 H 1156 V 400 H 1143 Z M 1146 400 H 1155 V 401 H 1146 Z',
      areaPx: 423,
    },
    {
      rect: { x: 1164, y: 370, width: 17, height: 34 },
      polygon: [
        [1165, 370], [1164, 372], [1164, 401], [1165, 402], [1170, 404], [1180, 404],
        [1181, 401], [1181, 373], [1180, 372],
      ],
      svgPath:
        'M 1165 370 H 1180 V 372 H 1165 Z M 1164 372 H 1180 V 373 H 1164 Z M 1164 373 H 1181 V 375 H 1164 Z M 1164 375 H 1180 V 379 H 1164 Z M 1164 379 H 1181 V 401 H 1164 Z M 1165 401 H 1181 V 402 H 1165 Z M 1165 402 H 1180 V 403 H 1165 Z M 1170 403 H 1180 V 404 H 1170 Z',
      areaPx: 559,
    },
  ] as WindowPane[],
};

/** 2 x 3 = 6 perspective glass panes on the far-right backyard door. */
export const BACKDOOR_GLASS_LAYOUT = {
  bounds: windows.backdoorGlass.bounds as RectBox,
  panes: windows.backdoorGlass.panes as WindowPane[],
};

/** New dual wall clock centers: CN (959.4, 319.8), CL (1031.4, 319.8), inner radius 23. */
export const DUAL_CLOCKS_LAYOUT = {
  cn: sceneData.clocks.cn,
  cl: sceneData.clocks.cl,
} as const;

const p = sceneData.props;
const nav = sceneData.navigation;

/** Interactive hotspots and calibrated prop anchors in 1344 x 756 scene space. */
export const SCENE_PROPS = {
  stairSign: {
    ...p.stairSign.rect,
    rotateDeg: p.stairSign.rotateDeg,
  },
  backdoorSign: {
    ...p.backdoorSign.rect,
    rotateDeg: p.backdoorSign.rotateDeg,
  },
  displayCabinet: {
    ...p.displayCabinet.rect,
    usableShelfArea: p.displayCabinet.usableShelfArea,
    /** slots are center-x / baseline-y measured inside the cabinet */
    cabinetSlots: p.displayCabinet.trinketSlots.map((slot) => ({
      x: slot.x,
      y: slot.y,
      size: slot.size,
      shelf: slot.shelf,
    })),
  },
  sofa: p.sofa,
  floorLamp: {
    cx: p.floorLamp.bulbCenter.cx,
    cy: p.floorLamp.bulbCenter.cy,
    baseX: p.floorLamp.base.x,
    baseY: p.floorLamp.base.y,
    rect: p.floorLamp.rect,
  },
  frontDoor: p.frontDoor,
  entrywayRug: p.entrywayRug,
  mailbox: { ...p.mailbox.rect },
  entrywayParcelGift: p.entrywayParcelGift,
  /** Reverse-season hook rail + two half-height slots. */
  hooks: {
    rail: p.reverseSeasonHooks.hotspot,
    hotspot: p.reverseSeasonHooks.hotspot,
    leftSlot: p.reverseSeasonHooks.leftSlot,
    rightSlot: p.reverseSeasonHooks.rightSlot,
  },
  /** Entryway morning baskets. */
  baskets: p.morningBaskets,
  /** Thin "footprints" ribbon under the two clocks, opening the 48h timeline. */
  timelineEntry: {
    x:
      (DUAL_CLOCKS_LAYOUT.cn.cx + DUAL_CLOCKS_LAYOUT.cl.cx) / 2 -
      48,
    y:
      Math.max(
        DUAL_CLOCKS_LAYOUT.cn.cy + DUAL_CLOCKS_LAYOUT.cn.outerRadius,
        DUAL_CLOCKS_LAYOUT.cl.cy + DUAL_CLOCKS_LAYOUT.cl.outerRadius
      ) + 8,
    width: 96,
    height: 24,
  },
  /** Dining table cloche (layered) and attracting dish. */
  diningTable: {
    hotspot: p.diningTable.fullFootprintRect,
    tabletopRect: p.diningTable.tabletopRect,
    cloche: p.diningTable.cloche,
    /** Two equal, adjacent meal slots inside the real tabletop bounds. */
    clocheSlots: {
      cn: {
        cx: p.diningTable.cloche.cx - p.diningTable.cloche.width / 2,
        bottom: p.diningTable.cloche.bottom,
        width: p.diningTable.cloche.width,
      },
      cl: {
        cx: p.diningTable.cloche.cx + p.diningTable.cloche.width / 2,
        bottom: p.diningTable.cloche.bottom,
        width: p.diningTable.cloche.width,
      },
    } satisfies Record<'cn' | 'cl', { cx: number; bottom: number; width: number }>,
    attractingDish: p.diningTable.attractingDish,
  },
  /** Shared refrigerator (door notes, rescue note, mood stamps). */
  fridge: {
    hotspot: p.fridge.rect,
    noteZone: p.fridge.noteZone,
    rescueNote: p.fridge.rescueNote,
    stickyNotes: p.fridge.stickyNotes,
    stamps: p.fridge.stamps,
  },
  cuttingBoard: { ...p.cuttingBoard.rect },
  /** Kitchen stovetop (daily + fusion cooking). */
  kitchenStove: { ...p.kitchenStove.rect },
  /**
   * Independent relay pot:
   * - Idle: ONLY the painted background pot is shown (never overlay obj_pot_idle).
   * - Active: only clean steam/sparkle layers are added over the painted body.
   */
  relayPot: p.relayPot,
  /** Kitchen arched windowsill herbs. */
  herbs: p.herbs,
  /** 48h+ away paw note on sofa cushion. */
  sofaPawNote: p.sofaPawNote,
  /** 24h+ dust bunny default spots. */
  dustBunnySpots: p.dustBunnySpots,
} as const;

export interface PetActivityAnchor {
  id: string;
  tag: PetAnchorTag;
  x: number;
  y: number;
  allowDogs: boolean;
  allowLargeDogs: boolean;
  sleepPreferred?: boolean;
}

export const PET_ANCHORS: PetActivityAnchor[] = nav.petAnchors as PetActivityAnchor[];
export const WALKABLE_POLYGON = nav.walkablePolygon as number[][];
export const NO_WALK_OBSTACLES = nav.noWalkFurnitureObstacles as Array<{
  id: string;
  polygon: number[][];
}>;

/** Reference visual pixel height for a large_dog (scale 1.00) in 1344x756 scene space. */
export const LARGE_DOG_REF_VISUAL_HEIGHT =
  petAnchorData.referenceLargeDogVisualHeight1344x756;

/** Walkable open floor safety clamp. */
export const WALKABLE_FLOOR_BOUNDS = nav.walkableBounds as {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
};

/** Full-canvas placement box in 1344 x 756 scene coordinates. */
export interface CanvasBox {
  left: number;
  top: number;
  width: number;
  height: number;
  /** Optional tighter interactive hotspot box (keeps decor images pointer-events: none). */
  hotspot?: RectBox;
  /** Optional z-index hint for y-sorting against pets. */
  zIndex?: number;
}

/**
 * V2.2 calibrated 1344 x 756 placement table for the 8 shared home-good slots.
 * Coordinates follow docs/V2.2_ASSETS_REPORT.md §6 to guarantee zero occlusion of
 * window panes, dual clocks, hooks, mailbox, baskets, herbs, relay pot steam, signs,
 * and walkable pet paths.
 */
export const HOME_GOOD_SLOTS_LAYOUT: Readonly<Record<RoomSlotId, CanvasBox>> = {
  /** Shelf plane beside the winter tree (fridge top-left by default). */
  cabinet_top: {
    left: 820,
    top: 290,
    width: 60,
    height: 60,
    hotspot: { x: 824, y: 298, width: 52, height: 42 },
    zIndex: 14,
  },
  /** Floor & sofa-left zone clear of sofaPawNote (x=367..413). */
  sofa_side: {
    left: 248,
    top: 509,
    width: 68,
    height: 68,
    hotspot: { x: 254, y: 514, width: 56, height: 60 },
    zIndex: 572,
  },
  /** Dining table right rim, shifted right/down (visX>=989) to clear dual cloches (<=990). */
  table_side: {
    left: 984,
    top: 488,
    width: 46,
    height: 46,
    hotspot: { x: 991, y: 495, width: 38, height: 30 },
    zIndex: 23,
  },
  /** Fridge top-right shelf plane (same shelf as vinyl player). */
  kitchen_counter: {
    left: 864,
    top: 290,
    width: 55,
    height: 55,
    hotspot: { x: 871, y: 296, width: 42, height: 44 },
    zIndex: 14,
  },
  /** Window-seat left ledge (clear of glass panes x>=300 and sofa). */
  entry_console: {
    left: 251,
    top: 455,
    width: 57,
    height: 57,
    hotspot: { x: 258, y: 459, width: 43, height: 50 },
    zIndex: 16,
  },
  /** Above dual clocks & fridge; hotspot stays strictly above clocks' click circle (y<=282 < 285.8). */
  window_upper: {
    left: 806,
    top: 214,
    width: 324,
    height: 108,
    hotspot: { x: 842, y: 246, width: 252, height: 36 },
    zIndex: 12,
  },
  /** Wall below dual clocks and above stove/cutting board. */
  wall_left: {
    left: 922,
    top: 355,
    width: 109,
    height: 82,
    hotspot: { x: 932, y: 361, width: 88, height: 70 },
    zIndex: 11,
  },
  /** Wall above floor lamp shade (y>=358), clear of window and pillar. */
  wall_right: {
    left: 518,
    top: 262,
    width: 67,
    height: 90,
    hotspot: { x: 523, y: 268, width: 58, height: 78 },
    zIndex: 11,
  },
};

/**
 * Per-good calibrated rects from docs/V2.2_ASSETS_REPORT.md §6.
 * Used when a good sits in its natural home surface (or shares a multi-zone slot like
 * cabinet_top / kitchen_counter / sofa_side) so zero items overlap the winter tree or each other.
 */
export const HOME_GOOD_CALIBRATED_LAYOUT: Readonly<Partial<Record<PlaceableGoodId, CanvasBox>>> = {
  home_moon_lamp: {
    left: 251,
    top: 455,
    width: 57,
    height: 57,
    hotspot: { x: 258, y: 459, width: 43, height: 50 },
    zIndex: 16,
  },
  home_mug_pair: {
    left: 984,
    top: 488,
    width: 46,
    height: 46,
    hotspot: { x: 991, y: 495, width: 38, height: 30 },
    zIndex: 23,
  },
  home_andes_globe: {
    left: 1068,
    top: 417,
    width: 49,
    height: 49,
    hotspot: { x: 1072, y: 420, width: 40, height: 45 },
    zIndex: 16,
  },
  home_golden_plush: {
    left: 248,
    top: 509,
    width: 68,
    height: 68,
    hotspot: { x: 254, y: 514, width: 56, height: 60 },
    zIndex: 572,
  },
  home_cookie_jar: {
    left: 864,
    top: 290,
    width: 55,
    height: 55,
    hotspot: { x: 871, y: 296, width: 42, height: 44 },
    zIndex: 14,
  },
  home_handheld: {
    left: 324,
    top: 483,
    width: 44,
    height: 44,
    hotspot: { x: 322, y: 484, width: 44, height: 42 },
    zIndex: 18,
  },
  card_s1_decor_vinyl: {
    left: 820,
    top: 290,
    width: 60,
    height: 60,
    hotspot: { x: 824, y: 298, width: 52, height: 42 },
    zIndex: 14,
  },
  card_s1_decor_fairy_lights: {
    left: 806,
    top: 214,
    width: 324,
    height: 108,
    hotspot: { x: 842, y: 246, width: 252, height: 36 },
    zIndex: 12,
  },
  card_s1_decor_corkboard: {
    left: 922,
    top: 355,
    width: 109,
    height: 82,
    hotspot: { x: 932, y: 361, width: 88, height: 70 },
    zIndex: 11,
  },
  card_s1_decor_andes_rug: {
    left: 518,
    top: 262,
    width: 67,
    height: 90,
    hotspot: { x: 523, y: 268, width: 58, height: 78 },
    zIndex: 11,
  },
};

export function getPlacedGoodLayout(slotId: RoomSlotId, goodId: PlaceableGoodId): CanvasBox {
  const calibrated = HOME_GOOD_CALIBRATED_LAYOUT[goodId];
  const slotBox = HOME_GOOD_SLOTS_LAYOUT[slotId];
  // Use the §6 calibrated rect when placed on its natural surface family, so decor & goods
  // never collide with winter_tree_1..5, clocks, cutting board, or sofaPawNote.
  if (calibrated) {
    const isNaturalZone =
      (goodId === 'home_moon_lamp' && slotId === 'entry_console') ||
      (goodId === 'home_mug_pair' && slotId === 'table_side') ||
      (goodId === 'home_andes_globe' && (slotId === 'cabinet_top' || slotId === 'kitchen_counter')) ||
      (goodId === 'home_golden_plush' && slotId === 'sofa_side') ||
      (goodId === 'home_cookie_jar' && slotId === 'kitchen_counter') ||
      (goodId === 'home_handheld' && slotId === 'sofa_side') ||
      (goodId === 'card_s1_decor_vinyl' && (slotId === 'cabinet_top' || slotId === 'kitchen_counter')) ||
      (goodId === 'card_s1_decor_fairy_lights' && slotId === 'window_upper') ||
      (goodId === 'card_s1_decor_corkboard' && slotId === 'wall_left') ||
      (goodId === 'card_s1_decor_andes_rug' && slotId === 'wall_right');
    if (isNaturalZone) return calibrated;
  }
  return slotBox;
}

/** Normalized pinnable cork region inside decor_board_room (re-exported for convenience). */
export const CORKBOARD_PIN_RECT_NORM = CORKBOARD_PINNABLE_INNER_RECT_NORM;

/** Walkable open-floor point right in front of the golden plush (window_1 anchor plane). */
export const PLUSH_ATTRACT_POINT = {
  x: 288,
  y: 604,
} as const;

/**
 * V2.2 calibrated 1344 x 756 Christmas festive scene layout (docs/V2.2_ASSETS_REPORT.md §6).
 * Pure decor images always stay pointer-events: none; interactive hotspots sit strictly clear
 * of dual clocks, hook rail (y>=334), front door (x<=650), fridge (x>=805), stairSign (x<=123,
 * y>=452), and display cabinet shelves (y>=436).
 */
export const FESTIVE_SCENE_LAYOUT = {
  garland: {
    left: 207,
    top: 180,
    width: 375,
    height: 125,
    zIndex: 8,
  },
  wreath: {
    left: 684,
    top: 252,
    width: 89,
    height: 89,
    hotspot: { x: 696, y: 262, width: 66, height: 68 },
    zIndex: 9,
  },
  sockCn: {
    left: 644,
    top: 258,
    width: 57,
    height: 75,
    hotspot: { x: 652, y: 266, width: 41, height: 64 },
    zIndex: 10,
  },
  sockCl: {
    left: 762,
    top: 268,
    width: 48,
    height: 64,
    hotspot: { x: 766, y: 266, width: 38, height: 64 },
    zIndex: 10,
  },
  tree: {
    left: 134,
    top: 247,
    width: 139,
    height: 185,
    anchor: WINTER_TREE_ANCHOR,
    cssAnchorX: 204,
    cssAnchorY: 424,
    hotspot: { x: 152, y: 262, width: 102, height: 162 },
    zIndex: 13,
  },
  /** Compact wrapped secret gift boxes flanking the tree skirt above cabinet shelf edge (y<=432). */
  giftsUnderTree: [
    { left: 148, top: 403, width: 29, height: 29 },
    { left: 229, top: 403, width: 29, height: 29 },
    { left: 171, top: 408, width: 24, height: 24 },
    { left: 211, top: 408, width: 24, height: 24 },
  ] as const,
} as const;

export { sceneData as SCENE_LAYOUT_V2, petAnchorData as PET_ANCHOR_DATA };
