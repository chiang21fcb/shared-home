import { create } from 'zustand';
import { PLAYERS } from '@/data/config';
import { LocalGameRepository } from '@/services/local/localGameRepository';
import type { GameRepository, PresenceSnapshot } from '@/services/repositories/gameRepository';
import {
  getNowMs,
  getWorldTimeSnapshot,
  type WorldTimeSnapshot,
} from '@/services/time/gameClock';
import { createActionId, createInitialRoomSnapshot } from '@/game/world/initialState';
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
  /** Bound real member seat on this device (or per-tab seat in DEV simulation) */
  seat: PlayerId | null;
  /** Visual perspective for room day/night & windows (can view partner's sky without changing write seat!) */
  perspective: PlayerId;
  locale: Locale;
  snapshot: RoomSnapshot | null;
  worldTime: WorldTimeSnapshot;
  presence: PresenceSnapshot;
  /** Dev-only visual overrides */
  devForceBothOnline: boolean;
  devForcedPetIds: PetId[] | null;
  devForcedPetPose: PetPose | null;

  activeDrawer: ActiveDrawer;
  selectedPetId: PetId | null;
  codexInitialTab: 'pets' | 'recipes' | 'cabinet';
  /** Pending freshly-cooked dish waiting for player to pick a use (feed / attract / leave) */
  pendingCookedRecipeId: RecipeId | null;
  /** Brief core-mailbox pop visual pulse */
  mailboxPopping: boolean;
  toasts: ToastNotice[];
  isOffline: boolean;

  // Lifecycle & view controls
  init: () => Promise<() => void>;
  selectSeat: (playerId: PlayerId, saveToDevice?: boolean) => Promise<void>;
  resetSeat: () => void;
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

function readInitialSeat(): PlayerId | null {
  if (typeof window === 'undefined') return null;
  // Support URL query param in dev for quick two-tab simulation (?seat=cl)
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

function readInitialLocale(seat: PlayerId | null): Locale {
  if (typeof window === 'undefined') return 'zh-CN';
  const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
  if (saved === 'zh-CN' || saved === 'es-CL') return saved;
  return seat ? PLAYERS[seat].defaultLocale : 'zh-CN';
}

const initialSeat = readInitialSeat();
const initialPerspective: PlayerId = initialSeat ?? 'cn';
const initialLocale = readInitialLocale(initialSeat);
const defaultRepo = new LocalGameRepository();

export const useGameStore = create<GameStoreState>((set, get) => ({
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
      console.error('[shared-home] init snapshot load failed, using fallback:', err);
      const fallback = createInitialRoomSnapshot(nowMs);
      set({
        snapshot: fallback,
        initialized: true,
        worldTime: getWorldTimeSnapshot(get().perspective, nowMs),
      });
    }

    const unsub = repo.subscribe(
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
            const res = await repo.triggerBothOnline(
              curSeat,
              createActionId('both_online'),
              getNowMs()
            );
            set({ snapshot: res.snapshot });
            if (res.triggered) {
              const loc = get().locale;
              get().pushToast(
                loc === 'es-CL'
                  ? '¿Eh? La casa se entibió de repente… ¡los dos entraron al mismo tiempo!'
                  : '咦，屋里突然变暖了……原来 TA 此刻也推门进来了。',
                'celebrate'
              );
            }
          }
        }
      },
      () => get().seat
    );

    const onOnline = () => set({ isOffline: false });
    const onOffline = () => set({ isOffline: true });
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const clockTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void get().tickClock();
      }
    }, 10000);

    return () => {
      unsub();
      window.clearInterval(clockTimer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  },

  selectSeat: async (playerId, saveToDevice = true) => {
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
    const repo = get().repository;
    const snap = await repo.recordEnterHome(playerId, nowMs);
    set({ snapshot: snap });
    repo.announcePresence(playerId);
  },

  resetSeat: () => {
    localStorage.removeItem(SEAT_STORAGE_KEY);
    sessionStorage.removeItem(TAB_SEAT_SESSION_KEY);
    get().repository.announcePresence(null);
    set({ seat: null, activeDrawer: null });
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
    const snap = await get().repository.syncTime(nowMs);
    set({
      snapshot: snap,
      worldTime: getWorldTimeSnapshot(perspective, nowMs),
    });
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
      // Deduplicate identical active toast messages so repeated pings never stack
      const deduped = s.toasts.filter((t) => t.text !== text);
      return { toasts: [...deduped.slice(-1), { id, text, tone }] };
    });
    window.setTimeout(() => {
      get().dismissToast(id);
    }, 4200);
  },

  dismissToast: (id) => {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },

  triggerMailboxPop: () => {
    set({ mailboxPopping: true });
    window.setTimeout(() => set({ mailboxPopping: false }), 1600);
  },

  setPendingCookedRecipe: (recipeId) => set({ pendingCookedRecipeId: recipeId }),

  claimBasket: async (basketId) => {
    const actor = get().seat;
    if (!actor) return;
    const res = await get().repository.claimBasket(
      actor,
      basketId,
      createActionId('basket'),
      getNowMs()
    );
    set({ snapshot: res.snapshot });
    if (res.claimed) {
      get().triggerMailboxPop();
    }
  },

  cookDish: async (recipeId) => {
    const actor = get().seat;
    if (!actor) return { ok: false, isFirstDiscovery: false };
    const res = await get().repository.cookDish(
      actor,
      recipeId,
      createActionId('cook'),
      getNowMs()
    );
    set({ snapshot: res.snapshot });
    if (res.ok) {
      set({ pendingCookedRecipeId: recipeId });
    }
    return { ok: res.ok, isFirstDiscovery: res.isFirstDiscovery };
  },

  placeAttractingDish: async (recipeId) => {
    const actor = get().seat;
    if (!actor) return;
    const snap = await get().repository.placeAttractingDish(actor, recipeId, getNowMs());
    set({ snapshot: snap, pendingCookedRecipeId: null });
  },

  startRelay: async (recipeId) => {
    const actor = get().seat;
    if (!actor) return false;
    const res = await get().repository.startRelay(
      actor,
      recipeId,
      createActionId('relay_start'),
      getNowMs()
    );
    set({ snapshot: res.snapshot });
    return res.ok;
  },

  collectRelay: async () => {
    const actor = get().seat;
    if (!actor) return { ok: false };
    const res = await get().repository.collectRelay(
      actor,
      createActionId('relay_collect'),
      getNowMs()
    );
    set({ snapshot: res.snapshot });
    return { ok: res.ok, recipeId: res.recipeId, flavorTone: res.flavorTone };
  },

  leaveMeal: async (recipeId, message, stampId) => {
    const actor = get().seat;
    if (!actor) return false;
    const res = await get().repository.leaveMeal(
      actor,
      recipeId,
      message,
      stampId,
      createActionId('leave_meal'),
      getNowMs()
    );
    set({ snapshot: res.snapshot });
    if (res.ok) {
      set({ pendingCookedRecipeId: null });
    }
    return res.ok;
  },

  claimMeal: async (replyStampId) => {
    const actor = get().seat;
    if (!actor) return false;
    const res = await get().repository.claimMeal(
      actor,
      replyStampId,
      createActionId('claim_meal'),
      getNowMs()
    );
    set({ snapshot: res.snapshot });
    return res.ok;
  },

  postNote: async (type, content, stampId, petId = null) => {
    const actor = get().seat;
    if (!actor) return false;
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
    if (res.ok && type !== 'meal_card') {
      get().triggerMailboxPop();
    }
    return res.ok;
  },

  replyRescueStamp: async (stampId) => {
    const actor = get().seat;
    if (!actor) return;
    const snap = await get().repository.replyRescueStamp(
      actor,
      stampId,
      createActionId('rescue_stamp'),
      getNowMs()
    );
    set({ snapshot: snap });
  },

  markNoteRead: async (noteId) => {
    const snap = await get().repository.markNoteRead(noteId, getNowMs());
    set({ snapshot: snap });
  },

  markDiaryRead: async (lastEventId) => {
    const actor = get().seat;
    if (!actor) return;
    const snap = await get().repository.markEventsRead(actor, lastEventId, getNowMs());
    set({ snapshot: snap });
  },

  patPet: async (petId) => {
    const actor = get().seat;
    if (!actor) return { bondGain: 0, keepsakeUnlocked: false };
    const res = await get().repository.patPet(actor, petId, createActionId('pat'), getNowMs());
    set({ snapshot: res.snapshot });
    return { bondGain: res.bondGain, keepsakeUnlocked: res.keepsakeUnlocked };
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
  },

  renamePet: async (petId, customName, memo) => {
    const actor = get().seat;
    if (!actor) return;
    const snap = await get().repository.renamePet(
      actor,
      petId,
      customName,
      memo,
      createActionId('rename'),
      getNowMs()
    );
    set({ snapshot: snap });
  },

  cleanDust: async (dustId) => {
    const actor = get().seat;
    if (!actor) return;
    const res = await get().repository.cleanDust(
      actor,
      dustId,
      createActionId('dust'),
      getNowMs()
    );
    set({ snapshot: res.snapshot });
    if (res.rescueTriggered) {
      const loc = get().locale;
      get().pushToast(
        loc === 'es-CL'
          ? '🎉 ¡Casita salvada y brillante! Quedó pegada tu notita de guardián en el refri ✓'
          : '🎉 小家整理得暖洋洋的！已在冰箱贴上「今日小家由我保卫成功 ✓」',
        'celebrate'
      );
    }
  },

  waterHerbs: async () => {
    const actor = get().seat;
    if (!actor) return;
    const res = await get().repository.waterHerbs(
      actor,
      createActionId('water'),
      getNowMs()
    );
    set({ snapshot: res.snapshot });
    if (res.rescueTriggered) {
      const loc = get().locale;
      get().pushToast(
        loc === 'es-CL'
          ? '🎉 ¡Casita salvada y brillante! Quedó pegada tu notita de guardián en el refri ✓'
          : '🎉 小家整理得暖洋洋的！已在冰箱贴上「今日小家由我保卫成功 ✓」',
        'celebrate'
      );
    }
  },

  harvestHerbs: async () => {
    const actor = get().seat;
    if (!actor) return;
    const res = await get().repository.harvestHerbs(
      actor,
      createActionId('harvest'),
      getNowMs()
    );
    set({ snapshot: res.snapshot });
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
}));
