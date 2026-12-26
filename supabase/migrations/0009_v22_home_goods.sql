-- ============================================================================
-- 晨暮小家 · Casa Mañana — Migration 0009: V2.2 Home Goods & Decor
-- ============================================================================
-- Formal incremental migration on top of 0001..0008.
-- Strictly additive & idempotent. Zero `worn_accessories`, zero drops, zero resets.
-- Includes optimistic `slot_version` locking on `public.room_slots`.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.good_instances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  good_id text NOT NULL CHECK (good_id IN (
    'home_moon_lamp', 'home_mug_pair', 'home_andes_globe',
    'home_golden_plush', 'home_cookie_jar', 'home_handheld',
    'card_s1_decor_vinyl', 'card_s1_decor_fairy_lights',
    'card_s1_decor_corkboard', 'card_s1_decor_andes_rug'
  )),
  source_card_id text NOT NULL,
  source_pack_id uuid NULL REFERENCES public.card_packs(id) ON DELETE SET NULL,
  obtained_at timestamptz NOT NULL DEFAULT now(),
  obtained_by text NOT NULL CHECK (obtained_by IN ('cn', 'cl')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (room_id, good_id)
);

CREATE INDEX IF NOT EXISTS idx_good_instances_room
  ON public.good_instances (room_id);

CREATE TABLE IF NOT EXISTS public.room_slots (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  slot_id text NOT NULL CHECK (slot_id IN (
    'cabinet_top', 'sofa_side', 'table_side', 'kitchen_counter',
    'entry_console', 'window_upper', 'wall_left', 'wall_right'
  )),
  good_instance_id uuid NULL REFERENCES public.good_instances(id) ON DELETE SET NULL,
  good_id text NULL CHECK (good_id IS NULL OR good_id IN (
    'home_moon_lamp', 'home_mug_pair', 'home_andes_globe',
    'home_golden_plush', 'home_cookie_jar', 'home_handheld',
    'card_s1_decor_vinyl', 'card_s1_decor_fairy_lights',
    'card_s1_decor_corkboard', 'card_s1_decor_andes_rug'
  )),
  slot_version integer NOT NULL DEFAULT 0 CHECK (slot_version >= 0),
  placed_by text NULL CHECK (placed_by IS NULL OR placed_by IN ('cn', 'cl')),
  placed_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, slot_id),
  CHECK ((good_instance_id IS NULL) = (good_id IS NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_room_slots_unique_good_per_room
  ON public.room_slots (room_id, good_id)
  WHERE good_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.delivery_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN (
    'mug_drink', 'moon_note', 'secret_gift', 'stocking_item',
    'weather_effect', 'festive_dish', 'catch_challenge'
  )),
  sender_player_key text NULL CHECK (sender_player_key IS NULL OR sender_player_key IN ('cn', 'cl')),
  recipient_player_key text NOT NULL CHECK (recipient_player_key IN ('cn', 'cl')),
  ref_table text NOT NULL,
  ref_id uuid NOT NULL,
  summary_code text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz NULL,
  claimed_by text NULL CHECK (claimed_by IS NULL OR claimed_by IN ('cn', 'cl')),
  UNIQUE (room_id, ref_table, ref_id)
);

CREATE INDEX IF NOT EXISTS idx_delivery_items_recipient_unclaimed
  ON public.delivery_items (room_id, recipient_player_key, created_at DESC)
  WHERE claimed_at IS NULL;

CREATE TABLE IF NOT EXISTS public.moon_lamp_state (
  room_id uuid PRIMARY KEY REFERENCES public.rooms(id) ON DELETE CASCADE,
  is_on boolean NOT NULL DEFAULT false,
  updated_by text NULL CHECK (updated_by IS NULL OR updated_by IN ('cn', 'cl')),
  updated_at timestamptz NULL,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 320),
  note_author text NULL CHECK (note_author IS NULL OR note_author IN ('cn', 'cl')),
  note_at timestamptz NULL,
  reply text NOT NULL DEFAULT '' CHECK (char_length(reply) <= 320),
  reply_author text NULL CHECK (reply_author IS NULL OR reply_author IN ('cn', 'cl')),
  reply_at timestamptz NULL,
  reply_stamp_id text NULL
);

CREATE TABLE IF NOT EXISTS public.cookie_jar_state (
  room_id uuid PRIMARY KEY REFERENCES public.rooms(id) ON DELETE CASCADE,
  cookie_count integer NOT NULL DEFAULT 0 CHECK (cookie_count >= 0 AND cookie_count <= 12),
  total_baked integer NOT NULL DEFAULT 0 CHECK (total_baked >= 0),
  total_taken integer NOT NULL DEFAULT 0 CHECK (total_taken >= 0),
  last_baked_by text NULL CHECK (last_baked_by IS NULL OR last_baked_by IN ('cn', 'cl')),
  last_baked_at timestamptz NULL,
  last_taken_by text NULL CHECK (last_taken_by IS NULL OR last_taken_by IN ('cn', 'cl')),
  last_taken_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.mug_drink_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  recipient_player_key text NOT NULL CHECK (recipient_player_key IN ('cn', 'cl')),
  sent_by_player_key text NOT NULL CHECK (sent_by_player_key IN ('cn', 'cl')),
  drink_id text NOT NULL CHECK (drink_id IN (
    'hot_milk', 'hot_cocoa', 'coffee', 'matcha_latte', 'iced_berry_tea'
  )),
  visual_state text NOT NULL CHECK (visual_state IN ('hot', 'cold')),
  source text NOT NULL CHECK (source IN ('base', 'festive_dish')),
  source_dish_instance_id uuid NULL,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 240),
  sent_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz NULL,
  reply_stamp_id text NULL,
  CHECK (sent_by_player_key <> recipient_player_key)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_mug_drink_one_active_per_recipient
  ON public.mug_drink_slots (room_id, recipient_player_key)
  WHERE claimed_at IS NULL;

CREATE TABLE IF NOT EXISTS public.decor_controls_state (
  room_id uuid PRIMARY KEY REFERENCES public.rooms(id) ON DELETE CASCADE,
  snow_globe_last_shaken_at timestamptz NULL,
  snow_globe_last_shaken_by text NULL CHECK (snow_globe_last_shaken_by IS NULL OR snow_globe_last_shaken_by IN ('cn', 'cl')),
  snow_globe_shake_count integer NOT NULL DEFAULT 0 CHECK (snow_globe_shake_count >= 0),
  plush_hug_count integer NOT NULL DEFAULT 0 CHECK (plush_hug_count >= 0),
  plush_last_hugged_at timestamptz NULL,
  plush_last_hugged_by text NULL CHECK (plush_last_hugged_by IS NULL OR plush_last_hugged_by IN ('cn', 'cl')),
  plush_attracted_pet_id text NULL,
  plush_attracted_until timestamptz NULL,
  vinyl_playing boolean NOT NULL DEFAULT false,
  ambient_wind numeric(3,2) NOT NULL DEFAULT 0.35 CHECK (ambient_wind BETWEEN 0 AND 1),
  ambient_rain numeric(3,2) NOT NULL DEFAULT 0.35 CHECK (ambient_rain BETWEEN 0 AND 1),
  audio_muted boolean NOT NULL DEFAULT true,
  fairy_lights_on boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.corkboard_pins (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  card_id text NOT NULL,
  pinned_by text NOT NULL CHECK (pinned_by IN ('cn', 'cl')),
  pinned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, card_id)
);

CREATE TABLE IF NOT EXISTS public.snow_petal_effects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('snow', 'jacaranda_petals')),
  from_player_key text NOT NULL CHECK (from_player_key IN ('cn', 'cl')),
  to_player_key text NOT NULL CHECK (to_player_key IN ('cn', 'cl')),
  source text NOT NULL CHECK (source IN ('globe', 'drink', 'festival_hub')),
  created_at timestamptz NOT NULL DEFAULT now(),
  consumed_at timestamptz NULL,
  last_replay_at timestamptz NULL,
  CHECK (from_player_key <> to_player_key)
);

CREATE INDEX IF NOT EXISTS idx_snow_petal_effects_room_recipient
  ON public.snow_petal_effects (room_id, to_player_key, created_at DESC);

-- Safe additive initialization for existing rooms
INSERT INTO public.room_slots (room_id, slot_id)
SELECT r.id, s.slot_id
FROM public.rooms r
CROSS JOIN (VALUES
  ('cabinet_top'), ('sofa_side'), ('table_side'), ('kitchen_counter'),
  ('entry_console'), ('window_upper'), ('wall_left'), ('wall_right')
) AS s(slot_id)
ON CONFLICT (room_id, slot_id) DO NOTHING;

INSERT INTO public.moon_lamp_state (room_id) SELECT id FROM public.rooms ON CONFLICT (room_id) DO NOTHING;
INSERT INTO public.cookie_jar_state (room_id) SELECT id FROM public.rooms ON CONFLICT (room_id) DO NOTHING;
INSERT INTO public.decor_controls_state (room_id) SELECT id FROM public.rooms ON CONFLICT (room_id) DO NOTHING;
