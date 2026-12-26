-- ============================================================================
-- Manual Admin Script 1/5: Inspect Room State Before Upgrade or Reset
-- ============================================================================
-- READ-ONLY. Replace '<REPLACE_WITH_TARGET_ROOM_UUID>' locally in SQL Editor;
-- never commit real room UUIDs to Git.

SELECT
  r.id AS room_id,
  r.name,
  r.schema_version,
  r.room_generation,
  r.state_version,
  r.pending_starter_naming,
  r.created_at,
  r.updated_at,
  (SELECT count(*) FROM public.room_members m WHERE m.room_id = r.id) AS member_count,
  (SELECT count(*) FROM public.room_invites i WHERE i.room_id = r.id AND i.revoked_at IS NULL) AS active_invites,
  (SELECT count(*) FROM public.member_devices d WHERE d.room_id = r.id AND d.revoked_at IS NULL) AS active_devices,
  (SELECT count(*) FROM public.room_pets p WHERE p.room_id = r.id AND p.unlocked_at IS NOT NULL) AS adopted_pets,
  (SELECT count(*) FROM public.recipe_unlocks u WHERE u.room_id = r.id) AS unlocked_recipes,
  (SELECT count(*) FROM public.card_packs cp WHERE cp.room_id = r.id) AS card_packs,
  (SELECT count(*) FROM public.good_instances g WHERE g.room_id = r.id) AS good_instances,
  (SELECT count(*) FROM public.secret_gifts sg WHERE sg.room_id = r.id) AS secret_gifts,
  (SELECT count(*) FROM public.game_runs gr WHERE gr.room_id = r.id) AS game_runs,
  (SELECT count(*) FROM public.inventory inv
     WHERE inv.room_id = r.id
       AND inv.ingredient_id IN ('ing_cn_ribs','ing_rare_herb','ing_rare_driedfish','ing_rare_mushroom','ing_rare_honey')
  ) AS legacy_v1_ingredient_rows
FROM public.rooms r
WHERE r.id = NULLIF(current_setting('app.target_room_id', true), '')::uuid;

-- List active bound devices (never outputs auth_user_id tokens)
SELECT id AS device_id, player_key, device_label, created_at, last_seen_at
FROM public.member_devices
WHERE room_id = NULLIF(current_setting('app.target_room_id', true), '')::uuid
  AND revoked_at IS NULL
ORDER BY last_seen_at DESC;
