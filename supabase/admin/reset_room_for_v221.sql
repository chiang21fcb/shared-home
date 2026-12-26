-- ============================================================================
-- Manual Admin Script 4/5: Single-Room V2.2.1 Reset Helper & Execution
-- ============================================================================
-- SAFETY:
--   * Strictly outside `supabase/migrations/` — NEVER auto-executed!
--   * Requires explicit `p_room_id` AND `p_confirm = 'RESET_SINGLE_ROOM_V221'`.
--   * NEVER touches any other room. NEVER drops tables or truncates globally.
--   * PRESERVES: `rooms.id`, `room_members` (seats/locale/timezone),
--     `room_invites` (hashed tokens), and `member_devices` (bound phones).
--   * Increments `rooms.room_generation` and re-seeds clean V2.2.1 starter state:
--       - G01 unlocked_by = NULL, bond = 15, pending_starter_naming = true
--       - pet_pacing_state.last_adoption_at = NULL (starts ONLY on first seat confirm)
--       - 16 canonical ingredients with starter stock
--       - 2 fresh welcome packs (CN=home_moon_lamp, CL=home_mug_pair) + private rows
--       - 8 empty room_slots, moon_lamp_state, cookie_jar_state, decor_controls_state
--       - Unstarted christmas_01 season + tree_state + festive_pantry
--       - 3 initial wish_slots + morning supply baskets
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_reset_room_for_v221(
  p_room_id uuid,
  p_confirm text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_room public.rooms%ROWTYPE;
  v_ing text;
  v_pet text;
  v_slot text;
  v_pack_cn uuid;
  v_pack_cl uuid;
  v_new_gen integer;
BEGIN
  IF p_room_id IS NULL THEN
    RAISE EXCEPTION 'EXPLICIT_ROOM_ID_REQUIRED';
  END IF;
  IF p_confirm IS DISTINCT FROM 'RESET_SINGLE_ROOM_V221' THEN
    RAISE EXCEPTION 'CONFIRMATION_TOKEN_MISMATCH';
  END IF;

  SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ROOM_NOT_FOUND: %', p_room_id;
  END IF;

  -- Delete ONLY gameplay rows scoped strictly to `p_room_id`
  -- (Preserves rooms, room_spaces, room_members, room_invites, member_devices!)
  DELETE FROM public.action_receipts WHERE room_id = p_room_id;
  DELETE FROM public.delivery_items WHERE room_id = p_room_id;
  DELETE FROM public.game_challenges WHERE room_id = p_room_id;
  DELETE FROM public.game_runs WHERE room_id = p_room_id;
  DELETE FROM public.santa_notes WHERE room_id = p_room_id;
  DELETE FROM public.album_unlocks WHERE room_id = p_room_id;
  DELETE FROM public.festive_dinner WHERE room_id = p_room_id;
  DELETE FROM public.mug_drink_slots WHERE room_id = p_room_id;
  DELETE FROM public.festive_meals WHERE room_id = p_room_id;
  DELETE FROM public.festive_recipe_unlocks WHERE room_id = p_room_id;
  DELETE FROM public.festive_daily_pack_claims WHERE room_id = p_room_id;
  DELETE FROM public.festive_pantry WHERE room_id = p_room_id;
  DELETE FROM public.stocking_pet_egg_claims WHERE room_id = p_room_id;
  DELETE FROM public.stocking_send_daily WHERE room_id = p_room_id;
  DELETE FROM public.stocking_item_private WHERE room_id = p_room_id;
  DELETE FROM public.stocking_items WHERE room_id = p_room_id;
  DELETE FROM public.secret_gift_private WHERE room_id = p_room_id;
  DELETE FROM public.secret_gifts WHERE room_id = p_room_id;
  DELETE FROM public.secret_gift_drafts WHERE room_id = p_room_id;
  DELETE FROM public.star_ledger WHERE room_id = p_room_id;
  DELETE FROM public.tree_state WHERE room_id = p_room_id;
  DELETE FROM public.event_seasons WHERE room_id = p_room_id;
  DELETE FROM public.snow_petal_effects WHERE room_id = p_room_id;
  DELETE FROM public.corkboard_pins WHERE room_id = p_room_id;
  DELETE FROM public.room_slots WHERE room_id = p_room_id;
  DELETE FROM public.good_instances WHERE room_id = p_room_id;
  DELETE FROM public.moon_lamp_state WHERE room_id = p_room_id;
  DELETE FROM public.cookie_jar_state WHERE room_id = p_room_id;
  DELETE FROM public.decor_controls_state WHERE room_id = p_room_id;
  DELETE FROM public.pet_milestones WHERE room_id = p_room_id;
  DELETE FROM public.pet_shared_daily_bond WHERE room_id = p_room_id;
  DELETE FROM public.pet_visitors WHERE room_id = p_room_id;
  DELETE FROM public.pet_candidates WHERE room_id = p_room_id;
  DELETE FROM public.pet_mutual_help_records WHERE room_id = p_room_id;
  DELETE FROM public.pet_pacing_counters WHERE room_id = p_room_id;
  DELETE FROM public.pet_pacing_state WHERE room_id = p_room_id;
  DELETE FROM public.timeline_stamps WHERE room_id = p_room_id;
  UPDATE public.garden_state SET last_care_footprint_id = NULL WHERE room_id = p_room_id;
  DELETE FROM public.footprints WHERE room_id = p_room_id;
  DELETE FROM public.series_card_reviews WHERE room_id = p_room_id;
  DELETE FROM public.series_cards WHERE room_id = p_room_id;
  DELETE FROM public.stamp_card_slots WHERE room_id = p_room_id;
  DELETE FROM public.stamp_loop_receipts WHERE room_id = p_room_id;
  DELETE FROM public.weekly_exchange_ledger WHERE room_id = p_room_id;
  DELETE FROM public.stamp_cards WHERE room_id = p_room_id;
  DELETE FROM public.card_pack_private WHERE room_id = p_room_id;
  DELETE FROM public.card_packs WHERE room_id = p_room_id;
  DELETE FROM public.series_state WHERE room_id = p_room_id;
  DELETE FROM public.wish_slots WHERE room_id = p_room_id;
  DELETE FROM public.cooking_jobs WHERE room_id = p_room_id;
  DELETE FROM public.meal_orders WHERE room_id = p_room_id;
  DELETE FROM public.notes WHERE room_id = p_room_id;
  DELETE FROM public.meals WHERE room_id = p_room_id;
  DELETE FROM public.recipe_unlocks WHERE room_id = p_room_id;
  DELETE FROM public.supply_baskets WHERE room_id = p_room_id;
  DELETE FROM public.pet_care_logs WHERE room_id = p_room_id;
  DELETE FROM public.room_pets WHERE room_id = p_room_id;
  DELETE FROM public.collectibles WHERE room_id = p_room_id;
  DELETE FROM public.home_care_episodes WHERE room_id = p_room_id;
  DELETE FROM public.room_events WHERE room_id = p_room_id;
  DELETE FROM public.inventory WHERE room_id = p_room_id;

  -- Reset member gameplay preferences while keeping identities/seats intact
  UPDATE public.room_members
  SET last_read_event_id = NULL,
      entered_count = 0,
      share_footprints = true,
      map_plaques = NULL,
      tutorial_step = 0,
      tutorial_completed_steps = ARRAY[]::integer[],
      tutorial_skipped = false,
      tutorial_completed = false,
      tutorial_reward_claimed = false,
      tutorial_kit_requested = false,
      tutorial_started_at = now(),
      tutorial_updated_at = now(),
      deferred_naming_pet_ids = ARRAY[]::text[]
  WHERE room_id = p_room_id;

  -- Increment room_generation & reset room metadata to clean V2.2.1 starter
  UPDATE public.rooms
  SET schema_version = 4,
      room_generation = room_generation + 1,
      state_version = state_version + 1,
      last_care_at = now(),
      attracting_dish = NULL,
      pending_starter_naming = true,
      tutorial_kit_granted_by = NULL,
      stats = jsonb_build_object(
        'totalRelaysCompleted', 0,
        'totalRescuesCompleted', 0,
        'totalBothOnlineCount', 0,
        'lastBothOnlineAt', null,
        'seasonsSeen', jsonb_build_array(public._sh_local_season('cn', now())),
        'basketRotationCursor', jsonb_build_object('cn', 0, 'cl', 0),
        'petGiftPityCounter', 0,
        'lastDailyStampDate', jsonb_build_object('cn', null, 'cl', null),
        'weeklyLoopStamps', '{}'::jsonb,
        'weeklyExchangeCounts', '{}'::jsonb,
        'totalPacksOpened', 0,
        'totalOrdersFulfilled', 0,
        'totalWishesCompleted', 0
      ),
      updated_at = now()
  WHERE id = p_room_id
  RETURNING room_generation INTO v_new_gen;

  UPDATE public.garden_state
  SET herb_status = 'harvestable',
      herb_next_harvest_at = now(),
      dust_bunnies = '[]'::jsonb,
      paw_note_active = false,
      rescue_note = jsonb_build_object('active', false, 'rescuedBy', null, 'rescuedAt', null, 'episodeId', null, 'replyStampId', null),
      current_episode_id = NULL,
      episode_rescued = false,
      last_care_footprint_id = NULL,
      updated_at = now()
  WHERE room_id = p_room_id;

  -- Re-seed canonical 16 ingredients
  FOREACH v_ing IN ARRAY ARRAY[
    'ing_cn_veggie','ing_cn_tofu','ing_cn_shrimp','ing_cn_pork','ing_cn_redbean','ing_cn_matcha',
    'ing_cl_avocado','ing_cl_salmon','ing_cl_tomato','ing_cl_corn','ing_cl_cheese','ing_cl_berry',
    'ing_sp_herb','ing_sp_driedfish','ing_sp_mushroom','ing_sp_honey'
  ] LOOP
    INSERT INTO public.inventory (room_id, ingredient_id, quantity)
    VALUES (p_room_id, v_ing, CASE WHEN v_ing IN ('ing_cn_shrimp','ing_cn_veggie','ing_cl_avocado','ing_cl_tomato') THEN 1 ELSE 0 END);
  END LOOP;

  -- Re-seed 12 pets (G01 starter bond=15, unlocked_by=NULL until first seat confirms!)
  FOREACH v_pet IN ARRAY ARRAY['c01','c02','c03','c04','c05','c06','g01','g02','g03','g04','g05','g06'] LOOP
    INSERT INTO public.room_pets (room_id, pet_id, unlocked_at, unlocked_by, bond, stage)
    VALUES (
      p_room_id, v_pet,
      CASE WHEN v_pet = 'g01' THEN now() ELSE NULL END,
      NULL,
      CASE WHEN v_pet = 'g01' THEN 15 ELSE 0 END,
      CASE WHEN v_pet = 'g01' THEN 1 ELSE 0 END
    );
  END LOOP;

  -- Re-seed stamp card, series + 2 welcome packs w/ private card rows
  INSERT INTO public.stamp_cards (room_id) VALUES (p_room_id);
  INSERT INTO public.series_state (room_id, series_id, welcome_issued_cn, welcome_issued_cl, next_pack_serial)
  VALUES (p_room_id, 'antipode-1', true, true, 3);

  INSERT INTO public.card_packs (room_id, series_id, kind, recipient_player_key, original_recipient_player_key, serial)
  VALUES (p_room_id, 'antipode-1', 'welcome', 'cn', 'cn', 1) RETURNING id INTO v_pack_cn;
  INSERT INTO public.card_packs (room_id, series_id, kind, recipient_player_key, original_recipient_player_key, serial)
  VALUES (p_room_id, 'antipode-1', 'welcome', 'cl', 'cl', 2) RETURNING id INTO v_pack_cl;

  INSERT INTO public.card_pack_private (pack_id, room_id, card_id)
  VALUES (v_pack_cn, p_room_id, 'home_moon_lamp'), (v_pack_cl, p_room_id, 'home_mug_pair');

  PERFORM public._sh_ensure_series_initialized(p_room_id);
  UPDATE public.series_cards SET reserved_pack_id = v_pack_cn, reserved_for = 'cn', reserved_kind = 'welcome'
  WHERE room_id = p_room_id AND series_id = 'antipode-1' AND card_id = 'home_moon_lamp';
  UPDATE public.series_cards SET reserved_pack_id = v_pack_cl, reserved_for = 'cl', reserved_kind = 'welcome'
  WHERE room_id = p_room_id AND series_id = 'antipode-1' AND card_id = 'home_mug_pair';

  -- Re-seed home goods slots & controls
  FOREACH v_slot IN ARRAY ARRAY['cabinet_top','sofa_side','table_side','kitchen_counter','entry_console','window_upper','wall_left','wall_right'] LOOP
    INSERT INTO public.room_slots (room_id, slot_id) VALUES (p_room_id, v_slot);
  END LOOP;
  INSERT INTO public.moon_lamp_state (room_id) VALUES (p_room_id);
  INSERT INTO public.cookie_jar_state (room_id) VALUES (p_room_id);
  INSERT INTO public.decor_controls_state (room_id) VALUES (p_room_id);

  -- Re-seed unstarted Christmas season & pantry
  INSERT INTO public.event_seasons (room_id, season_id) VALUES (p_room_id, 'christmas_01');
  INSERT INTO public.tree_state (room_id, season_id) VALUES (p_room_id, 'christmas_01');
  INSERT INTO public.festive_pantry (room_id, season_id) VALUES (p_room_id, 'christmas_01');

  -- Re-seed V2.2.1 pet pacing (`last_adoption_at = NULL` until first seat confirms!)
  INSERT INTO public.pet_pacing_state (room_id, last_adoption_at, total_adopted) VALUES (p_room_id, NULL, 1);
  INSERT INTO public.pet_pacing_counters (room_id) VALUES (p_room_id);

  PERFORM public._sh_ensure_initial_wishes(p_room_id);
  PERFORM public._sh_ensure_baskets(p_room_id);

  RETURN jsonb_build_object(
    'ok', true,
    'roomId', p_room_id::text,
    'roomGeneration', v_new_gen,
    'schemaVersion', 4
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reset_room_for_v221(uuid, text) FROM PUBLIC, anon, authenticated;

-- Operator execution template (uncomment manually ONLY after backup & dry-run!):
-- SELECT public.admin_reset_room_for_v221('<YOUR_STAGING_ROOM_UUID>'::uuid, 'RESET_SINGLE_ROOM_V221');
