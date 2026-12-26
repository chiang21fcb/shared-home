import type { PetId, PlayerId } from '@/types/game';

export type PetGrowthBand =
  | 'newcomer' // 0..19
  | 'familiar' // 20..39
  | 'fond'     // 40..59
  | 'close'    // 60..79
  | 'family'   // 80..99
  | 'forever'; // 100

export type PetMilestoneKind =
  | 'day7'
  | 'day30'
  | 'day100'
  | 'first_both_care'
  | 'max_bond'
  | 'anniversary_1y';

export interface PetMilestoneRecord {
  key: string; // unique e.g. `${petId}:${kind}`
  kind: PetMilestoneKind;
  petId: PetId;
  achievedAt: number;
  notifiedAt: number | null;
}

export type VisitorStage = 'trace' | 'visiting' | 'ready_to_welcome';

export type VisitorInteractionKind = 'greet' | 'gentle_pat' | 'offer_water';

export interface VisitorSeatInteraction {
  count: number;
  firstAt: number | null;
  lastAt: number | null;
  lastKind: VisitorInteractionKind | null;
  kindsUsed: VisitorInteractionKind[];
}

export interface ActiveVisitorState {
  petId: PetId;
  stage: VisitorStage;
  metAt: number;
  /** First seat that fulfilled this pet's attraction condition; locks naming right! */
  attractedBy: PlayerId;
  traceStartedAt: number;
  visitingStartedAt: number | null;
  interactions: Record<PlayerId, VisitorSeatInteraction>;
  readyAt: number | null;
  traceHintKind: 'pawprints' | 'basket_fur' | 'door_watch';
}

export interface PetCandidateRecord {
  petId: PetId;
  metAt: number;
  metBy: PlayerId;
  /** True only when recovered honestly from authoritative pre-V2.2.1 fields. */
  legacyRecovered?: boolean;
}

export interface PetMutualHelpRecord {
  sourceKey: string;
  kind: 'relay' | 'order' | 'left_meal' | 'rescue';
  actor: PlayerId;
  at: number;
}

export interface PetPacingCounters {
  claimedBasketIds: string[];
  hotDishCount: number;
  dailyCnRecipes: string[];
  dachshundDishCount: number; // d02, d07, d08 total
  fusionRecipes: string[];
  /** Deduplicated `${seat}:${nightStartLocalDate}` (22:00..04:59 in actor's IANA timezone). */
  lateNightKeys: string[];
  fulfilledOrderIds: string[];
  claimedLeftMealIds: string[];
  completedRelayIds: string[];
  completedRelayD17Count: number;
  completedRelayD19Count: number;
  /** Canonical business-source deduplicated mutual help keys for G06. */
  mutualHelpKeys: string[];
  mutualHelpRecords: PetMutualHelpRecord[];
}

export interface PetPacingState {
  lastAdoptionAt: number | null;
  totalAdopted: number;
  counters: PetPacingCounters;
  candidates: Partial<Record<PetId, PetCandidateRecord>>;
  activeVisitor: ActiveVisitorState | null;
  /** Shared family daily bond gain per pet, keyed by `${petId}:${shanghai06DayKey}`. */
  sharedDailyBond: Record<string, number>;
  /** Deduplicated permanent growth archive milestones. */
  milestones: PetMilestoneRecord[];
  /** Unacknowledged milestone keys merged into a single gentle UI notice. */
  pendingMilestoneNoticeKeys: string[];
  /** Preserves visitor trace/interactions after adoption. */
  pastVisitors: Partial<Record<PetId, ActiveVisitorState>>;
}

export interface PetConditionProgress {
  petId: PetId;
  tier: 1 | 2 | 3;
  met: boolean;
  /** 0..1 aggregate indicator for gentle codex progress bars. */
  ratio: number;
  current: number;
  target: number;
  unitKey:
    | 'starter'
    | 'baskets'
    | 'hot_dishes'
    | 'daily_cn_distinct'
    | 'dachshund_dishes'
    | 'fusion_distinct'
    | 'late_nights'
    | 'orders_fulfilled'
    | 'left_meals_claimed'
    | 'relays'
    | 'relays_d17_d19'
    | 'mutual_helps_and_bond';
  /** Extra detail flags for multi-part conditions (C04/G05/G06). */
  details: {
    hasFusionSalmonOrAvocado?: boolean;
    d17Done?: number;
    d19Done?: number;
    petsAtBond60?: number;
    petsAtBond60Target?: number;
    seenRecipeIds?: string[];
  };
}

export type PetPacingErrorKey =
  | 'error.noActiveVisitor'
  | 'error.visitorChanged'
  | 'error.visitorNotReady'
  | 'error.visitorAlreadyWelcomed';

export interface VisitorInteractResult {
  ok: boolean;
  snapshot: import('@/types/game').RoomSnapshot;
  errorKey?: PetPacingErrorKey;
  stage?: VisitorStage;
  readyToWelcome?: boolean;
}

export interface WelcomeVisitorResult {
  ok: boolean;
  snapshot: import('@/types/game').RoomSnapshot;
  errorKey?: PetPacingErrorKey;
  petId?: PetId;
  unlockedBy?: PlayerId;
  welcomedBy?: PlayerId;
  alreadyWelcomed?: boolean;
}

export interface PetPacingTierRule {
  minAdopted: number;
  maxAdopted: number;
  minIntervalMs: number;
  minBondPetsCount: number;
  minBondThreshold: number;
  maxTier: 1 | 2 | 3;
}
