-- ============================================================================
-- 晨暮小家 · Casa Mañana — Migration 0007: V2.1 Shared Room Foundation
-- ============================================================================
-- Formal incremental migration (requires V1 migrations 0001..0006 verified).
-- Strictly additive & idempotent. Zero destructive drops, zero resets.
-- Adds:
--   * 0006 canonical ingredient verification guard
--   * `rooms.room_generation`, `rooms.pending_starter_naming`, `rooms.tutorial_kit_granted_by`
--   * `room_members` V2.1 tutorial, privacy, map plaque & deferred naming columns
--   * `room_pets.unlocked_by`, `garden_state.last_care_footprint_id`
--   * `collectibles.source_type` widened to allow 'pet_gift' alongside 'pet_keepsake'
--   * Shared stamp card tables (`stamp_cards`, `stamp_card_slots`,
--     `stamp_loop_receipts`, `weekly_exchange_ledger`)
--   * Shared wish slots (`wish_slots`)
-- ============================================================================

DO $$
DECLARE
  v_legacy_count integer;
BEGIN
  IF to_regclass('public.rooms') IS NULL
     OR to_regclass('public.room_members') IS NULL
     OR to_regclass('public.member_devices') IS NULL
     OR to_regclass('public.action_receipts') IS NULL
     OR to_regclass('public.room_events') IS NULL
     OR to_regclass('public.inventory') IS NULL THEN
    RAISE EXCEPTION 'PREREQ_MISSING: Apply migrations 0001..0005 before 0007';
  END IF;

  SELECT count(*)::integer INTO v_legacy_count
  FROM public.inventory
  WHERE ingredient_id IN (
    'ing_cn_ribs', 'ing_rare_herb', 'ing_rare_driedfish', 'ing_rare_mushroom', 'ing_rare_honey'
  );

  IF v_legacy_count > 0 THEN
    RAISE EXCEPTION 'PREREQ_0006_REQUIRED: Found % legacy ingredient rows; apply 0006_align_ingredient_ids.sql first', v_legacy_count;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. Additive Columns on Existing V1 Core Tables
-- ----------------------------------------------------------------------------
ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS room_generation integer NOT NULL DEFAULT 1
    CHECK (room_generation >= 1),
  ADD COLUMN IF NOT EXISTS pending_starter_naming boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tutorial_kit_granted_by text NULL
    CHECK (tutorial_kit_granted_by IS NULL OR tutorial_kit_granted_by IN ('cn', 'cl'));

COMMENT ON COLUMN public.rooms.schema_version IS
  '1 = V1 baseline, 2 = V2.1, 3 = V2.2, 4 = V2.2.1 warm slow-care pet pacing.';
COMMENT ON COLUMN public.rooms.room_generation IS
  'Monotonic generation counter incremented by safe admin room resets (preserves room id, seats, invites, and bound devices).';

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
  ADD COLUMN IF NOT EXISTS deferred_naming_pet_ids text[] NOT NULL DEFAULT ARRAY[]::text[];

ALTER TABLE public.room_pets
  ADD COLUMN IF NOT EXISTS unlocked_by text NULL
    CHECK (unlocked_by IS NULL OR unlocked_by IN ('cn', 'cl'));

ALTER TABLE public.garden_state
  ADD COLUMN IF NOT EXISTS last_care_footprint_id uuid NULL;

-- Widen collectibles.source_type CHECK cleanly for both V1 ('pet_keepsake') and V2+ ('pet_gift')
DO $$
DECLARE
  v_conname text;
BEGIN
  FOR v_conname IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'collectibles'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%source_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.collectibles DROP CONSTRAINT IF EXISTS %I', v_conname);
  END LOOP;

  ALTER TABLE public.collectibles
    ADD CONSTRAINT collectibles_source_type_check
    CHECK (source_type IN ('milestone', 'pet_keepsake', 'pet_gift'));
END $$;

-- ----------------------------------------------------------------------------
-- 2. Shared Stamp Card (10 Slots -> 1 Pack, Weekly Caps, Leftover Exchanges)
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
  UNIQUE (room_id, source_key)
);

CREATE INDEX IF NOT EXISTS idx_stamp_card_slots_unredeemed
  ON public.stamp_card_slots (room_id, earned_at ASC)
  WHERE redeemed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_stamp_card_slots_week
  ON public.stamp_card_slots (room_id, kind, week_key);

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

-- Safe additive initialization for any existing rooms
INSERT INTO public.stamp_cards (room_id)
SELECT id FROM public.rooms
ON CONFLICT (room_id) DO NOTHING;
