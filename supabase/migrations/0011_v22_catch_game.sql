-- ============================================================================
-- 晨暮小家 · Casa Mañana — Migration 0011: V2.2 Catch Game & Replay Authority
-- ============================================================================
-- Formal incremental migration on top of 0001..0010.
-- Enforces server-issued seeds, replay input storage, and strict CHECK
-- preventing unverified runs from ever receiving permanent rewards.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.game_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  player_key text NOT NULL CHECK (player_key IN ('cn', 'cl')),
  challenge_id uuid NULL,
  seed bigint NOT NULL,
  rules_version text NOT NULL DEFAULT 'v22-catch-1',
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'abandoned')),
  authority_status text NOT NULL DEFAULT 'unverified' CHECK (authority_status IN ('unverified', 'verified', 'rejected')),
  score integer NULL CHECK (score IS NULL OR (score >= 0 AND score <= 5000)),
  verified_score integer NULL CHECK (verified_score IS NULL OR (verified_score >= 0 AND verified_score <= 5000)),
  max_combo integer NULL CHECK (max_combo IS NULL OR max_combo >= 0),
  caught_count integer NULL CHECK (caught_count IS NULL OR caught_count >= 0),
  missed_count integer NULL CHECK (missed_count IS NULL OR missed_count >= 0),
  duration_ms integer NULL CHECK (duration_ms IS NULL OR (duration_ms >= 0 AND duration_ms <= 600000)),
  replay_inputs jsonb NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz NULL,
  verified_at timestamptz NULL,
  verified_by text NULL,
  verification_reason text NULL,
  star_awarded boolean NOT NULL DEFAULT false,
  permanent_reward_granted boolean NOT NULL DEFAULT false,
  CHECK (authority_status = 'verified' OR permanent_reward_granted = false)
);

CREATE INDEX IF NOT EXISTS idx_game_runs_room_player_finished
  ON public.game_runs (room_id, player_key, finished_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_game_runs_authority_pending
  ON public.game_runs (authority_status, finished_at DESC)
  WHERE status = 'submitted' AND authority_status = 'unverified';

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
