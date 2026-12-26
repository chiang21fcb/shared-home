-- ============================================================================
-- 晨暮小家 · Casa Mañana V2.2 — FUTURE DRAFT 0001: V2.1 Prerequisite Schema
-- ============================================================================
-- STATUS: STATIC REVIEW DRAFT ONLY — NOT EXECUTED, NEVER AUTO-RUN.
-- LOCATION: supabase/drafts/v22/ (intentionally outside supabase/migrations/).
--
-- PURPOSE:
--   Adds the V2.1 domain tables and columns that are MISSING from V1 cloud
--   migrations (`supabase/migrations/0001..0006`). Does NOT assume cloud has
--   already executed `0006_align_ingredient_ids.sql` — verifies canonical
--   ingredient IDs first and fails loudly if prerequisites are incomplete.
--
-- IMPORTANT:
--   - Reuses real V1 primary keys and seat model:
--     `rooms(id uuid)`, `room_members(id uuid, room_id, player_key)`,
--     `member_devices(id uuid, room_id, room_member_id, player_key, auth_user_id)`,
--     `room_events(id uuid)`, `action_receipts(room_id, action_id)`.
--   - Does NOT create retired V2.1 `worn_accessories` table (removed in V2.2;
--     replaced by `good_instances` + `room_slots` in `0002_v22_tables.sql`).
--   - Keeps ALL changes strictly additive (no DROP TABLE, no TRUNCATE, no data
--     resets, no plaintext invite tokens, no hardcoded room IDs).
--   - RLS policies & Realtime isolation are defined centrally in
--     `0004_v22_rls_and_realtime.sql` (default-deny).
-- ============================================================================

-- 0. Prerequisite Guard: DO NOT assume 0006_align_ingredient_ids.sql ran!
DO $$
DECLARE
  v_legacy_count int;
  v_has_rooms boolean;
  v_has_members boolean;
  v_has_devices boolean;
  v_has_receipts boolean;
BEGIN
  SELECT to_regclass('public.rooms') IS NOT NULL INTO v_has_rooms;
  SELECT to_regclass('public.room_members') IS NOT NULL INTO v_has_members;
  SELECT to_regclass('public.member_devices') IS NOT NULL INTO v_has_devices;
  SELECT to_regclass('public.action_receipts') IS NOT NULL INTO v_has_receipts;

  IF NOT (v_has_rooms AND v_has_members AND v_has_devices AND v_has_receipts) THEN
    RAISE EXCEPTION 'PREREQ_MISSING: Apply V1 migrations 0001..0005 before reviewing V2.1/V2.2 drafts';
  END IF;

  SELECT count(*)::int INTO v_legacy_count
  FROM public.inventory
  WHERE ingredient_id IN (
    'ing_cn_ribs', 'ing_rare_herb', 'ing_rare_driedfish', 'ing_rare_mushroom', 'ing_rare_honey'
  );

  IF v_legacy_count > 0 THEN
    RAISE EXCEPTION 'PREREQ_0006_REQUIRED: Found % legacy ingredient rows; verify/apply 0006_align_ingredient_ids.sql first', v_legacy_count;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. Additive Columns on Existing V1 Core Tables
-- ----------------------------------------------------------------------------
ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS pending_starter_naming boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tutorial_kit_granted_by text NULL
    CHECK (tutorial_kit_granted_by IS NULL OR tutorial_kit_granted_by IN ('cn', 'cl'));

-- NOTE: Existing rooms keep schema_version = 1 until explicit cutover migration.
-- V1 stats jsonb gains optional V2.1 keys (read with COALESCE defaults in RPCs):
--   lastDailyStampDate: {"cn": null, "cl": null}
--   weeklyLoopStamps: {}
--   weeklyExchangeCounts: {}
--   totalPacksOpened: 0
--   totalOrdersFulfilled: 0
--   totalWishesCompleted: 0

ALTER TABLE public.room_members
  ADD COLUMN IF NOT EXISTS share_footprints boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS map_plaques boolean NULL,
  ADD COLUMN IF NOT EXISTS tutorial_step integer NOT NULL DEFAULT 0
    CHECK (tutorial_step BETWEEN 0 AND 8),
  ADD COLUMN IF NOT EXISTS tutorial_completed_steps integer[] NOT NULL DEFAULT ARRAY[]::integer[],
  ADD COLUMN IF NOT EXISTS tutorial_skipped boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tutorial_completed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tutorial_reward_claimed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tutorial_kit_requested boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tutorial_started_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS tutorial_updated_at timestamptz NULL,
  -- Replaces localStorage `naming-deferred:<seat>` when cloud sync ships
  ADD COLUMN IF NOT EXISTS deferred_naming_pet_ids text[] NOT NULL DEFAULT ARRAY[]::text[];

ALTER TABLE public.room_pets
  -- Null preserves legacy V1 pets without provenance (never falsely assigned to viewer)
  ADD COLUMN IF NOT EXISTS unlocked_by text NULL
    CHECK (unlocked_by IS NULL OR unlocked_by IN ('cn', 'cl'));

ALTER TABLE public.garden_state
  ADD COLUMN IF NOT EXISTS last_care_footprint_id uuid NULL;

-- Expand rooms.schema_version compatibility comment (no automatic bump on live rooms)
COMMENT ON COLUMN public.rooms.schema_version IS
  '1 = V1 cloud baseline, 2 = V2.1 local, 3 = V2.2 home goods & christmas_01 (bump only via explicit data migration).';

-- ----------------------------------------------------------------------------
-- 2. Fridge Orders (One Long-Lived Active Order per Seat)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.meal_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  ordered_by text NOT NULL CHECK (ordered_by IN ('cn', 'cl')),
  target_player_key text NOT NULL CHECK (target_player_key IN ('cn', 'cl')),
  recipe_id text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'fulfilled', 'withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  fulfilled_at timestamptz NULL,
  fulfilled_by text NULL CHECK (fulfilled_by IS NULL OR fulfilled_by IN ('cn', 'cl')),
  source_meal_id uuid NULL REFERENCES public.meals(id) ON DELETE SET NULL,
  source_relay_id uuid NULL REFERENCES public.cooking_jobs(id) ON DELETE SET NULL,
  CHECK (ordered_by <> target_player_key)
);

-- At most one active order slot per ordering seat per room
CREATE UNIQUE INDEX IF NOT EXISTS idx_meal_orders_one_active_per_seat
  ON public.meal_orders (room_id, ordered_by)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_meal_orders_room_status
  ON public.meal_orders (room_id, status, updated_at DESC);

-- Bind relay pot to the exact order version active at start time (replacing order invalidates old pot)
ALTER TABLE public.cooking_jobs
  ADD COLUMN IF NOT EXISTS order_id uuid NULL REFERENCES public.meal_orders(id) ON DELETE SET NULL;

-- ----------------------------------------------------------------------------
-- 3. Shared Wish Slots (3 Active Slots, Replacement-Only, No Extra Rewards)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wish_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  slot_index smallint NOT NULL CHECK (slot_index BETWEEN 0 AND 2),
  template_id text NOT NULL,
  title jsonb NOT NULL,
  hint jsonb NOT NULL,
  action_hint text NOT NULL CHECK (action_hint IN ('basket', 'fridge', 'kitchen', 'relay', 'mailbox', 'pets')),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz NULL,
  completed_by text NULL CHECK (completed_by IS NULL OR completed_by IN ('cn', 'cl'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_wish_slots_one_active_per_index
  ON public.wish_slots (room_id, slot_index)
  WHERE completed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_wish_slots_room_created
  ON public.wish_slots (room_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. Shared Stamp Card (10 Slots -> 1 Pack, Weekly Caps, Leftover Exchanges)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stamp_cards (
  room_id uuid PRIMARY KEY REFERENCES public.rooms(id) ON DELETE CASCADE,
  total_issued integer NOT NULL DEFAULT 0 CHECK (total_issued >= 0),
  packs_earned integer NOT NULL DEFAULT 0 CHECK (packs_earned >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.stamp_card_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  seat_player_key text NOT NULL CHECK (seat_player_key IN ('cn', 'cl')),
  earned_at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL CHECK (kind IN ('daily', 'loop', 'exchange')),
  source_key text NOT NULL,
  source_event_id uuid NULL REFERENCES public.room_events(id) ON DELETE SET NULL,
  day_key text NULL,
  week_key text NULL,
  redeemed_at timestamptz NULL,
  redeemed_pack_id uuid NULL,
  -- Business-level uniqueness prevents duplicate stamps across different action_ids
  UNIQUE (room_id, source_key)
);

CREATE INDEX IF NOT EXISTS idx_stamp_card_slots_unredeemed
  ON public.stamp_card_slots (room_id, earned_at ASC)
  WHERE redeemed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_stamp_card_slots_week
  ON public.stamp_card_slots (room_id, kind, week_key);

-- Forever-once closed-loop deduplication (even when weekly cap = 4 is already full)
CREATE TABLE IF NOT EXISTS public.stamp_loop_receipts (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  source_key text NOT NULL,
  actor_player_key text NOT NULL CHECK (actor_player_key IN ('cn', 'cl')),
  week_key text NOT NULL,
  awarded boolean NOT NULL,
  reason text NULL CHECK (reason IS NULL OR reason IN ('awarded', 'weekly_cap')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, source_key)
);

-- Audit trail for leftover-box exchanges (2 collectible ingredients -> 1 stamp, max 3/week)
CREATE TABLE IF NOT EXISTS public.weekly_exchange_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  actor_player_key text NOT NULL CHECK (actor_player_key IN ('cn', 'cl')),
  action_id text NOT NULL,
  week_key text NOT NULL,
  ingredients text[] NOT NULL CHECK (array_length(ingredients, 1) = 2),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, action_id)
);

CREATE INDEX IF NOT EXISTS idx_weekly_exchange_room_week
  ON public.weekly_exchange_ledger (room_id, week_key);

-- ----------------------------------------------------------------------------
-- 5. Antipode-1 Card Series, Postcard Reviews, Packs & PRIVATE Pack Contents
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.series_state (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  series_id text NOT NULL DEFAULT 'antipode-1' CHECK (series_id IN ('antipode-1')),
  extra_credits integer NOT NULL DEFAULT 0 CHECK (extra_credits >= 0),
  welcome_issued_cn boolean NOT NULL DEFAULT false,
  welcome_issued_cl boolean NOT NULL DEFAULT false,
  next_pack_serial integer NOT NULL DEFAULT 1 CHECK (next_pack_serial >= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, series_id)
);

-- NOTE on card_id: V2.2 replaces the 6 legacy accessory IDs (`acc_*`) with
-- `home_*` IDs (see `0002_v22_tables.sql` migration mapping section).
CREATE TABLE IF NOT EXISTS public.card_packs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  series_id text NOT NULL DEFAULT 'antipode-1' CHECK (series_id IN ('antipode-1')),
  kind text NOT NULL CHECK (kind IN ('welcome', 'stamp')),
  recipient_player_key text NOT NULL CHECK (recipient_player_key IN ('cn', 'cl')),
  original_recipient_player_key text NOT NULL CHECK (original_recipient_player_key IN ('cn', 'cl')),
  giver_player_key text NULL CHECK (giver_player_key IS NULL OR giver_player_key IN ('cn', 'cl')),
  status text NOT NULL DEFAULT 'unopened' CHECK (status IN ('unopened', 'opened')),
  location text NOT NULL DEFAULT 'mailbox' CHECK (location IN ('mailbox', 'entry')),
  has_hidden_note boolean NOT NULL DEFAULT false,
  serial integer NOT NULL CHECK (serial >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  opened_at timestamptz NULL,
  opened_by text NULL CHECK (opened_by IS NULL OR opened_by IN ('cn', 'cl')),
  gifted_at timestamptz NULL,
  moved_to_mailbox_at timestamptz NULL,
  -- NULL strictly while status = 'unopened'! Revealed atomically inside rpc_open_pack.
  revealed_card_id text NULL,
  revealed_gift_note text NULL CHECK (revealed_gift_note IS NULL OR char_length(revealed_gift_note) <= 160),
  UNIQUE (room_id, series_id, serial),
  CHECK (
    (status = 'unopened' AND opened_at IS NULL AND opened_by IS NULL
      AND revealed_card_id IS NULL AND revealed_gift_note IS NULL)
    OR
    (status = 'opened' AND opened_at IS NOT NULL AND opened_by IS NOT NULL
      AND revealed_card_id IS NOT NULL)
  )
);

-- At most one welcome pack ever issued per seat per series
CREATE UNIQUE INDEX IF NOT EXISTS idx_card_packs_one_welcome_per_seat
  ON public.card_packs (room_id, series_id, original_recipient_player_key)
  WHERE kind = 'welcome';

CREATE INDEX IF NOT EXISTS idx_card_packs_room_unopened
  ON public.card_packs (room_id, recipient_player_key, location)
  WHERE status = 'unopened';

-- STRICTLY PRIVATE TABLE: holds reserved card_id & +1 hidden note BEFORE opening.
-- ZERO broad member SELECT policy; ZERO presence in shared snapshots or Realtime!
CREATE TABLE IF NOT EXISTS public.card_pack_private (
  pack_id uuid PRIMARY KEY REFERENCES public.card_packs(id) ON DELETE CASCADE,
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  card_id text NOT NULL,
  -- 50 visible graphemes enforced in RPC; 160 codepoints accommodates emoji ZWJ sequences
  gift_note text NULL CHECK (gift_note IS NULL OR char_length(gift_note) <= 160),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_card_pack_private_room
  ON public.card_pack_private (room_id);

-- Shared series card ownership/reservation projection (NEVER leaks reserved_for/pack mapping
-- of an unopened pack's card_id to the non-recipient in _sh_build_snapshot_v22!)
CREATE TABLE IF NOT EXISTS public.series_cards (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  series_id text NOT NULL DEFAULT 'antipode-1' CHECK (series_id IN ('antipode-1')),
  card_id text NOT NULL,
  owned_at timestamptz NULL,
  owned_by text NULL CHECK (owned_by IS NULL OR owned_by IN ('cn', 'cl')),
  source_pack_id uuid NULL REFERENCES public.card_packs(id) ON DELETE SET NULL,
  reserved_pack_id uuid NULL REFERENCES public.card_packs(id) ON DELETE SET NULL,
  reserved_for text NULL CHECK (reserved_for IS NULL OR reserved_for IN ('cn', 'cl')),
  reserved_kind text NULL CHECK (reserved_kind IS NULL OR reserved_kind IN ('welcome', 'stamp')),
  PRIMARY KEY (room_id, series_id, card_id),
  -- A card cannot be simultaneously owned and reserved by an unopened pack
  CHECK (NOT (owned_at IS NOT NULL AND reserved_pack_id IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_series_cards_unique_reserved_pack
  ON public.series_cards (reserved_pack_id)
  WHERE reserved_pack_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.series_card_reviews (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  series_id text NOT NULL DEFAULT 'antipode-1' CHECK (series_id IN ('antipode-1')),
  card_id text NOT NULL,
  author_player_key text NOT NULL CHECK (author_player_key IN ('cn', 'cl')),
  -- 20 visible graphemes enforced in RPC; 80 codepoints accommodates emoji ZWJ sequences
  text text NOT NULL CHECK (char_length(text) <= 80),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, series_id, card_id, author_player_key)
);

-- Link stamp_card_slots.redeemed_pack_id once card_packs exists
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_stamp_card_slots_redeemed_pack'
  ) THEN
    ALTER TABLE public.stamp_card_slots
      ADD CONSTRAINT fk_stamp_card_slots_redeemed_pack
      FOREIGN KEY (redeemed_pack_id) REFERENCES public.card_packs(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 6. Footprints (48h Dual-Track Timeline) & Reply Stamps
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.footprints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  seat_player_key text NOT NULL CHECK (seat_player_key IN ('cn', 'cl')),
  at timestamptz NOT NULL DEFAULT now(),
  action_type text NOT NULL,
  footprint_group text NOT NULL CHECK (footprint_group IN (
    'basket', 'kitchen', 'meal', 'relay', 'care', 'pet', 'note', 'stamp',
    'pack', 'order', 'exchange', 'goods', 'festival', 'catch', 'other'
  )),
  -- Stable 15-minute visit merge key (same seat, counted from visit group start)
  group_id text NOT NULL,
  object_id text NULL,
  source_event_id uuid NULL REFERENCES public.room_events(id) ON DELETE SET NULL,
  related_footprint_id uuid NULL REFERENCES public.footprints(id) ON DELETE SET NULL,
  -- SECURITY: NEVER persist unopened giftType/note, hidden cardId, or pack giftNote here!
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_footprints_room_at
  ON public.footprints (room_id, at DESC);

CREATE INDEX IF NOT EXISTS idx_footprints_room_group
  ON public.footprints (room_id, seat_player_key, group_id);

CREATE INDEX IF NOT EXISTS idx_footprints_room_object
  ON public.footprints (room_id, object_id)
  WHERE object_id IS NOT NULL;

-- Wire FK for garden_state.last_care_footprint_id
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_garden_state_last_care_footprint'
  ) THEN
    ALTER TABLE public.garden_state
      ADD CONSTRAINT fk_garden_state_last_care_footprint
      FOREIGN KEY (last_care_footprint_id) REFERENCES public.footprints(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.timeline_stamps (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  card_key text NOT NULL, -- matches footprints.group_id
  recipient_player_key text NOT NULL CHECK (recipient_player_key IN ('cn', 'cl')),
  stamped_by_player_key text NOT NULL CHECK (stamped_by_player_key IN ('cn', 'cl')),
  stamp_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, card_key),
  CHECK (recipient_player_key <> stamped_by_player_key)
);

-- ============================================================================
-- ROLLBACK NOTES (Manual review only — DO NOT auto-execute)
-- ----------------------------------------------------------------------------
-- All additions in this file are strictly backward-compatible with V1:
--   * V1 clients calling `get_room_snapshot()` ignore all new tables/columns.
--   * If rolling back a staging test before any live V2.1/V2.2 writes occur:
--       1. Revert application bundle to V1 release.
--       2. Drop `fk_garden_state_last_care_footprint`, `fk_stamp_card_slots_redeemed_pack`,
--          `cooking_jobs.order_id`, and drop tables in reverse dependency order
--          ONLY after exporting any test data you want to retain.
--   * NEVER drop populated production tables during incident rollback; disable
--     V2.2 RPC grants (`REVOKE EXECUTE`) and revert frontend to V1 instead.
-- ============================================================================
