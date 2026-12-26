-- ============================================================================
-- 晨暮小家 · Casa Mañana — Migration 0012: V2.2.1 Warm Slow-Care Pet Pacing
-- ============================================================================
-- Formal incremental migration (Plan B "慢慢成为一家人", schemaVersion = 4).
-- Strictly additive & idempotent. Never re-locks already adopted pets.
-- Shared daily bond cap (+8 / pet / Shanghai 06:00) enforced by DB CHECK.
-- ============================================================================

ALTER TABLE public.room_pets
  ADD COLUMN IF NOT EXISTS welcomed_by text NULL
    CHECK (welcomed_by IS NULL OR welcomed_by IN ('cn', 'cl')),
  ADD COLUMN IF NOT EXISTS first_met_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS trace_started_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS participants text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS total_pats integer NOT NULL DEFAULT 0 CHECK (total_pats >= 0),
  ADD COLUMN IF NOT EXISTS total_feeds integer NOT NULL DEFAULT 0 CHECK (total_feeds >= 0),
  ADD COLUMN IF NOT EXISTS care_seats text[] NOT NULL DEFAULT ARRAY[]::text[];

CREATE TABLE IF NOT EXISTS public.pet_pacing_state (
  room_id uuid PRIMARY KEY REFERENCES public.rooms(id) ON DELETE CASCADE,
  last_adoption_at timestamptz NULL,
  total_adopted integer NOT NULL DEFAULT 1 CHECK (total_adopted BETWEEN 0 AND 12),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pet_pacing_counters (
  room_id uuid PRIMARY KEY REFERENCES public.rooms(id) ON DELETE CASCADE,
  claimed_basket_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  hot_dish_count integer NOT NULL DEFAULT 0 CHECK (hot_dish_count >= 0),
  daily_cn_recipes text[] NOT NULL DEFAULT ARRAY[]::text[],
  dachshund_dish_count integer NOT NULL DEFAULT 0 CHECK (dachshund_dish_count >= 0),
  fusion_recipes text[] NOT NULL DEFAULT ARRAY[]::text[],
  late_night_keys text[] NOT NULL DEFAULT ARRAY[]::text[],
  fulfilled_order_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  claimed_left_meal_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  completed_relay_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  completed_relay_d17_count integer NOT NULL DEFAULT 0 CHECK (completed_relay_d17_count >= 0),
  completed_relay_d19_count integer NOT NULL DEFAULT 0 CHECK (completed_relay_d19_count >= 0),
  mutual_help_keys text[] NOT NULL DEFAULT ARRAY[]::text[],
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pet_mutual_help_records (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  source_key text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('relay', 'order', 'left_meal', 'rescue')),
  actor_player_key text NOT NULL CHECK (actor_player_key IN ('cn', 'cl')),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, source_key)
);

CREATE INDEX IF NOT EXISTS idx_pet_mutual_help_room_time
  ON public.pet_mutual_help_records (room_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS public.pet_candidates (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  pet_id text NOT NULL CHECK (pet_id IN (
    'c01','c02','c03','c04','c05','c06','g01','g02','g03','g04','g05','g06'
  )),
  met_at timestamptz NOT NULL DEFAULT now(),
  met_by text NOT NULL CHECK (met_by IN ('cn', 'cl')),
  legacy_recovered boolean NOT NULL DEFAULT false,
  PRIMARY KEY (room_id, pet_id)
);

CREATE TABLE IF NOT EXISTS public.pet_visitors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  pet_id text NOT NULL CHECK (pet_id IN (
    'c01','c02','c03','c04','c05','c06','g01','g02','g03','g04','g05','g06'
  )),
  is_active boolean NOT NULL DEFAULT true,
  stage text NOT NULL CHECK (stage IN ('trace', 'visiting', 'ready_to_welcome', 'adopted')),
  met_at timestamptz NOT NULL,
  attracted_by text NOT NULL CHECK (attracted_by IN ('cn', 'cl')),
  trace_started_at timestamptz NOT NULL DEFAULT now(),
  visiting_started_at timestamptz NULL,
  ready_at timestamptz NULL,
  adopted_at timestamptz NULL,
  trace_hint_kind text NOT NULL CHECK (trace_hint_kind IN ('pawprints', 'basket_fur', 'door_watch')),
  cn_count integer NOT NULL DEFAULT 0 CHECK (cn_count >= 0),
  cn_first_at timestamptz NULL,
  cn_last_at timestamptz NULL,
  cn_last_kind text NULL CHECK (cn_last_kind IS NULL OR cn_last_kind IN ('greet', 'gentle_pat', 'offer_water')),
  cn_kinds_used text[] NOT NULL DEFAULT ARRAY[]::text[],
  cl_count integer NOT NULL DEFAULT 0 CHECK (cl_count >= 0),
  cl_first_at timestamptz NULL,
  cl_last_at timestamptz NULL,
  cl_last_kind text NULL CHECK (cl_last_kind IS NULL OR cl_last_kind IN ('greet', 'gentle_pat', 'offer_water')),
  cl_kinds_used text[] NOT NULL DEFAULT ARRAY[]::text[],
  CHECK (is_active = false OR stage <> 'adopted')
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_pet_visitors_one_active_per_room
  ON public.pet_visitors (room_id)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_pet_visitors_room_pet
  ON public.pet_visitors (room_id, pet_id, trace_started_at DESC);

CREATE TABLE IF NOT EXISTS public.pet_shared_daily_bond (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  pet_id text NOT NULL CHECK (pet_id IN (
    'c01','c02','c03','c04','c05','c06','g01','g02','g03','g04','g05','g06'
  )),
  shanghai_day_key text NOT NULL,
  bond_earned integer NOT NULL DEFAULT 0 CHECK (bond_earned BETWEEN 0 AND 8),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, pet_id, shanghai_day_key)
);

CREATE TABLE IF NOT EXISTS public.pet_milestones (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  pet_id text NOT NULL CHECK (pet_id IN (
    'c01','c02','c03','c04','c05','c06','g01','g02','g03','g04','g05','g06'
  )),
  kind text NOT NULL CHECK (kind IN (
    'day7', 'day30', 'day100', 'first_both_care', 'max_bond', 'anniversary_1y'
  )),
  achieved_at timestamptz NOT NULL DEFAULT now(),
  notified_at timestamptz NULL,
  PRIMARY KEY (room_id, pet_id, kind)
);

CREATE INDEX IF NOT EXISTS idx_pet_milestones_unnotified
  ON public.pet_milestones (room_id, achieved_at ASC)
  WHERE notified_at IS NULL;

-- Safe honest backfill for existing rooms (never re-locks adopted pets!)
INSERT INTO public.pet_pacing_state (room_id, last_adoption_at, total_adopted)
SELECT
  r.id,
  CASE
    WHEN r.pending_starter_naming THEN NULL
    ELSE (SELECT MAX(rp.unlocked_at) FROM public.room_pets rp WHERE rp.room_id = r.id AND rp.unlocked_at IS NOT NULL)
  END,
  COALESCE((SELECT count(*)::integer FROM public.room_pets rp WHERE rp.room_id = r.id AND rp.unlocked_at IS NOT NULL), 0)
FROM public.rooms r
ON CONFLICT (room_id) DO NOTHING;

INSERT INTO public.pet_pacing_counters (room_id, daily_cn_recipes, fusion_recipes)
SELECT
  r.id,
  COALESCE((
    SELECT array_agg(ru.recipe_id ORDER BY ru.recipe_id)
    FROM public.recipe_unlocks ru
    WHERE ru.room_id = r.id AND ru.recipe_id IN ('d01','d02','d03','d04')
  ), ARRAY[]::text[]),
  COALESCE((
    SELECT array_agg(ru.recipe_id ORDER BY ru.recipe_id)
    FROM public.recipe_unlocks ru
    WHERE ru.room_id = r.id AND ru.recipe_id IN ('d09','d10','d11','d12','d13','d14','d15','d16')
  ), ARRAY[]::text[])
FROM public.rooms r
ON CONFLICT (room_id) DO NOTHING;
