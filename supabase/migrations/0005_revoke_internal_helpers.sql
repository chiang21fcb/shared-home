-- ============================================================================
-- 我们的小家 · Nuestro Hogar — Migration 0005: Hardening Internal Helper Grants
-- ============================================================================
-- Explicitly revokes EXECUTE from PUBLIC, anon, and authenticated on ALL 15
-- internal `_sh_*` helper functions (countering Supabase's default public schema
-- function execute grants to anon & authenticated roles).

REVOKE ALL ON FUNCTION public._sh_hash_token(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_partner(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_local_basket_date(text, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_local_season(text, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_recipe_meta(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_pet_keepsake_meta(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_resolve_actor() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_append_event(uuid, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_grant_milestone(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_unlock_pet_if_locked(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_evaluate_pet_unlocks(uuid, text, text, text, boolean, boolean, boolean, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_ensure_baskets(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_sync_world_for_now(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_check_and_complete_rescue(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._sh_build_snapshot(uuid) FROM PUBLIC, anon, authenticated;
