import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  evaluateBackendCapabilities,
  isCloudWriteAllowed,
  V221_CLIENT_RPC_NAMES,
  V221_RPC_CONTRACT,
  V221_SERVICE_ONLY_RPC_NAMES,
  type RpcContractEntry,
} from '@/services/supabase/v221RpcContract';
import {
  sanitizeSnapshotForOfflineCache,
  V221_EXPECTED_SCHEMA_VERSION,
  V221_RPC_CONTRACT_VERSION,
  type CloudState,
} from '@/types/cloud';
import { createInitialRoomSnapshot } from '@/game/world/initialState';
import {
  extractInviteTokenFromUrl,
  getSupabaseConfigStatus,
  resetSupabaseClientForTests,
} from '@/services/supabase/supabaseClient';
import {
  CloudSyncError,
  parseVerifyCatchInvokeError,
  SupabaseGameRepository,
} from '@/services/supabase/supabaseGameRepository';
import { resolveGameRepository } from '@/stores/useGameStore';

describe('V2.2.1 cloud RPC contract invariants', () => {
  it('has unique RPC names and never accepts client-supplied actor/room/time parameters', () => {
    const names = V221_RPC_CONTRACT.map((e) => e.name);
    expect(new Set(names).size).toBe(names.length);

    const forbidden = new Set(['p_actor', 'p_room_id', 'p_now_ms', 'p_seat', 'p_player_id']);
    for (const entry of V221_RPC_CONTRACT) {
      if (entry.access === 'service_role_only') continue;
      for (const param of entry.params) {
        expect(forbidden.has(param), `${entry.name} must not accept ${param}`).toBe(false);
      }
    }
  });

  it('requires p_action_id on every mutating V2.1/V2.2/V2.2.1 client RPC (except parameterless clock-sync)', () => {
    const clockSyncAllowlist = new Set(['rpc_sync_pet_pacing']);
    for (const entry of V221_RPC_CONTRACT) {
      if (!entry.clientCallable || entry.kind !== 'write' || entry.minSchemaVersion < 4) continue;
      if (clockSyncAllowlist.has(entry.name)) {
        expect(entry.params).toEqual([]);
        continue;
      }
      expect(entry.idempotentActionId, `${entry.name} must be idempotent`).toBe(true);
      expect(entry.params, `${entry.name} must include p_action_id`).toContain('p_action_id');
    }
  });

  it('isolates service_finalize_catch_verification strictly to service_role_only', () => {
    expect(V221_SERVICE_ONLY_RPC_NAMES).toEqual(['service_finalize_catch_verification']);
    expect(V221_CLIENT_RPC_NAMES).not.toContain('service_finalize_catch_verification');
    expect(V221_CLIENT_RPC_NAMES).toContain('rpc_get_backend_capabilities');
    expect(V221_CLIENT_RPC_NAMES).toContain('rpc_get_room_snapshot_v221');
    expect(V221_CLIENT_RPC_NAMES).toContain('rpc_claim_starter_naming');
    expect(V221_CLIENT_RPC_NAMES).toContain('rpc_interact_visitor');
    expect(V221_CLIENT_RPC_NAMES).toContain('rpc_welcome_visitor_pet');
    expect(V221_CLIENT_RPC_NAMES).toContain('rpc_start_catch_run');
    expect(V221_CLIENT_RPC_NAMES).toContain('rpc_submit_catch_run');
  });

  it('maps every repositoryMethod declared in the contract to a real SupabaseGameRepository method', () => {
    const repo = new SupabaseGameRepository();
    const record = repo as unknown as Record<string, unknown>;
    const entries: readonly RpcContractEntry[] = V221_RPC_CONTRACT;
    for (const entry of entries) {
      if (!entry.repositoryMethod) continue;
      expect(
        typeof record[entry.repositoryMethod],
        `Missing SupabaseGameRepository.${entry.repositoryMethod} for ${entry.name}`
      ).toBe('function');
    }
  });

  it('evaluates backend capabilities strictly and gates outdated backends', () => {
    expect(evaluateBackendCapabilities(null).cloudState).toBe('backend_outdated');
    expect(evaluateBackendCapabilities(undefined).compatible).toBe(false);

    const oldV1 = evaluateBackendCapabilities({
      schemaVersion: 1,
      rpcContractVersion: '1.0.0',
      supportsV2: false,
      supportsV22: false,
      supportsV221: false,
      catchVerifierEnabled: false,
      requiredTablesPresent: false,
      missingCapabilities: ['christmas_01'],
      roomGeneration: 1,
      serverNowMs: 1000,
    });
    expect(oldV1.compatible).toBe(false);
    expect(oldV1.cloudState).toBe('backend_outdated');
    expect(oldV1.reasons.length).toBeGreaterThanOrEqual(5);

    const current = evaluateBackendCapabilities({
      schemaVersion: V221_EXPECTED_SCHEMA_VERSION,
      rpcContractVersion: V221_RPC_CONTRACT_VERSION,
      supportsV2: true,
      supportsV22: true,
      supportsV221: true,
      catchVerifierEnabled: true,
      requiredTablesPresent: true,
      missingCapabilities: [],
      roomGeneration: 2,
      serverNowMs: 2000,
    });
    expect(current.compatible).toBe(true);
    expect(current.cloudState).toBe('connected');
    expect(current.capabilities?.roomGeneration).toBe(2);
  });

  it('allows cloud writes strictly in connected or bound states', () => {
    const allStates: CloudState[] = [
      'connecting',
      'unbound',
      'bound',
      'connected',
      'syncing',
      'offline',
      'reconnecting',
      'auth_expired',
      'backend_outdated',
      'service_unavailable',
    ];
    for (const s of allStates) {
      expect(isCloudWriteAllowed(s), `state=${s}`).toBe(s === 'connected' || s === 'bound');
    }
  });
});

describe('Supabase config & production missing-config guardrails', () => {
  beforeEach(() => {
    resetSupabaseClientForTests();
    vi.unstubAllEnvs();
  });

  it('never falls back to writable LocalGameRepository in production cloud build when env is missing', () => {
    const prodRepo = resolveGameRepository({
      isOfflineApp: false,
      isDev: false,
      search: '',
    });
    expect(prodRepo.mode).toBe('supabase');
    expect(prodRepo.supportsV2).toBe(false);
    expect(prodRepo.supportsV22).toBe(false);
    expect(prodRepo.supportsV221).toBe(false);

    const devLocalRepo = resolveGameRepository({
      isOfflineApp: false,
      isDev: true,
      search: '?mode=local',
    });
    expect(devLocalRepo.mode).toBe('local');
    expect(devLocalRepo.supportsV221).toBe(true);

    const offlineRepo = resolveGameRepository({
      isOfflineApp: true,
      isDev: false,
      search: '',
    });
    expect(offlineRepo.mode).toBe('local');
    expect(offlineRepo.supportsV221).toBe(true);
  });

  it('reports MISSING_CONFIG / INVALID_CONFIG and blocks privileged keys or insecure URLs', () => {
    expect(getSupabaseConfigStatus()).toEqual({ configured: false, reason: 'MISSING_CONFIG' });

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_secret_not_allowed');
    expect(getSupabaseConfigStatus()).toEqual({ configured: false, reason: 'INVALID_CONFIG' });

    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_dummy_key');
    vi.stubEnv('VITE_SUPABASE_URL', 'http://insecure.example.com');
    expect(getSupabaseConfigStatus()).toEqual({ configured: false, reason: 'INVALID_CONFIG' });

    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    expect(getSupabaseConfigStatus().configured).toBe(true);
    errorSpy.mockRestore();
  });

  it('throws CloudSyncError(MISSING_CONFIG) on loadSnapshot when cloud env is unset', async () => {
    const repo = new SupabaseGameRepository();
    await expect(repo.loadSnapshot(Date.now())).rejects.toSatisfy(
      (err: unknown) => err instanceof CloudSyncError && err.code === 'MISSING_CONFIG'
    );
  });

  it('parses verify-catch-run HTTP 422 rejected responses cleanly without throwing generic errors', async () => {
    const rejected = await parseVerifyCatchInvokeError(
      {
        context: new Response(
          JSON.stringify({
            ok: false,
            runId: 'run_422',
            authorityStatus: 'rejected',
            errorCode: 'SCORE_MISMATCH',
            errorDetail: 'claimed 999 != verified 42',
          }),
          { status: 422, headers: { 'content-type': 'application/json' } }
        ),
      },
      'run_422'
    );
    expect(rejected).toEqual({
      ok: false,
      runId: 'run_422',
      authorityStatus: 'rejected',
      errorCode: 'SCORE_MISMATCH',
      errorDetail: 'claimed 999 != verified 42',
    });

    const nonRejected = await parseVerifyCatchInvokeError(
      { context: new Response('boom', { status: 503 }) },
      'run_503'
    );
    expect(nonRejected).toBeNull();
  });

  it('extracts invite token strictly from hash fragment and ignores short strings', () => {
    const prevHash = window.location.hash;
    try {
      window.location.hash = '#invite=short';
      expect(extractInviteTokenFromUrl()).toBeNull();
      window.location.hash = '#invite=cn_test_token_1234567890';
      expect(extractInviteTokenFromUrl()).toBe('cn_test_token_1234567890');
    } finally {
      window.location.hash = prevHash;
    }
  });
});

describe('sanitizeSnapshotForOfflineCache', () => {
  it('strips unopened secret gifts, gift drafts, unopened stockings, and unopened pack secrets', () => {
    const now = Date.now();
    const snap = createInitialRoomSnapshot(now, 'test-room');

    snap.christmas.giftDrafts.cn = {
      giftType: 'gift_musicbox',
      wrapId: 'wrap_ruby',
      note: 'DRAFT_SECRET_TEXT',
      updatedAt: now,
    };
    snap.christmas.gifts.push(
      {
        id: 'g_unopened',
        seasonId: 'christmas_01',
        sender: 'cn',
        recipient: 'cl',
        giftType: 'gift_bear',
        wrapId: 'wrap_ice',
        note: 'UNOPENED_SECRET_NOTE',
        sentAt: now,
        openedAt: null,
        openedBy: null,
        placedAt: null,
        replyStampId: null,
        replyNote: 'HIDDEN_REPLY',
        repliedAt: null,
      },
      {
        id: 'g_opened',
        seasonId: 'christmas_01',
        sender: 'cl',
        recipient: 'cn',
        giftType: 'gift_mug',
        wrapId: 'wrap_mint',
        note: 'OPENED_VISIBLE_NOTE',
        sentAt: now - 1000,
        openedAt: now,
        openedBy: 'cn',
        placedAt: null,
        replyStampId: 'fest_stamp_cheers',
        replyNote: 'THANKS',
        repliedAt: now,
      }
    );
    snap.christmas.stockings.items.push(
      {
        id: 's_unclaimed',
        recipient: 'cl',
        sender: 'cn',
        payloadKind: 'sample',
        sampleKind: 'candy',
        ingredientId: null,
        festiveDishId: null,
        festiveRecipeId: null,
        petEggPetId: null,
        message: 'UNCLAIMED_SOCK_SECRET',
        sentAt: now,
        claimedAt: null,
        claimedBy: null,
      },
      {
        id: 's_claimed',
        recipient: 'cn',
        sender: 'cl',
        payloadKind: 'sample',
        sampleKind: 'cookie',
        ingredientId: null,
        festiveDishId: null,
        festiveRecipeId: null,
        petEggPetId: null,
        message: 'CLAIMED_SOCK_VISIBLE',
        sentAt: now - 1000,
        claimedAt: now,
        claimedBy: 'cn',
      }
    );
    snap.packs.push({
      id: 'p_unopened',
      kind: 'welcome',
      seriesId: 'antipode-1',
      status: 'unopened',
      location: 'mailbox',
      recipient: 'cn',
      originalRecipient: 'cn',
      giver: 'cl',
      cardId: 'home_moon_lamp',
      createdAt: now,
      openedAt: null,
      openedBy: null,
      giftNote: 'UNOPENED_PACK_SECRET_NOTE',
      giftedAt: now,
      movedToMailboxAt: null,
      serial: 1,
    });

    const sanitized = sanitizeSnapshotForOfflineCache(snap);

    expect(sanitized.christmas.giftDrafts.cn).toBeNull();
    expect(sanitized.christmas.giftDrafts.cl).toBeNull();

    const gUnopened = sanitized.christmas.gifts.find((g) => g.id === 'g_unopened')!;
    expect(gUnopened.note).toBe('');
    expect(gUnopened.replyNote).toBe('');

    const gOpened = sanitized.christmas.gifts.find((g) => g.id === 'g_opened')!;
    expect(gOpened.note).toBe('OPENED_VISIBLE_NOTE');
    expect(gOpened.giftType).toBe('gift_mug');

    const sUnclaimed = sanitized.christmas.stockings.items.find((i) => i.id === 's_unclaimed')!;
    expect(sUnclaimed.message).toBe('');
    expect(sUnclaimed.sampleKind).toBeNull();

    const sClaimed = sanitized.christmas.stockings.items.find((i) => i.id === 's_claimed')!;
    expect(sClaimed.message).toBe('CLAIMED_SOCK_VISIBLE');
    expect(sClaimed.sampleKind).toBe('cookie');

    const pUnopened = sanitized.packs.find((p) => p.id === 'p_unopened')!;
    expect(pUnopened.cardId).toBeNull();
    expect(pUnopened.giftNote).toBeNull();

    // Original object stays completely untouched.
    expect(snap.christmas.gifts.find((g) => g.id === 'g_unopened')?.note).toBe('UNOPENED_SECRET_NOTE');
  });
});
