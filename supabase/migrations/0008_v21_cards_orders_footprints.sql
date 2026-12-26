-- ============================================================================
-- 晨暮小家 · Casa Mañana — Migration 0008: V2.1 Cards, Orders & Footprints
-- ============================================================================
-- Formal incremental migration on top of 0001..0007.
-- Adds:
--   * `series_state`, `card_packs`, isolated `card_pack_private`,
--     `series_cards`, `series_card_reviews` (zero retired `worn_accessories`!)
--   * `meal_orders` + `cooking_jobs.order_id`
--   * `footprints` + `garden_state.last_care_footprint_id` FK
--   * `timeline_stamps`
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Antipode-1 Series, Packs, PRIVATE Unopened Pack Contents & Reviews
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

CREATE UNIQUE INDEX IF NOT EXISTS idx_card_packs_one_welcome_per_seat
  ON public.card_packs (room_id, series_id, original_recipient_player_key)
  WHERE kind = 'welcome';

CREATE INDEX IF NOT EXISTS idx_card_packs_room_unopened
  ON public.card_packs (room_id, recipient_player_key, location)
  WHERE status = 'unopened';

-- Strictly private table: holds reserved card_id & +1 hidden note before opening
CREATE TABLE IF NOT EXISTS public.card_pack_private (
  pack_id uuid PRIMARY KEY REFERENCES public.card_packs(id) ON DELETE CASCADE,
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  card_id text NOT NULL,
  gift_note text NULL CHECK (gift_note IS NULL OR char_length(gift_note) <= 160),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_card_pack_private_room
  ON public.card_pack_private (room_id);

-- Ownership & reservation ledger (direct client SELECT revoked in 0014)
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
  text text NOT NULL CHECK (char_length(text) <= 80),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, series_id, card_id, author_player_key)
);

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

CREATE UNIQUE INDEX IF NOT EXISTS idx_meal_orders_one_active_per_seat
  ON public.meal_orders (room_id, ordered_by)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_meal_orders_room_status
  ON public.meal_orders (room_id, status, updated_at DESC);

ALTER TABLE public.cooking_jobs
  ADD COLUMN IF NOT EXISTS order_id uuid NULL REFERENCES public.meal_orders(id) ON DELETE SET NULL;

-- ----------------------------------------------------------------------------
-- 3. Footprints (48h Dual-Track Timeline) & Reply Stamps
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
  group_id text NOT NULL,
  object_id text NULL,
  source_event_id uuid NULL REFERENCES public.room_events(id) ON DELETE SET NULL,
  related_footprint_id uuid NULL REFERENCES public.footprints(id) ON DELETE SET NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_footprints_room_at
  ON public.footprints (room_id, at DESC);

CREATE INDEX IF NOT EXISTS idx_footprints_room_group
  ON public.footprints (room_id, seat_player_key, group_id);

CREATE INDEX IF NOT EXISTS idx_footprints_room_object
  ON public.footprints (room_id, object_id)
  WHERE object_id IS NOT NULL;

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
  card_key text NOT NULL,
  recipient_player_key text NOT NULL CHECK (recipient_player_key IN ('cn', 'cl')),
  stamped_by_player_key text NOT NULL CHECK (stamped_by_player_key IN ('cn', 'cl')),
  stamp_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, card_key),
  CHECK (recipient_player_key <> stamped_by_player_key)
);

-- Safe additive initialization for existing rooms
INSERT INTO public.series_state (room_id, series_id)
SELECT id, 'antipode-1' FROM public.rooms
ON CONFLICT (room_id, series_id) DO NOTHING;

-- Seed 16 canonical V2.2 series cards for any existing room missing them
INSERT INTO public.series_cards (room_id, series_id, card_id)
SELECT r.id, 'antipode-1', c.card_id
FROM public.rooms r
CROSS JOIN (VALUES
  ('home_moon_lamp'), ('home_mug_pair'), ('home_andes_globe'),
  ('home_golden_plush'), ('home_cookie_jar'), ('home_handheld'),
  ('card_s1_post_bund_dawn'), ('card_s1_post_andes_dusk'),
  ('card_s1_post_jacaranda'), ('card_s1_post_osmanthus'),
  ('card_s1_post_antipode_moon'), ('card_s1_post_midnight_steam'),
  ('card_s1_decor_vinyl'), ('card_s1_decor_fairy_lights'),
  ('card_s1_decor_corkboard'), ('card_s1_decor_andes_rug')
) AS c(card_id)
ON CONFLICT (room_id, series_id, card_id) DO NOTHING;
