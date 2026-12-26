-- ============================================================================
-- 晨暮小家 · Casa Mañana V2.2 — FUTURE DRAFT 0002: V2.2 Domain Tables
-- ============================================================================
-- STATUS: STATIC REVIEW DRAFT ONLY — NOT EXECUTED, NEVER AUTO-RUN.
-- LOCATION: supabase/drafts/v22/ (intentionally outside supabase/migrations/).
--
-- PURPOSE:
--   Creates the V2.2 1F home goods, Christmas season (`christmas_01`), and
--   Scheme B Catch Game (`catch_cartridge`) tables on top of V1 (`0001..0006`)
--   and V2.1 prereq draft (`0001_prereq_v21_tables.sql`).
--
-- SECURITY & DATA INVARIANTS:
--   - NO `worn_accessories` table (removed in V2.2).
--   - Private unopened contents live in separate tables (`secret_gift_private`,
--     `stocking_item_private`, `card_pack_private`) with zero broad SELECT.
--   - Sender drafts live in `secret_gift_drafts` with owner-only isolation.
--   - All numeric stocks/counts enforce non-negative CHECK constraints.
--   - Unique source/claim constraints prevent duplicate rewards & double claims.
--   - All room-scoped tables reference `public.rooms(id) ON DELETE CASCADE`.
--   - Zero plaintext tokens, zero hardcoded room IDs, zero destructive resets.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Legacy V2.1 -> V2.2 Card ID Replacement Reference (REVIEW-ONLY, GUARDED)
-- ----------------------------------------------------------------------------
-- Canonical mapping (matches src/data/v22/assetsManifest.json legacyToGoods):
--   acc_straw_hat    -> home_moon_lamp     (CN welcome pack, common)
--   acc_sunglasses   -> home_mug_pair      (CL welcome pack, common)
--   acc_matcha_scarf -> home_andes_globe   (common)
--   acc_red_bow      -> home_golden_plush  (common)
--   acc_chef_hat     -> home_cookie_jar    (common)
--   acc_star_beret   -> home_handheld      (sparkle / foil)
--
-- NOTE: If upgrading a room that already holds V2.1 `acc_*` rows in
-- `series_cards`, `card_packs.revealed_card_id`, `card_pack_private.card_id`,
-- or `room_events`/`footprints`, run a pre-flight conflict check ensuring no
-- room holds BOTH an `acc_*` row AND its mapped `home_*` target simultaneously;
-- abort & report conflict rather than silently overwriting ownership timestamps.
-- Existing welcome/stamp packs are NEVER re-issued during replacement.
-- Permanent `good_instances` rows should be seeded for each owned `home_*` or
-- `card_s1_decor_*` card when cutting over a room to schema_version = 3.

-- ----------------------------------------------------------------------------
-- 1. V2.2 Home Goods & Decor
-- ----------------------------------------------------------------------------

-- Owned placeable home goods & decor instances (replaces retired accessories)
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

-- Fixed 1F placement slots with optimistic concurrency `slot_version`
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

-- One good instance may occupy at most ONE slot per room at a time
CREATE UNIQUE INDEX IF NOT EXISTS idx_room_slots_unique_good_per_room
  ON public.room_slots (room_id, good_id)
  WHERE good_id IS NOT NULL;

-- Unified lightweight delivery inbox index (never carries unopened gift/card/stocking bodies!)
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
  summary_code text NOT NULL DEFAULT 'pending', -- safe non-secret UI hint only
  created_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz NULL,
  claimed_by text NULL CHECK (claimed_by IS NULL OR claimed_by IN ('cn', 'cl')),
  UNIQUE (room_id, ref_table, ref_id)
);

CREATE INDEX IF NOT EXISTS idx_delivery_items_recipient_unclaimed
  ON public.delivery_items (room_id, recipient_player_key, created_at DESC)
  WHERE claimed_at IS NULL;

-- Moon lamp shared state (off/on, goodnight note & morning reply)
CREATE TABLE IF NOT EXISTS public.moon_lamp_state (
  room_id uuid PRIMARY KEY REFERENCES public.rooms(id) ON DELETE CASCADE,
  is_on boolean NOT NULL DEFAULT false,
  updated_by text NULL CHECK (updated_by IS NULL OR updated_by IN ('cn', 'cl')),
  updated_at timestamptz NULL,
  -- 80 visible graphemes enforced in RPC; 320 codepoints accommodates emoji ZWJ sequences
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 320),
  note_author text NULL CHECK (note_author IS NULL OR note_author IN ('cn', 'cl')),
  note_at timestamptz NULL,
  reply text NOT NULL DEFAULT '' CHECK (char_length(reply) <= 320),
  reply_author text NULL CHECK (reply_author IS NULL OR reply_author IN ('cn', 'cl')),
  reply_at timestamptz NULL,
  reply_stamp_id text NULL
);

-- Shared cookie jar state (0..12 cookies, never spoils, 2 ingredients -> 4 baked)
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

-- Bilateral independent mug pair slots (does NOT occupy normal meal cloches)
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
  source_dish_instance_id uuid NULL, -- FK wired after festive_meals table below
  -- 60 visible graphemes enforced in RPC; 240 codepoints safety cap
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 240),
  sent_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz NULL,
  reply_stamp_id text NULL,
  CHECK (sent_by_player_key <> recipient_player_key)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_mug_drink_one_active_per_recipient
  ON public.mug_drink_slots (room_id, recipient_player_key)
  WHERE claimed_at IS NULL;

-- Home goods minor interaction states (globe, plush, decor controls, corkboard pins)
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

-- Snow (CN->CL) & Jacaranda petal (CL->CN) weather effects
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

-- ----------------------------------------------------------------------------
-- 2. Christmas Season (`christmas_01`) Core & Tree Progression
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.event_seasons (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL CHECK (season_id IN ('christmas_01')),
  started_at timestamptz NULL,
  started_by text NULL CHECK (started_by IS NULL OR started_by IN ('cn', 'cl')),
  ends_at timestamptz NULL, -- started_at + interval '14 days' (active: started_at <= now() < ends_at)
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

-- Unique source-keyed ledger preventing duplicate star awards across retries or double sources
CREATE TABLE IF NOT EXISTS public.star_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL,
  source_key text NOT NULL, -- e.g. star:christmas_01:cook:cn:2026-12-25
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

-- Prevents one object/dish instance from crediting two different star kinds (e.g. fest_cook + cook)
CREATE UNIQUE INDEX IF NOT EXISTS idx_star_ledger_unique_instance
  ON public.star_ledger (room_id, season_id, instance_id)
  WHERE instance_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_star_ledger_room_season
  ON public.star_ledger (room_id, season_id, awarded_at ASC);

-- ----------------------------------------------------------------------------
-- 3. Secret Gifts (Public Metadata vs. STRICTLY PRIVATE Unopened Contents)
-- ----------------------------------------------------------------------------

-- Sender-only draft table (never visible to partner!)
CREATE TABLE IF NOT EXISTS public.secret_gift_drafts (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL,
  owner_player_key text NOT NULL CHECK (owner_player_key IN ('cn', 'cl')),
  gift_type text NOT NULL CHECK (gift_type IN (
    'gift_bear', 'gift_globe', 'gift_mug', 'gift_musicbox', 'gift_house', 'gift_starlight'
  )),
  wrap_id text NOT NULL CHECK (wrap_id IN ('wrap_ruby', 'wrap_ice', 'wrap_mint', 'wrap_cookie')),
  -- 200 visible graphemes enforced in RPC; 800 codepoints accommodates emoji ZWJ sequences
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 800),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, season_id, owner_player_key),
  FOREIGN KEY (room_id, season_id) REFERENCES public.event_seasons(room_id, season_id) ON DELETE CASCADE
);

-- Shared public gift metadata (NEVER stores unopened gift_type or note!)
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
  -- Strictly NULL while unopened; populated atomically inside rpc_open_secret_gift!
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

-- STRICTLY ISOLATED PRIVATE TABLE: unopened gift type & letter body.
-- Zero broad member SELECT policy! Zero inclusion in shared snapshot or Realtime!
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

-- ----------------------------------------------------------------------------
-- 4. Stockings (Backlog Queue + PRIVATE Unread Contents + Daily Pet Egg)
-- ----------------------------------------------------------------------------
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
  -- Revealed strictly upon claim (NULL while unclaimed!)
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

-- STRICTLY ISOLATED PRIVATE TABLE: holds stocking contents/note until recipient claims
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

-- One partner stocking send per seat per local 06:00 day
CREATE TABLE IF NOT EXISTS public.stocking_send_daily (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL,
  sender_player_key text NOT NULL CHECK (sender_player_key IN ('cn', 'cl')),
  local_day_key text NOT NULL,
  stocking_item_id uuid NOT NULL REFERENCES public.stocking_items(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, season_id, sender_player_key, local_day_key)
);

-- Deterministic once-per-room-day pet egg claim guard
CREATE TABLE IF NOT EXISTS public.stocking_pet_egg_claims (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  season_id text NOT NULL,
  recipient_player_key text NOT NULL CHECK (recipient_player_key IN ('cn', 'cl')),
  room_day_key text NOT NULL,
  pet_id text NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, season_id, recipient_player_key, room_day_key)
);

-- ----------------------------------------------------------------------------
-- 5. Festive Kitchen (Pantry, X01..X05 Per-Instance Dishes, X06 Dual Dinner)
-- ----------------------------------------------------------------------------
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

-- Single-instance crafted dishes (X01..X05): consumed/gifted strictly ONCE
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

-- Wire mug_drink_slots.source_dish_instance_id FK once festive_meals exists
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

-- X06 Dual-hemisphere Christmas dinner (independent from normal relayPot & leftMeals)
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
  -- Two distinct seats prepare main and dessert/drink
  CHECK (
    main_prepared_by IS NULL OR dessert_prepared_by IS NULL
    OR main_prepared_by <> dessert_prepared_by
  )
);

-- ----------------------------------------------------------------------------
-- 6. Memory Album (8 Permanent Memories) & Santa Notes
-- ----------------------------------------------------------------------------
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
  visitor_pet_id text NULL, -- display only; NEVER unlocks normal pets!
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

-- ----------------------------------------------------------------------------
-- 7. Scheme B Catch Game Runs & Same-Seed Challenges
-- ----------------------------------------------------------------------------
-- CRITICAL AUTHORITY NOTE:
--   * Seed & started_at are issued strictly by the server (`rpc_start_catch_run`).
--   * Until a deterministic server-side replay verifier exists, every submitted
--     run is flagged `authority_status = 'unverified'` and MUST NOT grant
--     permanent rewards, currencies, or collectible unlocks.
CREATE TABLE IF NOT EXISTS public.game_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  player_key text NOT NULL CHECK (player_key IN ('cn', 'cl')),
  challenge_id uuid NULL, -- FK wired after game_challenges below
  seed bigint NOT NULL,
  rules_version text NOT NULL DEFAULT 'v22-catch-1',
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'abandoned')),
  authority_status text NOT NULL DEFAULT 'unverified' CHECK (authority_status IN ('unverified', 'verified', 'rejected')),
  score integer NULL CHECK (score IS NULL OR (score >= 0 AND score <= 5000)),
  max_combo integer NULL CHECK (max_combo IS NULL OR max_combo >= 0),
  caught_count integer NULL CHECK (caught_count IS NULL OR caught_count >= 0),
  missed_count integer NULL CHECK (missed_count IS NULL OR missed_count >= 0),
  duration_ms integer NULL CHECK (duration_ms IS NULL OR (duration_ms >= 0 AND duration_ms <= 600000)),
  replay_inputs jsonb NULL, -- capped in RPC for future deterministic replay verification
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz NULL,
  star_awarded boolean NOT NULL DEFAULT false,
  -- Hard safety invariant: unverified scores can never trigger permanent reward flags
  permanent_reward_granted boolean NOT NULL DEFAULT false,
  CHECK (authority_status = 'verified' OR permanent_reward_granted = false)
);

CREATE INDEX IF NOT EXISTS idx_game_runs_room_player_finished
  ON public.game_runs (room_id, player_key, finished_at DESC NULLS LAST);

CREATE TABLE IF NOT EXISTS public.game_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  source_run_id uuid NOT NULL REFERENCES public.game_runs(id) ON DELETE CASCADE,
  challenger_seat text NOT NULL CHECK (challenger_seat IN ('cn', 'cl')),
  target_seat text NOT NULL CHECK (target_seat IN ('cn', 'cl')),
  seed bigint NOT NULL,
  rules_version text NOT NULL,
  origin_score integer NOT NULL CHECK (origin_score >= 0 AND origin_score <= 5000),
  origin_max_combo integer NOT NULL CHECK (origin_max_combo >= 0),
  origin_authority_status text NOT NULL DEFAULT 'unverified'
    CHECK (origin_authority_status IN ('unverified', 'verified', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- One formal response per challenge
  response_run_id uuid NULL REFERENCES public.game_runs(id) ON DELETE SET NULL,
  response_score integer NULL CHECK (response_score IS NULL OR (response_score >= 0 AND response_score <= 5000)),
  response_max_combo integer NULL CHECK (response_max_combo IS NULL OR response_max_combo >= 0),
  response_diff integer NULL,
  response_outcome text NULL CHECK (response_outcome IS NULL OR response_outcome IN ('win', 'loss', 'tie')),
  response_authority_status text NULL CHECK (response_authority_status IS NULL OR response_authority_status IN ('unverified', 'verified', 'rejected')),
  response_completed_at timestamptz NULL,
  response_completed_by text NULL CHECK (response_completed_by IS NULL OR response_completed_by IN ('cn', 'cl')),
  reply_stamp_id text NULL CHECK (reply_stamp_id IS NULL OR reply_stamp_id IN (
    'fest_stamp_pine', 'fest_stamp_cheers', 'fest_stamp_spark', 'fest_stamp_sock'
  )),
  UNIQUE (room_id, source_run_id),
  CHECK (challenger_seat <> target_seat)
);

CREATE INDEX IF NOT EXISTS idx_game_challenges_room_target
  ON public.game_challenges (room_id, target_seat, created_at DESC);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_game_runs_challenge'
  ) THEN
    ALTER TABLE public.game_runs
      ADD CONSTRAINT fk_game_runs_challenge
      FOREIGN KEY (challenge_id) REFERENCES public.game_challenges(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ============================================================================
-- ROLLBACK NOTES (Manual review only — DO NOT auto-execute)
-- ----------------------------------------------------------------------------
-- * All V2.2 tables are purely additive and separate from V1 tables.
-- * Incident rollback: revoke EXECUTE on `rpc_*_v22` / V2.2 RPCs and revert
--   frontend build to V1; zero V1 progress is affected.
-- * Staging cleanup (ONLY on disposable test projects, never production):
--   drop foreign keys `fk_game_runs_challenge`, `fk_mug_drink_source_dish`, then
--   drop V2.2 tables in reverse dependency order after exporting any desired data.
-- ============================================================================
