import rawManifest from '@/data/v22/assetsManifest.json';

export type V22Category =
  | 'goods'
  | 'decor'
  | 'fest'
  | 'wrap'
  | 'gifts'
  | 'food'
  | 'catch'
  | 'album'
  | 'stickers';

export type V22VariantGroup =
  | 'moon_lamp'
  | 'mug_pair'
  | 'andes_globe'
  | 'cookie_jar'
  | 'handheld'
  | 'winter_tree'
  | 'sock_cn'
  | 'sock_cl'
  | 'wrap_box';

export type LegacyAccessoryId =
  | 'acc_straw_hat'
  | 'acc_sunglasses'
  | 'acc_matcha_scarf'
  | 'acc_red_bow'
  | 'acc_chef_hat'
  | 'acc_star_beret';

export type MappedHomeGoodId =
  | 'home_moon_lamp'
  | 'home_mug_pair'
  | 'home_andes_globe'
  | 'home_golden_plush'
  | 'home_cookie_jar'
  | 'home_handheld';

export type V22CatchDropId =
  | 'catch_box'
  | 'catch_star'
  | 'catch_cookie'
  | 'catch_candy'
  | 'catch_bauble';

export type V22WinterTreeStage = 1 | 2 | 3 | 4 | 5;

export type V22AssetId =
  | 'home_moon_lamp'
  | 'home_mug_pair'
  | 'home_andes_globe'
  | 'home_golden_plush'
  | 'home_cookie_jar'
  | 'home_handheld'
  | 'home_moon_lamp_on'
  | 'home_mug_pair_hot'
  | 'home_mug_pair_cold'
  | 'home_andes_globe_snow'
  | 'home_cookie_jar_empty'
  | 'home_handheld_on'
  | 'decor_vinyl_room'
  | 'decor_lights_room'
  | 'decor_board_room'
  | 'decor_tapestry_room'
  | 'winter_garland'
  | 'winter_wreath'
  | 'winter_tree_1'
  | 'winter_tree_2'
  | 'winter_tree_3'
  | 'winter_tree_4'
  | 'winter_tree_5'
  | 'sock_cn_empty'
  | 'sock_cn_full'
  | 'sock_cl_empty'
  | 'sock_cl_full'
  | 'wrap_ruby'
  | 'wrap_ice'
  | 'wrap_mint'
  | 'wrap_cookie'
  | 'gift_bear'
  | 'gift_globe'
  | 'gift_mug'
  | 'gift_musicbox'
  | 'gift_house'
  | 'gift_starlight'
  | 'x01_ginger'
  | 'x02_cocoa'
  | 'x03_cake'
  | 'x04_pan'
  | 'x05_berry'
  | 'x06_dinner'
  | 'catch_backdrop'
  | 'catch_sock'
  | 'catch_box'
  | 'catch_star'
  | 'catch_cookie'
  | 'catch_candy'
  | 'catch_bauble'
  | 'catch_cartridge'
  | 'memory_g01'
  | 'memory_c02'
  | 'memory_g05'
  | 'memory_g04'
  | 'memory_c05'
  | 'memory_family'
  | 'memory_light'
  | 'memory_feast'
  | 'fest_stamp_pine'
  | 'fest_stamp_cheers'
  | 'fest_stamp_spark'
  | 'fest_stamp_sock';

export interface V22PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface V22NormRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface V22AssetEntry {
  n: number;
  batch: 'A' | 'B';
  id: V22AssetId;
  name: string;
  category: V22Category;
  /** Runtime relative path under public/, e.g. "assets/v22/goods/home_moon_lamp.webp". */
  file: string;
  /** Alias of `file`, matching the V2.1 manifest convention. */
  path: string;
  rawFile: string;
  width: number;
  height: number;
  rawWidth: number;
  rawHeight: number;
  bytes: number;
  alpha: boolean;
  bbox: V22PixelRect;
  bboxNorm: V22NormRect;
  /** Normalized [ax, ay] anchor on the full canvas (top-left origin). */
  anchor: [number, number];
  variantGroup: V22VariantGroup | null;
  qaStatus: 'PASS' | 'FAIL';
  qaNotes: string[];
  catchMouthRect?: V22PixelRect;
  catchMouthRectNorm?: V22NormRect;
  hitbox?: V22PixelRect;
  hitboxNorm?: V22NormRect;
  pinnableInnerRect?: V22PixelRect;
  pinnableInnerRectNorm?: V22NormRect;
}

export interface V22VariantAlignmentEntry {
  id: V22AssetId;
  dx_px: number;
  dy_px: number;
}

export interface V22AssetsManifest {
  version: string;
  generatedAt: string;
  total: number;
  transparentCount: number;
  opaqueCount: number;
  totalWebpBytes: number;
  totalWebpMiB: number;
  categories: Record<V22Category, number>;
  legacyToGoods: Record<LegacyAccessoryId, MappedHomeGoodId>;
  processingParams: {
    alphaDustThreshold: number;
    resizeFilter: string;
    webpQualityRgba: number;
    webpQualityCatchStickers: number;
    webpQualityRgb: number;
    webpMethod: number;
    coordinateSystem: string;
  };
  variantAlignment: Record<V22VariantGroup, V22VariantAlignmentEntry[]>;
  assets: V22AssetEntry[];
}

export const V22_ASSET_MANIFEST = rawManifest as unknown as V22AssetsManifest;

const byId = new Map<V22AssetId, V22AssetEntry>();
const byCategory = new Map<V22Category, V22AssetEntry[]>();
const byVariantGroup = new Map<V22VariantGroup, V22AssetEntry[]>();

for (const entry of V22_ASSET_MANIFEST.assets) {
  byId.set(entry.id, entry);
  const catList = byCategory.get(entry.category) ?? [];
  catList.push(entry);
  byCategory.set(entry.category, catList);
  if (entry.variantGroup) {
    const groupList = byVariantGroup.get(entry.variantGroup) ?? [];
    groupList.push(entry);
    byVariantGroup.set(entry.variantGroup, groupList);
  }
}

export const V22_ASSET_IDS: readonly V22AssetId[] = V22_ASSET_MANIFEST.assets.map((entry) => entry.id);

export const LEGACY_TO_GOODS: Readonly<Record<LegacyAccessoryId, MappedHomeGoodId>> =
  Object.freeze({ ...V22_ASSET_MANIFEST.legacyToGoods });

export const V22_VARIANT_GROUPS: Readonly<Record<V22VariantGroup, readonly V22AssetId[]>> =
  Object.freeze({
    moon_lamp: ['home_moon_lamp', 'home_moon_lamp_on'],
    mug_pair: ['home_mug_pair', 'home_mug_pair_hot', 'home_mug_pair_cold'],
    andes_globe: ['home_andes_globe', 'home_andes_globe_snow'],
    cookie_jar: ['home_cookie_jar', 'home_cookie_jar_empty'],
    handheld: ['home_handheld', 'home_handheld_on'],
    winter_tree: [
      'winter_tree_1',
      'winter_tree_2',
      'winter_tree_3',
      'winter_tree_4',
      'winter_tree_5',
    ],
    sock_cn: ['sock_cn_empty', 'sock_cn_full'],
    sock_cl: ['sock_cl_empty', 'sock_cl_full'],
    wrap_box: ['wrap_ruby', 'wrap_ice', 'wrap_mint', 'wrap_cookie'],
  });

export const WINTER_TREE_IDS: readonly [
  'winter_tree_1',
  'winter_tree_2',
  'winter_tree_3',
  'winter_tree_4',
  'winter_tree_5',
] = ['winter_tree_1', 'winter_tree_2', 'winter_tree_3', 'winter_tree_4', 'winter_tree_5'];

/** Shared normalized foot/skirt anchor for winter_tree_1..5 (0.0px drift across stages). */
export const WINTER_TREE_ANCHOR: readonly [number, number] = [0.5, 0.957];

/**
 * Resolves a public/assets/v22 relative path respecting Vite base URL
 * (works on '/', './', and GitHub Pages '/shared-home/').
 */
export function resolveV22PublicUrl(relPath: string): string {
  const base = import.meta.env.BASE_URL || './';
  let cleanRel = relPath.replace(/^\/+/, '');
  if (cleanRel.startsWith('delivery/')) {
    cleanRel = cleanRel.slice('delivery/'.length);
  }
  return base.endsWith('/') ? `${base}${cleanRel}` : `${base}/${cleanRel}`;
}

export function isV22AssetId(id: string): id is V22AssetId {
  return byId.has(id as V22AssetId);
}

export function getV22AssetMeta(id: V22AssetId): V22AssetEntry {
  const entry = byId.get(id);
  if (!entry) {
    throw new Error(`Unknown V2.2 asset id: ${id}`);
  }
  return entry;
}

export function getV22AssetUrl(id: V22AssetId): string {
  return resolveV22PublicUrl(getV22AssetMeta(id).path);
}

export function getV22AssetsByCategory(category: V22Category): V22AssetEntry[] {
  return [...(byCategory.get(category) ?? [])];
}

export function getV22VariantGroup(group: V22VariantGroup): V22AssetEntry[] {
  return [...(byVariantGroup.get(group) ?? [])];
}

export function getV22AssetPaths(): string[] {
  return V22_ASSET_MANIFEST.assets.map((entry) => entry.path);
}

export function getWinterTreeAssetId(stage: V22WinterTreeStage): V22AssetId {
  return WINTER_TREE_IDS[stage - 1];
}

export function mapLegacyAccessoryToGood(legacyId: string): MappedHomeGoodId | null {
  return (LEGACY_TO_GOODS as Record<string, MappedHomeGoodId>)[legacyId] ?? null;
}

function requireRect(entry: V22AssetEntry, rect: V22NormRect | undefined, label: string): V22NormRect {
  if (!rect) {
    throw new Error(`Missing ${label} on V2.2 asset: ${entry.id}`);
  }
  return rect;
}

/** Normalized catch mouth opening rectangle inside catch_sock.webp (512x256 full canvas). */
export const CATCH_SOCK_MOUTH_RECT_NORM: Readonly<V22NormRect> = Object.freeze({
  ...requireRect(
    getV22AssetMeta('catch_sock'),
    getV22AssetMeta('catch_sock').catchMouthRectNorm,
    'catchMouthRectNorm'
  ),
});

/** Normalized collision hitboxes for the 5 falling items (256x256 full canvas each). */
export const CATCH_DROP_HITBOXES_NORM: Readonly<Record<V22CatchDropId, Readonly<V22NormRect>>> =
  Object.freeze({
    catch_box: Object.freeze({
      ...requireRect(getV22AssetMeta('catch_box'), getV22AssetMeta('catch_box').hitboxNorm, 'hitboxNorm'),
    }),
    catch_star: Object.freeze({
      ...requireRect(getV22AssetMeta('catch_star'), getV22AssetMeta('catch_star').hitboxNorm, 'hitboxNorm'),
    }),
    catch_cookie: Object.freeze({
      ...requireRect(getV22AssetMeta('catch_cookie'), getV22AssetMeta('catch_cookie').hitboxNorm, 'hitboxNorm'),
    }),
    catch_candy: Object.freeze({
      ...requireRect(getV22AssetMeta('catch_candy'), getV22AssetMeta('catch_candy').hitboxNorm, 'hitboxNorm'),
    }),
    catch_bauble: Object.freeze({
      ...requireRect(getV22AssetMeta('catch_bauble'), getV22AssetMeta('catch_bauble').hitboxNorm, 'hitboxNorm'),
    }),
  });

/** Normalized inner cork area safe for pinned postcards inside decor_board_room.webp (512x384). */
export const CORKBOARD_PINNABLE_INNER_RECT_NORM: Readonly<V22NormRect> = Object.freeze({
  ...requireRect(
    getV22AssetMeta('decor_board_room'),
    getV22AssetMeta('decor_board_room').pinnableInnerRectNorm,
    'pinnableInnerRectNorm'
  ),
});

export function getCatchMouthRectNorm(): V22NormRect {
  return { ...CATCH_SOCK_MOUTH_RECT_NORM };
}

export function getCatchHitboxNorm(id: V22CatchDropId): V22NormRect {
  return { ...CATCH_DROP_HITBOXES_NORM[id] };
}

export function getCorkboardPinnableInnerRectNorm(): V22NormRect {
  return { ...CORKBOARD_PINNABLE_INNER_RECT_NORM };
}
