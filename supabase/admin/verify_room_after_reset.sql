-- ============================================================================
-- Manual Admin Script 5/5: Verify Room Invariants After V2.2.1 Reset
-- ============================================================================
-- READ-ONLY. Set session variable first:
--   SET LOCAL app.target_room_id = '<your-room-uuid>';

SELECT
  r.id AS room_id,
  r.schema_version,
  r.room_generation,
  r.pending_starter_naming,
  (SELECT count(*) FROM public.room_members m WHERE m.room_id = r.id) AS members_expected_2,
  (SELECT count(*) FROM public.room_invites i WHERE i.room_id = r.id AND i.revoked_at IS NULL) AS active_invites,
  (SELECT count(*) FROM public.member_devices d WHERE d.room_id = r.id AND d.revoked_at IS NULL) AS active_devices,
  (SELECT count(*) FROM public.inventory inv WHERE inv.room_id = r.id) AS inventory_rows_expected_16,
  (SELECT count(*) FROM public.room_pets p WHERE p.room_id = r.id AND p.unlocked_at IS NOT NULL) AS adopted_pets_expected_1,
  (SELECT p.bond FROM public.room_pets p WHERE p.room_id = r.id AND p.pet_id = 'g01') AS g01_bond_expected_15,
  (SELECT ps.last_adoption_at FROM public.pet_pacing_state ps WHERE ps.room_id = r.id) AS last_adoption_at_expected_null,
  (SELECT count(*) FROM public.card_packs cp WHERE cp.room_id = r.id AND cp.kind = 'welcome' AND cp.status = 'unopened') AS welcome_packs_expected_2,
  (SELECT count(*) FROM public.card_pack_private cpp WHERE cpp.room_id = r.id) AS private_pack_rows_expected_2,
  (SELECT count(*) FROM public.series_cards sc WHERE sc.room_id = r.id) AS series_cards_expected_16,
  (SELECT count(*) FROM public.room_slots rs WHERE rs.room_id = r.id) AS room_slots_expected_8,
  (SELECT count(*) FROM public.wish_slots ws WHERE ws.room_id = r.id AND ws.completed_at IS NULL) AS active_wishes_expected_3,
  (SELECT es.started_at FROM public.event_seasons es WHERE es.room_id = r.id AND es.season_id = 'christmas_01') AS xmas_started_expected_null
FROM public.rooms r
WHERE r.id = NULLIF(current_setting('app.target_room_id', true), '')::uuid;
