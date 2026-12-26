/**
 * UNATTACHED FUTURE SUPABASE V2.2 ADAPTER DRAFT
 * ---------------------------------------------------------------------------
 * STATUS: STATIC REVIEW DRAFT ONLY — NOT REGISTERED, NO NETWORK CALLS.
 *
 * - Does NOT import `supabaseClient`, `@supabase/supabase-js`, `fetch`, or
 *   read any `.env` variables.
 * - Is NOT wired into `resolveGameRepository()` or `SupabaseGameRepository`.
 * - Documents the exact 1:1 TypeScript RPC signature contract matching:
 *     * `src/services/repositories/gameRepository.ts`
 *     * `src/types/v22.ts`
 *     * `supabase/drafts/v22/0003_v22_rpcs_and_snapshot.sql`
 *     * `docs/V2.2_BACKEND_CONTRACT.md`
 * - NOTE: `actor`, `roomId`, `nowMs`, and authoritative `score` are NEVER
 *   trusted as authoritative RPC params — the server derives `(room_id, seat)`
 *   from `auth.uid()` + active non-revoked `member_devices`, uses server `now()`,
 *   and flags submitted Catch Game scores `authorityStatus: 'unverified'`
 *   until a deterministic server-side replay verifier exists.
 */

import type {
  FestiveRecipeId,
  FestiveStampId,
  GiftWrapId,
  IngredientId,
  MemoryId,
  MugDrinkId,
  PetId,
  PlaceableGoodId,
  RoomSlotId,
  RoomSnapshot,
  SecretGiftDraft,
  SecretGiftType,
  SeriesCardId,
  StampId,
  StockingSampleKind,
  V22ErrorKey,
} from '@/types/game';
import type { TutorialPatch } from '@/game/v2/packsEngine';
import type { MoonLampUpdateInput } from '@/game/v22/goodsEngine';
import type { TreeLightActionMode } from '@/game/v22/christmasEngine';

/** Dependency-injected transport boundary (no real network implementation here). */
export interface DraftRpcTransport {
  call<TResponse>(fnName: string, params?: Record<string, unknown>): Promise<TResponse>;
}

export interface DraftRpcBaseResult {
  ok: boolean;
  errorKey?: V22ErrorKey | 'error.packNotFound' | 'error.packNotYours' | 'error.packAlreadyOpened' | 'error.cardUnavailable' | 'error.packAlreadyGifted';
  idempotentReplay?: boolean;
  snapshot?: RoomSnapshot;
}

export type GameAuthorityStatus = 'unverified' | 'verified' | 'rejected';

export interface DraftCatchStartResult {
  ok: boolean;
  errorKey?: V22ErrorKey;
  runId?: string;
  seed?: number;
  rulesVersion?: string;
  authorityStatus?: GameAuthorityStatus;
}

export interface DraftCatchSubmitInput {
  runId: string;
  score: number;
  maxCombo: number;
  caughtCount: number;
  missedCount: number;
  /** Compact relative-time input stream for future deterministic server replay verification. */
  replayInputs: Array<{ tMs: number; xNorm: number }>;
}

export interface DraftCatchSubmitResult extends DraftRpcBaseResult {
  runId?: string;
  score?: number;
  authorityStatus?: GameAuthorityStatus;
  starAwarded?: boolean;
}

export interface DraftStockingSendInput {
  payloadKind: 'sample' | 'ingredient' | 'festive_dish';
  sampleKind?: StockingSampleKind;
  ingredientId?: IngredientId;
  festiveDishId?: string;
  message?: string;
}

/**
 * Unattached draft adapter mapping every future V2.1 prereq & V2.2 RPC call.
 * Calling any method simply delegates to the injected `DraftRpcTransport`
 * (e.g., an in-memory contract mock in future tests).
 */
export class V22SupabaseAdapterDraft {
  readonly attached = false as const;

  constructor(private readonly transport: DraftRpcTransport) {}

  // === Snapshot ===
  getRoomSnapshotV22(): Promise<RoomSnapshot> {
    return this.transport.call<RoomSnapshot>('rpc_get_room_snapshot_v22');
  }

  // === V2.1 Prerequisite RPCs ===
  setShareFootprints(enabled: boolean, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_set_share_footprints', {
      p_enabled: enabled,
      p_action_id: actionId,
    });
  }

  setMapPlaques(enabled: boolean | null, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_set_map_plaques', {
      p_enabled: enabled,
      p_action_id: actionId,
    });
  }

  updateTutorial(
    patch: TutorialPatch,
    completedStep: number | null,
    actionId: string
  ): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_update_tutorial', {
      p_patch: patch,
      p_completed_step: completedStep,
      p_action_id: actionId,
    });
  }

  grantTutorialKit(actionId: string): Promise<DraftRpcBaseResult & { granted?: boolean }> {
    return this.transport.call('rpc_grant_tutorial_kit', { p_action_id: actionId });
  }

  setDeferredNaming(petId: PetId, deferred: boolean, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_set_deferred_naming', {
      p_pet_id: petId,
      p_deferred: deferred,
      p_action_id: actionId,
    });
  }

  placeOrder(recipeId: string, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_place_order', {
      p_recipe_id: recipeId,
      p_action_id: actionId,
    });
  }

  withdrawOrder(actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_withdraw_order', { p_action_id: actionId });
  }

  exchangeLeftovers(ingredients: IngredientId[], actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_exchange_leftovers', {
      p_ingredients: ingredients,
      p_action_id: actionId,
    });
  }

  setTimelineStamp(cardKey: string, stampId: StampId, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_set_timeline_stamp', {
      p_card_key: cardKey,
      p_stamp_id: stampId,
      p_action_id: actionId,
    });
  }

  openPack(packId: string, actionId: string): Promise<DraftRpcBaseResult & { cardId?: SeriesCardId; hiddenNote?: string | null; alreadyOpened?: boolean }> {
    return this.transport.call('rpc_open_pack', {
      p_pack_id: packId,
      p_action_id: actionId,
    });
  }

  giftPack(packId: string, note: string, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_gift_pack', {
      p_pack_id: packId,
      p_note: note,
      p_action_id: actionId,
    });
  }

  setCardReview(cardId: SeriesCardId, text: string, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_set_card_review', {
      p_card_id: cardId,
      p_text: text,
      p_action_id: actionId,
    });
  }

  // === V2.2 Home Goods RPCs ===
  placeGood(
    slotId: RoomSlotId,
    goodId: PlaceableGoodId,
    expectedSlotVersion: number,
    actionId: string
  ): Promise<DraftRpcBaseResult & { slotVersion?: number; conflictSlot?: { slotId: RoomSlotId; goodId: PlaceableGoodId | null; slotVersion: number } }> {
    return this.transport.call('rpc_place_good', {
      p_slot_id: slotId,
      p_good_id: goodId,
      p_expected_slot_version: expectedSlotVersion,
      p_action_id: actionId,
    });
  }

  storeGood(slotId: RoomSlotId, expectedSlotVersion: number, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_store_good', {
      p_slot_id: slotId,
      p_expected_slot_version: expectedSlotVersion,
      p_action_id: actionId,
    });
  }

  setMoonLampState(input: MoonLampUpdateInput, actionId: string): Promise<DraftRpcBaseResult & { memoryUnlocked?: boolean }> {
    return this.transport.call('rpc_set_moon_lamp_state', {
      p_is_on: input.isOn,
      p_note: input.note ?? null,
      p_reply: input.reply ?? null,
      p_reply_stamp_id: input.replyStampId ?? null,
      p_action_id: actionId,
    });
  }

  sendMugDrink(
    drinkId: MugDrinkId,
    opts: { note?: string; festiveDishId?: string | null },
    actionId: string
  ): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_send_mug_drink', {
      p_drink_id: drinkId,
      p_note: opts.note ?? '',
      p_festive_dish_id: opts.festiveDishId ?? null,
      p_action_id: actionId,
    });
  }

  claimMugDrink(replyStampId: StampId | null, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_claim_mug_drink', {
      p_reply_stamp_id: replyStampId,
      p_action_id: actionId,
    });
  }

  shakeSnowGlobe(sendSnow: boolean, actionId: string): Promise<DraftRpcBaseResult & { effectId?: string | null }> {
    return this.transport.call('rpc_shake_snow_globe', {
      p_send_snow: sendSnow,
      p_action_id: actionId,
    });
  }

  hugGoldenPlush(preferredPetId: PetId | null, actionId: string): Promise<DraftRpcBaseResult & { attractedPetId?: PetId | null }> {
    return this.transport.call('rpc_hug_golden_plush', {
      p_preferred_pet_id: preferredPetId,
      p_action_id: actionId,
    });
  }

  bakeCookies(
    ingredients: IngredientId[],
    confirmOrderImpact: boolean,
    actionId: string
  ): Promise<DraftRpcBaseResult & { count?: number }> {
    return this.transport.call('rpc_bake_cookies', {
      p_ingredients: ingredients,
      p_confirm_order_impact: confirmOrderImpact,
      p_action_id: actionId,
    });
  }

  takeCookie(actionId: string): Promise<DraftRpcBaseResult & { count?: number }> {
    return this.transport.call('rpc_take_cookie', { p_action_id: actionId });
  }

  toggleFairyLights(isOn: boolean, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_toggle_fairy_lights', {
      p_is_on: isOn,
      p_action_id: actionId,
    });
  }

  updateVinylControls(
    patch: Partial<{ vinylPlaying: boolean; ambientWind: number; ambientRain: number; audioMuted: boolean }>,
    actionId: string
  ): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_update_vinyl_controls', {
      p_patch: patch,
      p_action_id: actionId,
    });
  }

  toggleCorkboardPin(cardId: SeriesCardId, pinned: boolean, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_toggle_corkboard_pin', {
      p_card_id: cardId,
      p_pinned: pinned,
      p_action_id: actionId,
    });
  }

  // === V2.2 Christmas Season (`christmas_01`) RPCs ===
  startChristmasSeason(actionId: string): Promise<DraftRpcBaseResult & { startedAt?: number; endsAt?: number; starsAwarded?: number }> {
    return this.transport.call('rpc_start_christmas_season', { p_action_id: actionId });
  }

  joinChristmasSeason(actionId: string): Promise<DraftRpcBaseResult & { starsAwarded?: number }> {
    return this.transport.call('rpc_join_christmas_season', { p_action_id: actionId });
  }

  setChristmasVisualEnabled(enabled: boolean, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_set_christmas_visual_enabled', {
      p_enabled: enabled,
      p_action_id: actionId,
    });
  }

  hangTreeStars(count: number | 'all', actionId: string): Promise<DraftRpcBaseResult & { hungNow?: number; hungStars?: number; stage?: number }> {
    return this.transport.call('rpc_hang_tree_stars', {
      p_count: count === 'all' ? -1 : count,
      p_action_id: actionId,
    });
  }

  lightChristmasTree(mode: TreeLightActionMode, actionId: string): Promise<DraftRpcBaseResult & { lit?: boolean; litTogether?: boolean; stage?: number }> {
    return this.transport.call('rpc_light_christmas_tree', {
      p_mode: mode,
      p_action_id: actionId,
    });
  }

  replayTreeLight(actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_replay_tree_light', { p_action_id: actionId });
  }

  saveSecretGiftDraft(draft: Omit<SecretGiftDraft, 'updatedAt'> | null, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_save_secret_gift_draft', {
      p_draft: draft,
      p_action_id: actionId,
    });
  }

  sendSecretGift(
    payload: { giftType: SecretGiftType; wrapId: GiftWrapId; note: string; confirmed: boolean },
    actionId: string
  ): Promise<DraftRpcBaseResult & { giftId?: string; isUnopened?: boolean }> {
    return this.transport.call('rpc_send_secret_gift', {
      p_gift_type: payload.giftType,
      p_wrap_id: payload.wrapId,
      p_note: payload.note,
      p_confirmed: payload.confirmed,
      p_action_id: actionId,
    });
  }

  openSecretGift(giftId: string, actionId: string): Promise<DraftRpcBaseResult & { giftId?: string; giftType?: SecretGiftType; note?: string }> {
    return this.transport.call('rpc_open_secret_gift', {
      p_gift_id: giftId,
      p_action_id: actionId,
    });
  }

  replyAndPlaceSecretGift(
    giftId: string,
    opts: { replyStampId?: FestiveStampId | null; replyNote?: string; place?: boolean },
    actionId: string
  ): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_reply_and_place_secret_gift', {
      p_gift_id: giftId,
      p_reply_stamp_id: opts.replyStampId ?? null,
      p_reply_note: opts.replyNote ?? null,
      p_place: Boolean(opts.place),
      p_action_id: actionId,
    });
  }

  sendStockingItem(payload: DraftStockingSendInput, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_send_stocking_item', {
      p_payload_kind: payload.payloadKind,
      p_sample_kind: payload.sampleKind ?? null,
      p_ingredient_id: payload.ingredientId ?? null,
      p_festive_dish_id: payload.festiveDishId ?? null,
      p_message: payload.message ?? '',
      p_action_id: actionId,
    });
  }

  claimStockingItem(itemId: string, actionId: string): Promise<DraftRpcBaseResult & { itemId?: string; payloadKind?: string; message?: string }> {
    return this.transport.call('rpc_claim_stocking_item', {
      p_item_id: itemId,
      p_action_id: actionId,
    });
  }

  claimPetStockingEgg(actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_claim_pet_stocking_egg', { p_action_id: actionId });
  }

  claimFestiveStarterPack(actionId: string): Promise<DraftRpcBaseResult & { stock?: number }> {
    return this.transport.call('rpc_claim_festive_starter_pack', { p_action_id: actionId });
  }

  claimFestiveDailyPack(actionId: string): Promise<DraftRpcBaseResult & { stock?: number }> {
    return this.transport.call('rpc_claim_festive_daily_pack', { p_action_id: actionId });
  }

  exchangeSurplusForFestiveMaterial(
    ingredients: IngredientId[],
    confirmOrderImpact: boolean,
    actionId: string
  ): Promise<DraftRpcBaseResult & { stock?: number }> {
    return this.transport.call('rpc_exchange_surplus_for_festive_material', {
      p_ingredients: ingredients,
      p_confirm_order_impact: confirmOrderImpact,
      p_action_id: actionId,
    });
  }

  cookFestiveDish(recipeId: Exclude<FestiveRecipeId, 'x06'>, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_cook_festive_dish', {
      p_recipe_id: recipeId,
      p_action_id: actionId,
    });
  }

  consumeFestiveDish(
    dishId: string,
    mode: 'eat' | 'leave_for_partner',
    note: string,
    actionId: string
  ): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_consume_festive_dish', {
      p_dish_id: dishId,
      p_mode: mode,
      p_note: note,
      p_action_id: actionId,
    });
  }

  prepareFestiveDinnerPart(part: 'main' | 'dessert_drink', actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_prepare_festive_dinner_part', {
      p_part: part,
      p_action_id: actionId,
    });
  }

  enjoyFestiveDinner(actionId: string): Promise<DraftRpcBaseResult & { completedBoth?: boolean }> {
    return this.transport.call('rpc_enjoy_festive_dinner', { p_action_id: actionId });
  }

  stampMemory(memoryId: MemoryId, stampId: FestiveStampId, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_stamp_memory', {
      p_memory_id: memoryId,
      p_stamp_id: stampId,
      p_action_id: actionId,
    });
  }

  sendWeatherEffect(
    kind: 'snow' | 'jacaranda_petals',
    source: 'globe' | 'drink' | 'festival_hub',
    actionId: string
  ): Promise<DraftRpcBaseResult & { effectId?: string }> {
    return this.transport.call('rpc_send_weather_effect', {
      p_kind: kind,
      p_source: source,
      p_action_id: actionId,
    });
  }

  consumeWeatherEffect(effectId: string, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_consume_weather_effect', {
      p_effect_id: effectId,
      p_action_id: actionId,
    });
  }

  replayWeatherEffect(effectId: string, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_replay_weather_effect', {
      p_effect_id: effectId,
      p_action_id: actionId,
    });
  }

  // === V2.2 Scheme B Catch Game RPCs (Server-Issued Seed & Unverified Guard) ===
  startCatchRun(challengeId: string | null, actionId: string): Promise<DraftCatchStartResult> {
    return this.transport.call('rpc_start_catch_run', {
      p_challenge_id: challengeId,
      p_action_id: actionId,
    });
  }

  submitCatchRun(input: DraftCatchSubmitInput, actionId: string): Promise<DraftCatchSubmitResult> {
    return this.transport.call('rpc_submit_catch_run', {
      p_run_id: input.runId,
      p_score: input.score,
      p_max_combo: input.maxCombo,
      p_caught_count: input.caughtCount,
      p_missed_count: input.missedCount,
      p_replay_inputs: input.replayInputs,
      p_action_id: actionId,
    });
  }

  createCatchChallenge(runId: string, actionId: string): Promise<DraftRpcBaseResult & { challengeId?: string }> {
    return this.transport.call('rpc_create_catch_challenge', {
      p_run_id: runId,
      p_action_id: actionId,
    });
  }

  stampCatchChallenge(challengeId: string, stampId: FestiveStampId, actionId: string): Promise<DraftRpcBaseResult> {
    return this.transport.call('rpc_stamp_catch_challenge', {
      p_challenge_id: challengeId,
      p_stamp_id: stampId,
      p_action_id: actionId,
    });
  }
}

/** Strict refusal guard confirming V2.2 cloud sync is NOT active in the live app. */
export function assertV22CloudDisabled(): never {
  throw new Error('error.cloudV22Unsupported: V2.2 Supabase backend is static draft only and not enabled');
}
