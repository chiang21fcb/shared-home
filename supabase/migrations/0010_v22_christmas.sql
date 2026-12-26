-- ============================================================================
-- 晨暮小家 · Casa Mañana — Migration 0010: V2.2 Christmas Season (`christmas_01`)
-- ============================================================================
-- Formal incremental migration on top of 0001..0009.
-- Strictly additive & idempotent. Unopened secret gifts & unread stocking
-- contents live in separate private tables with zero broad SELECT (RLS in 0014).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.event_seasons (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL CHECK (season_id IN ('christmas_01')),
  started_at timestamptz NULL,
  started_by text NULL CHECK (started_by IS NULL OR started_by IN ('cn', 'cl')),
  ends_at timestamptz NULL,
  cartridge_unlocked boolean NOT NULL DEFAULT false,
  visual_enabled_cn boolean NOT NULL DEFAULT true,
  visual_enabled_cl boolean NOT NULL DEFAULT true,
  dual_star_shimmer_at timestamptz NULL,
  dual_star_shimmer_count integer NOT NULL DEFAULT 0 CHECK (dual_star_shimmer_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, season_id),
  CHECK (
    (started_at IS NULL AND ends_at IS NULL)
    OR (started_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at > started_at)
  )
);

CREATE TABLE IF NOT EXISTS public.tree_state (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL,
  earned_stars integer NOT NULL DEFAULT 0 CHECK (earned_stars BETWEEN 0 AND 20),
  hung_stars integer NOT NULL DEFAULT 0 CHECK (hung_stars BETWEEN 0 AND 20),
  stage smallint NOT NULL DEFAULT 1 CHECK (stage BETWEEN 1 AND 5),
  lit_at timestamptz NULL,
  lit_by text NULL CHECK (lit_by IS NULL OR lit_by IN ('cn', 'cl')),
  lit_together boolean NOT NULL DEFAULT false,
  lighting_mode text NOT NULL DEFAULT 'none' CHECK (lighting_mode IN ('none', 'left_for_partner', 'waiting_both')),
  waiting_by text NULL CHECK (waiting_by IS NULL OR waiting_by IN ('cn', 'cl')),
  waiting_since timestamptz NULL,
  left_for_seat text NULL CHECK (left_for_seat IS NULL OR left_for_seat IN ('cn', 'cl')),
  last_replay_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, season_id),
  FOREIGN KEY (room_id, season_id) REFERENCES public.event_seasons(room_id, season_id) ON DELETE CASCADE,
  CHECK (hung_stars <= earned_stars),
  CHECK ((stage = 5) = (lit_at IS NOT NULL)),
  CHECK (lit_at IS NULL OR hung_stars = 20)
);

CREATE TABLE IF NOT EXISTS public.star_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL,
  source_key text NOT NULL,
  kind text NOT NULL CHECK (kind IN (
    'join', 'pat', 'cook', 'leave_meal', 'fest_cook', 'catch_run', 'gift_send', 'gift_receive'
  )),
  seat_player_key text NOT NULL CHECK (seat_player_key IN ('cn', 'cl')),
  amount integer NOT NULL CHECK (amount BETWEEN 1 AND 3),
  day_key text NULL,
  instance_id text NULL,
  awarded_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (room_id, season_id) REFERENCES public.event_seasons(room_id, season_id) ON DELETE CASCADE,
  UNIQUE (room_id, season_id, source_key)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_star_ledger_unique_instance
  ON public.star_ledger (room_id, season_id, instance_id)
  WHERE instance_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_star_ledger_room_season
  ON public.star_ledger (room_id, season_id, awarded_at ASC);

-- Secret Gifts: owner-only drafts, public metadata, and isolated private table
CREATE TABLE IF NOT EXISTS public.secret_gift_drafts (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL,
  owner_player_key text NOT NULL CHECK (owner_player_key IN ('cn', 'cl')),
  gift_type text NOT NULL CHECK (gift_type IN (
    'gift_bear', 'gift_globe', 'gift_mug', 'gift_musicbox', 'gift_house', 'gift_starlight'
  )),
  wrap_id text NOT NULL CHECK (wrap_id IN ('wrap_ruby', 'wrap_ice', 'wrap_mint', 'wrap_cookie')),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 800),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, season_id, owner_player_key),
  FOREIGN KEY (room_id, season_id) REFERENCES public.event_seasons(room_id, season_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.secret_gifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL,
  sender_player_key text NOT NULL CHECK (sender_player_key IN ('cn', 'cl')),
  recipient_player_key text NOT NULL CHECK (recipient_player_key IN ('cn', 'cl')),
  wrap_id text NOT NULL CHECK (wrap_id IN ('wrap_ruby', 'wrap_ice', 'wrap_mint', 'wrap_cookie')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  opened_at timestamptz NULL,
  opened_by text NULL CHECK (opened_by IS NULL OR opened_by IN ('cn', 'cl')),
  placed_at timestamptz NULL,
  reply_stamp_id text NULL CHECK (reply_stamp_id IS NULL OR reply_stamp_id IN (
    'fest_stamp_pine', 'fest_stamp_cheers', 'fest_stamp_spark', 'fest_stamp_sock'
  )),
  reply_note text NOT NULL DEFAULT '' CHECK (char_length(reply_note) <= 800),
  replied_at timestamptz NULL,
  revealed_gift_type text NULL CHECK (revealed_gift_type IS NULL OR revealed_gift_type IN (
    'gift_bear', 'gift_globe', 'gift_mug', 'gift_musicbox', 'gift_house', 'gift_starlight'
  )),
  revealed_note text NULL CHECK (revealed_note IS NULL OR char_length(revealed_note) <= 800),
  FOREIGN KEY (room_id, season_id) REFERENCES public.event_seasons(room_id, season_id) ON DELETE CASCADE,
  UNIQUE (room_id, season_id, sender_player_key),
  CHECK (sender_player_key <> recipient_player_key),
  CHECK (
    (opened_at IS NULL AND opened_by IS NULL AND revealed_gift_type IS NULL AND revealed_note IS NULL)
    OR
    (opened_at IS NOT NULL AND opened_by IS NOT NULL AND revealed_gift_type IS NOT NULL AND revealed_note IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_secret_gifts_room_recipient
  ON public.secret_gifts (room_id, season_id, recipient_player_key);

CREATE TABLE IF NOT EXISTS public.secret_gift_private (
  gift_id uuid PRIMARY KEY REFERENCES public.secret_gifts(id) ON DELETE CASCADE,
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  gift_type text NOT NULL CHECK (gift_type IN (
    'gift_bear', 'gift_globe', 'gift_mug', 'gift_musicbox', 'gift_house', 'gift_starlight'
  )),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 800),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_secret_gift_private_room
  ON public.secret_gift_private (room_id);

-- Stockings: backlog queue + isolated private payload + daily guards
CREATE TABLE IF NOT EXISTS public.stocking_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL,
  recipient_player_key text NOT NULL CHECK (recipient_player_key IN ('cn', 'cl')),
  sender_player_key text NOT NULL CHECK (sender_player_key IN ('cn', 'cl', 'pet_egg')),
  payload_kind text NOT NULL CHECK (payload_kind IN ('sample', 'ingredient', 'festive_dish', 'pet_egg')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz NULL,
  claimed_by text NULL CHECK (claimed_by IS NULL OR claimed_by IN ('cn', 'cl')),
  egg_day_key text NULL,
  revealed_sample_kind text NULL,
  revealed_ingredient_id text NULL,
  revealed_festive_dish_id uuid NULL,
  revealed_festive_recipe_id text NULL,
  revealed_pet_egg_pet_id text NULL,
  revealed_message text NULL CHECK (revealed_message IS NULL OR char_length(revealed_message) <= 480),
  FOREIGN KEY (room_id, season_id) REFERENCES public.event_seasons(room_id, season_id) ON DELETE CASCADE,
  CHECK (sender_player_key = 'pet_egg' OR sender_player_key <> recipient_player_key)
);

CREATE INDEX IF NOT EXISTS idx_stocking_items_recipient_unclaimed
  ON public.stocking_items (room_id, season_id, recipient_player_key, sent_at ASC)
  WHERE claimed_at IS NULL;

CREATE TABLE IF NOT EXISTS public.stocking_item_private (
  item_id uuid PRIMARY KEY REFERENCES public.stocking_items(id) ON DELETE CASCADE,
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  sample_kind text NULL CHECK (sample_kind IS NULL OR sample_kind IN (
    'candy', 'cookie', 'cocoa', 'sticker', 'note', 'star_ornament'
  )),
  ingredient_id text NULL,
  festive_dish_id uuid NULL,
  festive_recipe_id text NULL,
  pet_egg_pet_id text NULL,
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 480),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.stocking_send_daily (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL,
  sender_player_key text NOT NULL CHECK (sender_player_key IN ('cn', 'cl')),
  local_day_key text NOT NULL,
  stocking_item_id uuid NOT NULL REFERENCES public.stocking_items(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, season_id, sender_player_key, local_day_key)
);

CREATE TABLE IF NOT EXISTS public.stocking_pet_egg_claims (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL,
  recipient_player_key text NOT NULL CHECK (recipient_player_key IN ('cn', 'cl')),
  room_day_key text NOT NULL,
  pet_id text NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, season_id, recipient_player_key, room_day_key)
);

-- Festive Kitchen (Pantry, X01..X05 Per-Instance Dishes, X06 Dual Dinner)
CREATE TABLE IF NOT EXISTS public.festive_pantry (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL,
  material_stock integer NOT NULL DEFAULT 0 CHECK (material_stock >= 0),
  starter_claimed_cn boolean NOT NULL DEFAULT false,
  starter_claimed_cl boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, season_id),
  FOREIGN KEY (room_id, season_id) REFERENCES public.event_seasons(room_id, season_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.festive_daily_pack_claims (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL,
  seat_player_key text NOT NULL CHECK (seat_player_key IN ('cn', 'cl')),
  local_day_key text NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, season_id, seat_player_key, local_day_key)
);

CREATE TABLE IF NOT EXISTS public.festive_recipe_unlocks (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL,
  recipe_id text NOT NULL CHECK (recipe_id IN ('x01', 'x02', 'x03', 'x04', 'x05', 'x06')),
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  unlocked_by text NOT NULL CHECK (unlocked_by IN ('cn', 'cl')),
  cook_count integer NOT NULL DEFAULT 1 CHECK (cook_count >= 1),
  PRIMARY KEY (room_id, season_id, recipe_id),
  FOREIGN KEY (room_id, season_id) REFERENCES public.event_seasons(room_id, season_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.festive_meals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL,
  recipe_id text NOT NULL CHECK (recipe_id IN ('x01', 'x02', 'x03', 'x04', 'x05')),
  cooked_by text NOT NULL CHECK (cooked_by IN ('cn', 'cl')),
  cooked_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'available' CHECK (status IN (
    'available', 'left_for_partner', 'gifted_stocking', 'served_mug', 'consumed'
  )),
  target_seat text NULL CHECK (target_seat IS NULL OR target_seat IN ('cn', 'cl')),
  consumed_at timestamptz NULL,
  consumed_by text NULL CHECK (consumed_by IS NULL OR consumed_by IN ('cn', 'cl')),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 320),
  FOREIGN KEY (room_id, season_id) REFERENCES public.event_seasons(room_id, season_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_festive_meals_room_status
  ON public.festive_meals (room_id, season_id, status);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_mug_drink_source_dish'
  ) THEN
    ALTER TABLE public.mug_drink_slots
      ADD CONSTRAINT fk_mug_drink_source_dish
      FOREIGN KEY (source_dish_instance_id) REFERENCES public.festive_meals(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.festive_dinner (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL,
  main_prepared_by text NULL CHECK (main_prepared_by IS NULL OR main_prepared_by IN ('cn', 'cl')),
  main_prepared_at timestamptz NULL,
  main_used_free_supply boolean NOT NULL DEFAULT false,
  dessert_prepared_by text NULL CHECK (dessert_prepared_by IS NULL OR dessert_prepared_by IN ('cn', 'cl')),
  dessert_prepared_at timestamptz NULL,
  dessert_used_free_supply boolean NOT NULL DEFAULT false,
  ready_at timestamptz NULL,
  enjoyed_by_cn_at timestamptz NULL,
  enjoyed_by_cl_at timestamptz NULL,
  completed_at timestamptz NULL,
  UNIQUE (room_id, season_id),
  FOREIGN KEY (room_id, season_id) REFERENCES public.event_seasons(room_id, season_id) ON DELETE CASCADE,
  CHECK (
    main_prepared_by IS NULL OR dessert_prepared_by IS NULL
    OR main_prepared_by <> dessert_prepared_by
  )
);

-- Album (8 Permanent Memories) & Owner-Only Santa Notes
CREATE TABLE IF NOT EXISTS public.album_unlocks (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL,
  memory_id text NOT NULL CHECK (memory_id IN (
    'memory_g01', 'memory_c02', 'memory_g05', 'memory_g04',
    'memory_c05', 'memory_family', 'memory_light', 'memory_feast'
  )),
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  trigger_seat text NOT NULL CHECK (trigger_seat IN ('cn', 'cl')),
  story jsonb NOT NULL,
  visitor_pet_id text NULL,
  stamp_cn text NULL CHECK (stamp_cn IS NULL OR stamp_cn IN (
    'fest_stamp_pine', 'fest_stamp_cheers', 'fest_stamp_spark', 'fest_stamp_sock'
  )),
  stamp_cl text NULL CHECK (stamp_cl IS NULL OR stamp_cl IN (
    'fest_stamp_pine', 'fest_stamp_cheers', 'fest_stamp_spark', 'fest_stamp_sock'
  )),
  PRIMARY KEY (room_id, season_id, memory_id),
  FOREIGN KEY (room_id, season_id) REFERENCES public.event_seasons(room_id, season_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.santa_notes (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL,
  seat_player_key text NOT NULL CHECK (seat_player_key IN ('cn', 'cl')),
  local_date text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz NULL,
  message jsonb NOT NULL,
  PRIMARY KEY (room_id, season_id, seat_player_key),
  FOREIGN KEY (room_id, season_id) REFERENCES public.event_seasons(room_id, season_id) ON DELETE CASCADE
);

-- Safe additive initialization for existing rooms
INSERT INTO public.event_seasons (room_id, season_id) SELECT id, 'christmas_01' FROM public.rooms ON CONFLICT (room_id, season_id) DO NOTHING;
INSERT INTO public.tree_state (room_id, season_id) SELECT id, 'christmas_01' FROM public.rooms ON CONFLICT (room_id, season_id) DO NOTHING;
INSERT INTO public.festive_pantry (room_id, season_id) SELECT id, 'christmas_01' FROM public.rooms ON CONFLICT (room_id, season_id) DO NOTHING;
