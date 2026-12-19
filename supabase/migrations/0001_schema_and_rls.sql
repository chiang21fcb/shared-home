-- ============================================================================
-- 我们的小家 · Nuestro Hogar — Migration 0001: Schema, Constraints & Strict RLS
-- ============================================================================
-- Run in Supabase SQL Editor (Project -> SQL Editor -> New Query).
-- Safe for PostgreSQL 15+ on Supabase.

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ----------------------------------------------------------------------------
-- 1. Core Shared Room & Future Space Reservations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL DEFAULT '我们的小家',
  schema_version integer NOT NULL DEFAULT 1,
  state_version bigint NOT NULL DEFAULT 1,
  last_care_at timestamptz NOT NULL DEFAULT now(),
  attracting_dish jsonb NULL,
  stats jsonb NOT NULL DEFAULT jsonb_build_object(
    'totalRelaysCompleted', 0,
    'totalRescuesCompleted', 0,
    'totalBothOnlineCount', 0,
    'lastBothOnlineAt', null,
    'seasonsSeen', jsonb_build_array('winter'),
    'basketRotationCursor', jsonb_build_object('cn', 0, 'cl', 0),
    'petGiftPityCounter', 0
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.room_spaces (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  space_id text NOT NULL CHECK (space_id IN ('floor1', 'floor2', 'backyard', 'treehouse', 'floor3', 'rooftop')),
  is_open boolean NOT NULL DEFAULT false,
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, space_id)
);

-- ----------------------------------------------------------------------------
-- 2. Two Exclusive Seats (cn / cl), Multi-Device Binding & Hashed Invites
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.room_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  player_key text NOT NULL CHECK (player_key IN ('cn', 'cl')),
  display_name text NOT NULL,
  timezone text NOT NULL,
  locale text NOT NULL CHECK (locale IN ('zh-CN', 'es-CL')),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  last_read_event_id uuid NULL,
  entered_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, player_key)
);

CREATE TABLE IF NOT EXISTS public.member_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  room_member_id uuid NOT NULL REFERENCES public.room_members(id) ON DELETE CASCADE,
  player_key text NOT NULL CHECK (player_key IN ('cn', 'cl')),
  auth_user_id uuid NOT NULL,
  device_label text NOT NULL DEFAULT 'web',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_member_devices_active_user
  ON public.member_devices (auth_user_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_member_devices_room_user
  ON public.member_devices (room_id, auth_user_id)
  WHERE revoked_at IS NULL;

-- Stores ONLY SHA-256 hex digest of invite token; NEVER exposed to client SELECT!
CREATE TABLE IF NOT EXISTS public.room_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.room_members(id) ON DELETE CASCADE,
  player_key text NOT NULL CHECK (player_key IN ('cn', 'cl')),
  token_digest text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NULL,
  revoked_at timestamptz NULL,
  max_uses integer NULL CHECK (max_uses IS NULL OR max_uses > 0),
  use_count integer NOT NULL DEFAULT 0,
  last_redeemed_at timestamptz NULL
);

-- ----------------------------------------------------------------------------
-- 3. Inventory, Morning Baskets, Recipes, Relay Pot & Left Meals
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  ingredient_id text NOT NULL,
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, ingredient_id)
);

CREATE TABLE IF NOT EXISTS public.supply_baskets (
  id text PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  owner_member_id uuid NOT NULL REFERENCES public.room_members(id) ON DELETE CASCADE,
  owner_player_key text NOT NULL CHECK (owner_player_key IN ('cn', 'cl')),
  local_date text NOT NULL,
  contents jsonb NOT NULL,
  generated_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz NULL,
  claimed_by text NULL CHECK (claimed_by IS NULL OR claimed_by IN ('cn', 'cl')),
  UNIQUE (room_id, owner_member_id, local_date)
);

CREATE INDEX IF NOT EXISTS idx_supply_baskets_room_unclaimed
  ON public.supply_baskets (room_id, owner_player_key)
  WHERE claimed_at IS NULL;

CREATE TABLE IF NOT EXISTS public.recipe_unlocks (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  recipe_id text NOT NULL,
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  unlocked_by text NOT NULL CHECK (unlocked_by IN ('cn', 'cl')),
  cook_count integer NOT NULL DEFAULT 1 CHECK (cook_count >= 1),
  PRIMARY KEY (room_id, recipe_id)
);

CREATE TABLE IF NOT EXISTS public.cooking_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  recipe_id text NOT NULL,
  started_by text NOT NULL CHECK (started_by IN ('cn', 'cl')),
  started_at timestamptz NOT NULL DEFAULT now(),
  ready_at timestamptz NOT NULL,
  collected_at timestamptz NULL,
  collected_by text NULL CHECK (collected_by IS NULL OR collected_by IN ('cn', 'cl')),
  status text NOT NULL CHECK (status IN ('cooking', 'warming', 'collected'))
);

-- Strictly at most ONE active slow-cooker relay job per room!
CREATE UNIQUE INDEX IF NOT EXISTS idx_cooking_jobs_one_active_per_room
  ON public.cooking_jobs (room_id)
  WHERE status IN ('cooking', 'warming');

CREATE TABLE IF NOT EXISTS public.meals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  recipe_id text NOT NULL,
  created_by text NOT NULL CHECK (created_by IN ('cn', 'cl')),
  receiver_player_key text NOT NULL CHECK (receiver_player_key IN ('cn', 'cl')),
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 80),
  stamp_id text NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'claimed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz NULL,
  reply_stamp_id text NULL,
  CHECK (created_by <> receiver_player_key)
);

-- Independent bilateral cloche slots: each receiver can hold at most ONE active meal without overwriting!
CREATE UNIQUE INDEX IF NOT EXISTS idx_meals_one_active_per_receiver
  ON public.meals (room_id, receiver_player_key)
  WHERE status = 'active';

-- ----------------------------------------------------------------------------
-- 4. Pets, Care Logs, Notes, Events, Collectibles, Garden & Idempotency
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.room_pets (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  pet_id text NOT NULL,
  unlocked_at timestamptz NULL,
  custom_name text NULL CHECK (custom_name IS NULL OR char_length(custom_name) <= 24),
  renamed_by text NULL CHECK (renamed_by IS NULL OR renamed_by IN ('cn', 'cl')),
  renamed_at timestamptz NULL,
  memo text NOT NULL DEFAULT '' CHECK (char_length(memo) <= 80),
  bond integer NOT NULL DEFAULT 0 CHECK (bond >= 0 AND bond <= 100),
  stage integer NOT NULL DEFAULT 0 CHECK (stage IN (0, 1, 2)),
  last_fed_at timestamptz NULL,
  last_cared_by text NULL CHECK (last_cared_by IS NULL OR last_cared_by IN ('cn', 'cl')),
  daily_pat_counts jsonb NOT NULL DEFAULT '{}'::jsonb,
  daily_feed_counts jsonb NOT NULL DEFAULT '{}'::jsonb,
  gift_unlocked_at timestamptz NULL,
  is_away boolean NOT NULL DEFAULT false,
  away_since timestamptz NULL,
  PRIMARY KEY (room_id, pet_id)
);

CREATE TABLE IF NOT EXISTS public.pet_care_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  pet_id text NOT NULL,
  actor_player_key text NOT NULL CHECK (actor_player_key IN ('cn', 'cl')),
  action_type text NOT NULL CHECK (action_type IN ('pat', 'feed', 'rename', 'gift')),
  bond_delta integer NOT NULL DEFAULT 0,
  recipe_id text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  author_player_key text NOT NULL CHECK (author_player_key IN ('cn', 'cl')),
  receiver_player_key text NOT NULL CHECK (receiver_player_key IN ('cn', 'cl')),
  type text NOT NULL CHECK (type IN ('fridge', 'meal_card', 'collar')),
  pet_id text NULL,
  meal_id uuid NULL REFERENCES public.meals(id) ON DELETE SET NULL,
  content text NOT NULL DEFAULT '' CHECK (char_length(content) <= 80),
  stamp_id text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz NULL
);

CREATE INDEX IF NOT EXISTS idx_notes_room_created
  ON public.notes (room_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.room_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  actor_player_key text NOT NULL CHECK (actor_player_key IN ('cn', 'cl')),
  event_type text NOT NULL,
  event_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  action_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_room_events_room_created
  ON public.room_events (room_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.collectibles (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  collectible_id text NOT NULL,
  source_type text NOT NULL CHECK (source_type IN ('milestone', 'pet_keepsake')),
  source_id text NOT NULL,
  asset_id text NOT NULL,
  title jsonb NOT NULL,
  story jsonb NOT NULL,
  shelf_slot integer NOT NULL DEFAULT 0,
  obtained_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (room_id, collectible_id)
);

CREATE TABLE IF NOT EXISTS public.garden_state (
  room_id uuid PRIMARY KEY REFERENCES public.rooms(id) ON DELETE CASCADE,
  herb_status text NOT NULL DEFAULT 'harvestable' CHECK (herb_status IN ('healthy', 'harvestable', 'thirsty')),
  herb_next_harvest_at timestamptz NOT NULL DEFAULT now(),
  dust_bunnies jsonb NOT NULL DEFAULT '[]'::jsonb,
  paw_note_active boolean NOT NULL DEFAULT false,
  rescue_note jsonb NOT NULL DEFAULT jsonb_build_object(
    'active', false,
    'rescuedBy', null,
    'rescuedAt', null,
    'episodeId', null,
    'replyStampId', null
  ),
  current_episode_id text NULL,
  episode_rescued boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.home_care_episodes (
  id text PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz NULL,
  rescued_by text NULL CHECK (rescued_by IS NULL OR rescued_by IN ('cn', 'cl')),
  stage_reached text NOT NULL DEFAULT 'dust_24h'
);

-- Strict server-side idempotency receipts (invisible to direct client queries)
CREATE TABLE IF NOT EXISTS public.action_receipts (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  action_id text NOT NULL,
  actor_player_key text NOT NULL CHECK (actor_player_key IN ('cn', 'cl')),
  action_type text NOT NULL,
  result jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, action_id)
);

-- ----------------------------------------------------------------------------
-- 5. Helper Auth Function (Strict Active Non-Revoked Device Verification)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_active_room_member(p_room_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.member_devices md
    WHERE md.room_id = p_room_id
      AND md.auth_user_id = auth.uid()
      AND md.revoked_at IS NULL
  );
$$;

REVOKE ALL ON FUNCTION public.is_active_room_member(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_room_member(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Enable RLS on EVERY Client-Exposed Table (Read-Only for Bound Members;
--    All Mutations Go Strictly Through Audited SECURITY DEFINER RPCs!)
-- ----------------------------------------------------------------------------
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_spaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supply_baskets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipe_unlocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cooking_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_pets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pet_care_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collectibles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.garden_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.home_care_episodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.action_receipts ENABLE ROW LEVEL SECURITY;

-- Zero client policies on room_invites and action_receipts!
-- Read-only member policies on gameplay tables:
DROP POLICY IF EXISTS rooms_member_select ON public.rooms;
CREATE POLICY rooms_member_select ON public.rooms FOR SELECT TO authenticated
  USING (public.is_active_room_member(id));

DROP POLICY IF EXISTS room_spaces_member_select ON public.room_spaces;
CREATE POLICY room_spaces_member_select ON public.room_spaces FOR SELECT TO authenticated
  USING (public.is_active_room_member(room_id));

DROP POLICY IF EXISTS room_members_member_select ON public.room_members;
CREATE POLICY room_members_member_select ON public.room_members FOR SELECT TO authenticated
  USING (public.is_active_room_member(room_id));

DROP POLICY IF EXISTS member_devices_self_select ON public.member_devices;
CREATE POLICY member_devices_self_select ON public.member_devices FOR SELECT TO authenticated
  USING (auth_user_id = auth.uid() AND revoked_at IS NULL);

DROP POLICY IF EXISTS inventory_member_select ON public.inventory;
CREATE POLICY inventory_member_select ON public.inventory FOR SELECT TO authenticated
  USING (public.is_active_room_member(room_id));

DROP POLICY IF EXISTS supply_baskets_member_select ON public.supply_baskets;
CREATE POLICY supply_baskets_member_select ON public.supply_baskets FOR SELECT TO authenticated
  USING (public.is_active_room_member(room_id));

DROP POLICY IF EXISTS recipe_unlocks_member_select ON public.recipe_unlocks;
CREATE POLICY recipe_unlocks_member_select ON public.recipe_unlocks FOR SELECT TO authenticated
  USING (public.is_active_room_member(room_id));

DROP POLICY IF EXISTS cooking_jobs_member_select ON public.cooking_jobs;
CREATE POLICY cooking_jobs_member_select ON public.cooking_jobs FOR SELECT TO authenticated
  USING (public.is_active_room_member(room_id));

DROP POLICY IF EXISTS meals_member_select ON public.meals;
CREATE POLICY meals_member_select ON public.meals FOR SELECT TO authenticated
  USING (public.is_active_room_member(room_id));

DROP POLICY IF EXISTS room_pets_member_select ON public.room_pets;
CREATE POLICY room_pets_member_select ON public.room_pets FOR SELECT TO authenticated
  USING (public.is_active_room_member(room_id));

DROP POLICY IF EXISTS pet_care_logs_member_select ON public.pet_care_logs;
CREATE POLICY pet_care_logs_member_select ON public.pet_care_logs FOR SELECT TO authenticated
  USING (public.is_active_room_member(room_id));

DROP POLICY IF EXISTS notes_member_select ON public.notes;
CREATE POLICY notes_member_select ON public.notes FOR SELECT TO authenticated
  USING (public.is_active_room_member(room_id));

DROP POLICY IF EXISTS room_events_member_select ON public.room_events;
CREATE POLICY room_events_member_select ON public.room_events FOR SELECT TO authenticated
  USING (public.is_active_room_member(room_id));

DROP POLICY IF EXISTS collectibles_member_select ON public.collectibles;
CREATE POLICY collectibles_member_select ON public.collectibles FOR SELECT TO authenticated
  USING (public.is_active_room_member(room_id));

DROP POLICY IF EXISTS garden_state_member_select ON public.garden_state;
CREATE POLICY garden_state_member_select ON public.garden_state FOR SELECT TO authenticated
  USING (public.is_active_room_member(room_id));

DROP POLICY IF EXISTS home_care_episodes_member_select ON public.home_care_episodes;
CREATE POLICY home_care_episodes_member_select ON public.home_care_episodes FOR SELECT TO authenticated
  USING (public.is_active_room_member(room_id));

-- ----------------------------------------------------------------------------
-- 7. Supabase Realtime Publication + Private Channel RLS on realtime.messages
--    (NOTE: RLS is ALREADY enabled on realtime.messages by Supabase; do NOT
--    run ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY!)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'rooms'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.rooms;
  END IF;
END $$;

DROP POLICY IF EXISTS realtime_room_member_read ON realtime.messages;
CREATE POLICY realtime_room_member_read
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.member_devices md
      WHERE md.auth_user_id = auth.uid()
        AND md.revoked_at IS NULL
        AND realtime.topic() = 'room:' || md.room_id::text
    )
  );

DROP POLICY IF EXISTS realtime_room_member_write ON realtime.messages;
CREATE POLICY realtime_room_member_write
  ON realtime.messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.member_devices md
      WHERE md.auth_user_id = auth.uid()
        AND md.revoked_at IS NULL
        AND realtime.topic() = 'room:' || md.room_id::text
    )
  );
