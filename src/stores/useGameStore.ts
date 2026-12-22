import { create } from 'zustand';
import { PLAYERS } from '@/data/config';
import { LocalGameRepository } from '@/services/local/localGameRepository';
import {
  CloudSyncError,
  SupabaseGameRepository,
} from '@/services/supabase/supabaseGameRepository';
import {
  extractInviteTokenFromUrl,
  isSupabaseConfigured,
  stripInviteTokenFromUrl,
} from '@/services/supabase/supabaseClient';
import type {
  GameRepository,
  InvitePreview,
  PresenceSnapshot,
} from '@/services/repositories/gameRepository';
import {
  getNowMs,
  getWorldTimeSnapshot,
  type WorldTimeSnapshot,
} from '@/services/time/gameClock';
import { createActionId, createInitialRoomSnapshot } from '@/game/world/initialState';
import { t } from '@/i18n';
import type {
  Locale,
  NoteType,
  PetId,
  PetPose,
  PlayerId,
  RecipeId,
  RoomSnapshot,
  StampId,
} from '@/types/game';

const SEAT_STORAGE_KEY = 'shared-home:seat';
const TAB_SEAT_SESSION_KEY = 'shared-home:tab-seat';
const LOCALE_STORAGE_KEY = 'shared-home:locale';

export type ActiveDrawer =
  | null
  | 'clocks'
  | 'hooks'
  | 'baskets'
  | 'fridge'
  | 'kitchen'
  | 'relay'
  | 'cloche'
  | 'mailbox'
  | 'codex'
  | 'pet_detail'
  | 'paw_note'
  | 'settings';

export interface ToastNotice {
  id: string;
  text: string;
  tone?: 'warm' | 'celebrate' | 'gentle';
}

export interface GameStoreState {
  repository: GameRepository;
  initialized: boolean;
  /** Bound real member seat on this device (or per-tab seat in DEV local simulation) */
  seat: PlayerId | null;
  /** Visual perspective for room day/night & windows (never alters real write seat in production!) */
  perspective: PlayerId;
  locale: Locale;
  snapshot: RoomSnapshot | null;
  worldTime: WorldTimeSnapshot;
  presence: PresenceSnapshot;

  /** Cloud invite & binding state (Supabase mode only) */
  pendingInviteToken: string | null;
  invitePreview: InvitePreview | null;
  inviteError: string | null;
  authBusy: boolean;

  /** Dev-only visual overrides */
  devForceBothOnline: boolean;
  devForcedPetIds: PetId[] | null;
  devForcedPetPose: PetPose | null;

  activeDrawer: ActiveDrawer;
  selectedPetId: PetId | null;
  codexInitialTab: 'pets' | 'recipes' | 'cabinet';
  pendingCookedRecipeId: RecipeId | null;
  mailboxPopping: boolean;
  toasts: ToastNotice[];
  isOffline: boolean;

  // Lifecycle & view controls
  init: () => Promise<() => void>;
  selectSeat: (playerId: PlayerId, saveToDevice?: boolean) => Promise<void>;
  previewManualInvite: (rawInput: string) => Promise<void>;
  redeemPendingInvite: (token: string) => Promise<void>;
  resetSeat: () => Promise<void>;
  setPerspective: (playerId: PlayerId) => void;
  setLocale: (locale: Locale) => void;
  tickClock: () => Promise<void>;

  // UI drawers & toasts
  openDrawer: (drawer: ActiveDrawer, opts?: { petId?: PetId; codexTab?: 'pets' | 'recipes' | 'cabinet' }) => void;
  closeDrawer: () => void;
  pushToast: (text: string, tone?: ToastNotice['tone']) => void;
  dismissToast: (id: string) => void;
  triggerMailboxPop: () => void;
  setPendingCookedRecipe: (recipeId: RecipeId | null) => void;

  // Core game actions
  claimBasket: (basketId: string) => Promise<void>;
  cookDish: (recipeId: RecipeId) => Promise<{ ok: boolean; isFirstDiscovery: boolean }>;
  placeAttractingDish: (recipeId: RecipeId) => Promise<void>;
  startRelay: (recipeId: RecipeId) => Promise<boolean>;
  collectRelay: () => Promise<{ ok: boolean; recipeId?: RecipeId; flavorTone?: string }>;
  leaveMeal: (recipeId: RecipeId, message: string, stampId: StampId | null) => Promise<boolean>;
  claimMeal: (replyStampId: StampId | null) => Promise<boolean>;
  postNote: (type: NoteType, content: string, stampId: StampId | null, petId?: PetId | null) => Promise<boolean>;
  replyRescueStamp: (stampId: StampId) => Promise<void>;
  markNoteRead: (noteId: string) => Promise<void>;
  markDiaryRead: (lastEventId: string) => Promise<void>;
  patPet: (petId: PetId) => Promise<{ bondGain: number; keepsakeUnlocked: boolean }>;
  feedPet: (petId: PetId, recipeId: RecipeId) => Promise<{
    bondGain: number;
    hadTurnBonus: boolean;
    droppedIngredient: string | null;
    keepsakeUnlocked: boolean;
  }>;
  renamePet: (petId: PetId, customName: string, memo: string) => Promise<void>;
  cleanDust: (dustId: string) => Promise<void>;
  waterHerbs: () => Promise<void>;
  harvestHerbs: () => Promise<void>;

  // Dev-only helpers
  setDevOverrides: (patch: {
    devForceBothOnline?: boolean;
    devForcedPetIds?: PetId[] | null;
    devForcedPetPose?: PetPose | null;
  }) => void;
  replaceLocalSnapshot: (snapshot: RoomSnapshot) => Promise<void>;
  resetLocalRoom: () => Promise<void>;
}

function createDefaultRepository(): GameRepository {
  // In DEV mode, ?mode=local allows isolated local mock testing even when .env.local has Supabase keys
  if (typeof window !== 'undefined' && import.meta.env.DEV) {
    if (new URLSearchParams(window.location.search).get('mode') === 'local') {
      return new LocalGameRepository();
    }
  }
  if (isSupabaseConfigured()) {
    return new SupabaseGameRepository();
  }
  return new LocalGameRepository();
}

function readInitialSeat(repoMode: 'local' | 'supabase'): PlayerId | null {
  if (typeof window === 'undefined' || repoMode === 'supabase') return null;
  if (import.meta.env.DEV) {
    const qSeat = new URLSearchParams(window.location.search).get('seat');
    if (qSeat === 'cn' || qSeat === 'cl') {
      sessionStorage.setItem(TAB_SEAT_SESSION_KEY, qSeat);
      return qSeat;
    }
    const tabSeat = sessionStorage.getItem(TAB_SEAT_SESSION_KEY);
    if (tabSeat === 'cn' || tabSeat === 'cl') return tabSeat;
  }
  const saved = localStorage.getItem(SEAT_STORAGE_KEY);
  return saved === 'cn' || saved === 'cl' ? saved : null;
}

export function detectBrowserPreferredLocale(): Locale {
  if (typeof window === 'undefined') return 'zh-CN';
  const hash = window.location.hash || '';
  if (/(?:^#|&)invite=cl_/i.test(hash)) return 'es-CL';
  if (/(?:^#|&)invite=cn_/i.test(hash)) return 'zh-CN';

  const langs = [...(navigator.languages ?? []), navigator.language].filter(Boolean);
  for (const lang of langs) {
    const low = lang.toLowerCase();
    if (low.startsWith('es')) return 'es-CL';
    if (low.startsWith('zh')) return 'zh-CN';
  }

  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz.startsWith('America/')) return 'es-CL';
  } catch {
    // ignore Intl fallback errors
  }
  return 'zh-CN';
}

function readInitialLocale(seat: PlayerId | null): Locale {
  if (typeof window === 'undefined') return 'zh-CN';
  const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
  if (saved === 'zh-CN' || saved === 'es-CL') return saved;
  return seat ? PLAYERS[seat].defaultLocale : detectBrowserPreferredLocale();
}

function parseManualToken(rawInput: string): string {
  const trimmed = rawInput.trim();
  const match = trimmed.match(/invite=([^&\s]+)/);
  if (match) {
    try {
      return decodeURIComponent(match[1]).trim();
    } catch {
      return match[1].trim();
    }
  }
  return trimmed;
}

const defaultRepo = createDefaultRepository();
const initialSeat = readInitialSeat(defaultRepo.mode);
const initialPerspective: PlayerId = initialSeat ?? 'cn';
const initialLocale = readInitialLocale(initialSeat);

let activeRepoUnsub: (() => void) | null = null;

export const useGameStore = create<GameStoreState>((set, get) => {
  const handleCloudError = (err: unknown): void => {
    const loc = get().locale;
    if (err instanceof CloudSyncError) {
      if (err.code === 'OFFLINE') {
        set({ isOffline: true });
        get().pushToast(t(loc, 'error.offlineWriteBlocked'), 'gentle');
        return;
      }
      if (err.code === 'UNAUTHORIZED') {
        activeRepoUnsub?.();
        activeRepoUnsub = null;
        set({
          seat: null,
          snapshot: null,
          activeDrawer: null,
          inviteError: t(loc, 'error.cloudUnauthorized'),
        });
        return;
      }
    }
    console.error('[shared-home] Cloud sync error:', err);
    get().pushToast(t(loc, 'error.cloudSyncFailed'), 'gentle');
  };

  const attachRepoSubscription = () => {
    activeRepoUnsub?.();
    const repo = get().repository;
    activeRepoUnsub = repo.subscribe(
      (nextSnap) => {
        set({ snapshot: nextSnap });
      },
      async (presence) => {
        const prevBoth = get().presence.bothOnline;
        const effectiveBoth = presence.bothOnline || get().devForceBothOnline;
        set({ presence });
        if (!prevBoth && effectiveBoth) {
          const curSeat = get().seat;
          if (curSeat) {
            try {
              const res = await repo.triggerBothOnline(
                curSeat,
                createActionId('both_online'),
                getNowMs()
              );
              set({ snapshot: res.snapshot });
              if (res.triggered) {
                get().pushToast(t(get().locale, 'easter.bothOnlineToast'), 'celebrate');
              }
            } catch {
              // Presence easter egg never interrupts core gameplay
            }
          }
        }
      },
      () => get().seat
    );
  };

  return {
    repository: defaultRepo,
    initialized: false,
    seat: initialSeat,
    perspective: initialPerspective,
    locale: initialLocale,
    snapshot: null,
    worldTime: getWorldTimeSnapshot(initialPerspective),
    presence: {
      cnOnline: initialSeat === 'cn',
      clOnline: initialSeat === 'cl',
      bothOnline: false,
    },

    pendingInviteToken: null,
    invitePreview: null,
    inviteError: null,
    authBusy: false,

    devForceBothOnline: false,
    devForcedPetIds: null,
    devForcedPetPose: null,

    activeDrawer: null,
    selectedPetId: null,
    codexInitialTab: 'pets',
    pendingCookedRecipeId: null,
    mailboxPopping: false,
    toasts: [],
    isOffline: typeof navigator !== 'undefined' ? !navigator.onLine : false,

    init: async () => {
      const repo = get().repository;
      const nowMs = getNowMs();

      if (repo.mode === 'supabase') {
        try {
          // 1. If a fresh #invite=... URL fragment is present, preview it first for seat confirmation
          const urlToken = extractInviteTokenFromUrl();
          if (urlToken && repo.previewInvite) {
            const preview = await repo.previewInvite(urlToken);
            if (preview.valid && preview.playerId) {
              const loc = PLAYERS[preview.playerId].defaultLocale;
              set({
                initialized: true,
                seat: null,
                locale: loc,
                perspective: preview.playerId,
                pendingInviteToken: urlToken,
                invitePreview: preview,
                inviteError: null,
                worldTime: getWorldTimeSnapshot(preview.playerId, nowMs),
              });
            } else {
              stripInviteTokenFromUrl();
              set({
                initialized: true,
                seat: null,
                pendingInviteToken: null,
                invitePreview: null,
                inviteError: t(get().locale, 'cloud.inviteInvalid'),
              });
            }
          } else if (repo.getBoundSeat) {
            // 2. Otherwise check existing bound device session
            const bound = await repo.getBoundSeat();
            if (bound.bound && bound.playerId) {
              const loc = readInitialLocale(bound.playerId);
              set({
                seat: bound.playerId,
                perspective: bound.playerId,
                locale: loc,
                worldTime: getWorldTimeSnapshot(bound.playerId, nowMs),
              });
              const snap = await repo.loadSnapshot(nowMs);
              set({ snapshot: snap, initialized: true });
              try {
                const entered = await repo.recordEnterHome(bound.playerId, nowMs);
                set({ snapshot: entered });
              } catch {
                // Offline read-only cached view still works cleanly
              }
              attachRepoSubscription();
            } else {
              set({ initialized: true, seat: null, snapshot: null });
            }
          }
        } catch (err) {
          handleCloudError(err);
          set({ initialized: true });
        }
      } else {
        // Local Mock + IndexedDB mode
        try {
          const snap = await repo.loadSnapshot(nowMs);
          const seat = get().seat;
          set({
            snapshot: snap,
            initialized: true,
            worldTime: getWorldTimeSnapshot(get().perspective, nowMs),
          });

          if (seat) {
            const entered = await repo.recordEnterHome(seat, nowMs);
            set({ snapshot: entered });
          }
        } catch (err) {
          console.error('[shared-home] local init failed, using fallback:', err);
          const fallback = createInitialRoomSnapshot(nowMs);
          set({
            snapshot: fallback,
            initialized: true,
            worldTime: getWorldTimeSnapshot(get().perspective, nowMs),
          });
        }
        attachRepoSubscription();
      }

      const onOnline = () => {
        set({ isOffline: false });
        if (get().seat) {
          void get().tickClock();
        }
      };
      const onOffline = () => set({ isOffline: true });
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);

      const clockTimer = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          void get().tickClock();
        }
      }, 15000);

      return () => {
        activeRepoUnsub?.();
        activeRepoUnsub = null;
        window.clearInterval(clockTimer);
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
      };
    },

    previewManualInvite: async (rawInput) => {
      const repo = get().repository;
      if (!repo.previewInvite) return;
      const token = parseManualToken(rawInput);
      set({ authBusy: true, inviteError: null });
      try {
        const preview = await repo.previewInvite(token);
        if (preview.valid && preview.playerId) {
          const loc = PLAYERS[preview.playerId].defaultLocale;
          set({
            authBusy: false,
            pendingInviteToken: token,
            invitePreview: preview,
            inviteError: null,
            locale: loc,
            perspective: preview.playerId,
          });
        } else {
          set({
            authBusy: false,
            pendingInviteToken: null,
            invitePreview: null,
            inviteError: t(get().locale, 'cloud.inviteInvalid'),
          });
        }
      } catch (err) {
        set({ authBusy: false });
        handleCloudError(err);
      }
    },

    redeemPendingInvite: async (token) => {
      const repo = get().repository;
      if (!repo.redeemInvite) return;
      set({ authBusy: true, inviteError: null });
      try {
        const res = await repo.redeemInvite(token);
        if (!res.ok || !res.playerId) {
          set({
            authBusy: false,
            inviteError: t(get().locale, 'cloud.inviteInvalid'),
          });
          return;
        }
        stripInviteTokenFromUrl();
        const playerId = res.playerId;
        const defaultLoc = PLAYERS[playerId].defaultLocale;
        localStorage.setItem(LOCALE_STORAGE_KEY, defaultLoc);
        const nowMs = getNowMs();
        const snap = await repo.recordEnterHome(playerId, nowMs);
        set({
          authBusy: false,
          seat: playerId,
          perspective: playerId,
          locale: defaultLoc,
          snapshot: snap,
          pendingInviteToken: null,
          invitePreview: null,
          inviteError: null,
          worldTime: getWorldTimeSnapshot(playerId, nowMs),
        });
        attachRepoSubscription();
      } catch (err) {
        set({ authBusy: false });
        handleCloudError(err);
      }
    },

    selectSeat: async (playerId, saveToDevice = true) => {
      const repo = get().repository;
      // Production Supabase mode strictly forbids arbitrary frontend seat switching!
      if (repo.mode === 'supabase') {
        return;
      }
      const defaultLoc = PLAYERS[playerId].defaultLocale;
      if (import.meta.env.DEV) {
        sessionStorage.setItem(TAB_SEAT_SESSION_KEY, playerId);
      }
      if (saveToDevice) {
        localStorage.setItem(SEAT_STORAGE_KEY, playerId);
        localStorage.setItem(LOCALE_STORAGE_KEY, defaultLoc);
      }
      const nowMs = getNowMs();
      set({
        seat: playerId,
        perspective: playerId,
        locale: defaultLoc,
        worldTime: getWorldTimeSnapshot(playerId, nowMs),
      });
      const snap = await repo.recordEnterHome(playerId, nowMs);
      set({ snapshot: snap });
      repo.announcePresence(playerId);
    },

    resetSeat: async () => {
      const repo = get().repository;
      activeRepoUnsub?.();
      activeRepoUnsub = null;
      if (repo.mode === 'supabase' && repo.unbindCurrentDevice) {
        await repo.unbindCurrentDevice();
        stripInviteTokenFromUrl();
        set({
          seat: null,
          snapshot: null,
          activeDrawer: null,
          pendingInviteToken: null,
          invitePreview: null,
          inviteError: null,
        });
      } else {
        localStorage.removeItem(SEAT_STORAGE_KEY);
        sessionStorage.removeItem(TAB_SEAT_SESSION_KEY);
        repo.announcePresence(null);
        set({ seat: null, activeDrawer: null });
      }
    },

    setPerspective: (playerId) => {
      set({
        perspective: playerId,
        worldTime: getWorldTimeSnapshot(playerId, getNowMs()),
      });
    },

    setLocale: (locale) => {
      localStorage.setItem(LOCALE_STORAGE_KEY, locale);
      set({ locale });
    },

    tickClock: async () => {
      const nowMs = getNowMs();
      const perspective = get().perspective;
      const repo = get().repository;
      if (repo.mode === 'supabase' && !get().seat) {
        set({ worldTime: getWorldTimeSnapshot(perspective, nowMs) });
        return;
      }
      try {
        const snap = await repo.syncTime(nowMs);
        set({
          snapshot: snap,
          worldTime: getWorldTimeSnapshot(perspective, nowMs),
        });
      } catch (err) {
        set({ worldTime: getWorldTimeSnapshot(perspective, nowMs) });
        if (err instanceof CloudSyncError && err.code === 'UNAUTHORIZED') {
          handleCloudError(err);
        }
      }
    },

    openDrawer: (drawer, opts) => {
      set({
        activeDrawer: drawer,
        selectedPetId: opts?.petId ?? get().selectedPetId,
        codexInitialTab: opts?.codexTab ?? get().codexInitialTab,
      });
    },

    closeDrawer: () => set({ activeDrawer: null }),

    pushToast: (text, tone = 'warm') => {
      const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      set((s) => {
        const deduped = s.toasts.filter((tItem) => tItem.text !== text);
        return { toasts: [...deduped.slice(-1), { id, text, tone }] };
      });
      window.setTimeout(() => {
        get().dismissToast(id);
      }, 4200);
    },

    dismissToast: (id) => {
      set((s) => ({ toasts: s.toasts.filter((tItem) => tItem.id !== id) }));
    },

    triggerMailboxPop: () => {
      set({ mailboxPopping: true });
      window.setTimeout(() => set({ mailboxPopping: false }), 1600);
    },

    setPendingCookedRecipe: (recipeId) => set({ pendingCookedRecipeId: recipeId }),

    claimBasket: async (basketId) => {
      const actor = get().seat;
      if (!actor) return;
      try {
        const res = await get().repository.claimBasket(
          actor,
          basketId,
          createActionId('basket'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        if (res.claimed) get().triggerMailboxPop();
      } catch (err) {
        handleCloudError(err);
      }
    },

    cookDish: async (recipeId) => {
      const actor = get().seat;
      if (!actor) return { ok: false, isFirstDiscovery: false };
      try {
        const res = await get().repository.cookDish(
          actor,
          recipeId,
          createActionId('cook'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        if (res.ok) set({ pendingCookedRecipeId: recipeId });
        return { ok: res.ok, isFirstDiscovery: res.isFirstDiscovery };
      } catch (err) {
        handleCloudError(err);
        return { ok: false, isFirstDiscovery: false };
      }
    },

    placeAttractingDish: async (recipeId) => {
      const actor = get().seat;
      if (!actor) return;
      try {
        const snap = await get().repository.placeAttractingDish(actor, recipeId, getNowMs());
        set({ snapshot: snap, pendingCookedRecipeId: null });
      } catch (err) {
        handleCloudError(err);
      }
    },

    startRelay: async (recipeId) => {
      const actor = get().seat;
      if (!actor) return false;
      try {
        const res = await get().repository.startRelay(
          actor,
          recipeId,
          createActionId('relay_start'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res.ok;
      } catch (err) {
        handleCloudError(err);
        return false;
      }
    },

    collectRelay: async () => {
      const actor = get().seat;
      if (!actor) return { ok: false };
      try {
        const res = await get().repository.collectRelay(
          actor,
          createActionId('relay_collect'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return { ok: res.ok, recipeId: res.recipeId, flavorTone: res.flavorTone };
      } catch (err) {
        handleCloudError(err);
        return { ok: false };
      }
    },

    leaveMeal: async (recipeId, message, stampId) => {
      const actor = get().seat;
      if (!actor) return false;
      try {
        const res = await get().repository.leaveMeal(
          actor,
          recipeId,
          message,
          stampId,
          createActionId('leave_meal'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        if (res.ok) set({ pendingCookedRecipeId: null });
        return res.ok;
      } catch (err) {
        handleCloudError(err);
        return false;
      }
    },

    claimMeal: async (replyStampId) => {
      const actor = get().seat;
      if (!actor) return false;
      try {
        const res = await get().repository.claimMeal(
          actor,
          replyStampId,
          createActionId('claim_meal'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        return res.ok;
      } catch (err) {
        handleCloudError(err);
        return false;
      }
    },

    postNote: async (type, content, stampId, petId = null) => {
      const actor = get().seat;
      if (!actor) return false;
      try {
        const res = await get().repository.postNote(
          actor,
          type,
          content,
          stampId,
          petId,
          createActionId('note'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        if (res.ok && type !== 'meal_card') get().triggerMailboxPop();
        return res.ok;
      } catch (err) {
        handleCloudError(err);
        return false;
      }
    },

    replyRescueStamp: async (stampId) => {
      const actor = get().seat;
      if (!actor) return;
      try {
        const snap = await get().repository.replyRescueStamp(
          actor,
          stampId,
          createActionId('rescue_stamp'),
          getNowMs()
        );
        set({ snapshot: snap });
      } catch (err) {
        handleCloudError(err);
      }
    },

    markNoteRead: async (noteId) => {
      try {
        const snap = await get().repository.markNoteRead(noteId, getNowMs());
        set({ snapshot: snap });
      } catch (err) {
        handleCloudError(err);
      }
    },

    markDiaryRead: async (lastEventId) => {
      const actor = get().seat;
      if (!actor) return;
      try {
        const snap = await get().repository.markEventsRead(actor, lastEventId, getNowMs());
        set({ snapshot: snap });
      } catch (err) {
        handleCloudError(err);
      }
    },

    patPet: async (petId) => {
      const actor = get().seat;
      if (!actor) return { bondGain: 0, keepsakeUnlocked: false };
      try {
        const res = await get().repository.patPet(actor, petId, createActionId('pat'), getNowMs());
        set({ snapshot: res.snapshot });
        return { bondGain: res.bondGain, keepsakeUnlocked: res.keepsakeUnlocked };
      } catch (err) {
        // Visual pat animation still succeeds even when offline; never break playful petting!
        if (!(err instanceof CloudSyncError && err.code === 'OFFLINE')) {
          handleCloudError(err);
        }
        return { bondGain: 0, keepsakeUnlocked: false };
      }
    },

    feedPet: async (petId, recipeId) => {
      const actor = get().seat;
      if (!actor) {
        return {
          bondGain: 0,
          hadTurnBonus: false,
          droppedIngredient: null,
          keepsakeUnlocked: false,
        };
      }
      try {
        const res = await get().repository.feedPet(
          actor,
          petId,
          recipeId,
          createActionId('feed'),
          getNowMs()
        );
        set({ snapshot: res.snapshot, pendingCookedRecipeId: null });
        return {
          bondGain: res.bondGain,
          hadTurnBonus: res.hadTurnBonus,
          droppedIngredient: res.droppedIngredient,
          keepsakeUnlocked: res.keepsakeUnlocked,
        };
      } catch (err) {
        handleCloudError(err);
        return {
          bondGain: 0,
          hadTurnBonus: false,
          droppedIngredient: null,
          keepsakeUnlocked: false,
        };
      }
    },

    renamePet: async (petId, customName, memo) => {
      const actor = get().seat;
      if (!actor) return;
      try {
        const snap = await get().repository.renamePet(
          actor,
          petId,
          customName,
          memo,
          createActionId('rename'),
          getNowMs()
        );
        set({ snapshot: snap });
      } catch (err) {
        handleCloudError(err);
      }
    },

    cleanDust: async (dustId) => {
      const actor = get().seat;
      if (!actor) return;
      try {
        const res = await get().repository.cleanDust(
          actor,
          dustId,
          createActionId('dust'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        if (res.rescueTriggered) {
          get().pushToast(t(get().locale, 'care.rescueBanner'), 'celebrate');
        }
      } catch (err) {
        handleCloudError(err);
      }
    },

    waterHerbs: async () => {
      const actor = get().seat;
      if (!actor) return;
      try {
        const res = await get().repository.waterHerbs(
          actor,
          createActionId('water'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
        if (res.rescueTriggered) {
          get().pushToast(t(get().locale, 'care.rescueBanner'), 'celebrate');
        }
      } catch (err) {
        handleCloudError(err);
      }
    },

    harvestHerbs: async () => {
      const actor = get().seat;
      if (!actor) return;
      try {
        const res = await get().repository.harvestHerbs(
          actor,
          createActionId('harvest'),
          getNowMs()
        );
        set({ snapshot: res.snapshot });
      } catch (err) {
        handleCloudError(err);
      }
    },

    setDevOverrides: (patch) => {
      if (!import.meta.env.DEV) return;
      set((s) => ({ ...s, ...patch }));
    },

    replaceLocalSnapshot: async (snapshot) => {
      if (!import.meta.env.DEV) return;
      const repo = get().repository;
      if (repo.replaceLocalSnapshot) {
        const saved = await repo.replaceLocalSnapshot(snapshot);
        set({ snapshot: saved });
      }
    },

    resetLocalRoom: async () => {
      if (!import.meta.env.DEV) return;
      const repo = get().repository;
      if (repo.resetLocalSnapshot) {
        const fresh = await repo.resetLocalSnapshot(getNowMs());
        set({ snapshot: fresh, pendingCookedRecipeId: null });
      }
    },
  };
});
