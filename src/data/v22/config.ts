/**
 * Centralized V2.2 experimental default parameters.
 * All time-bounded rules run strictly against GameClock UTC timestamps and IANA 06:00 day boundaries.
 */
export const V22_CONFIG = {
  schemaVersion: 3,

  // Home goods
  goods: {
    moonNoteMaxGraphemes: 80,
    drinkNoteMaxGraphemes: 60,
    cookieBakeCost: 2,
    cookieBakeYield: 4,
    cookieJarCap: 12,
    plushAttractDurationMs: 2 * 60 * 60 * 1000,
    snowEffectRetentionMax: 24,
  },

  // Christmas season (`christmas_01`)
  christmas: {
    seasonId: 'christmas_01' as const,
    durationMs: 14 * 24 * 60 * 60 * 1000, // 14 x 24h UTC, open-ended [startedAt, endsAt)
    treeMaxStars: 20,
    starRewards: {
      join: 3,
      patDaily: 1,
      cookDaily: 1,
      leaveMealDaily: 1,
      festCookDaily: 1,
      catchRunDaily: 1,
      giftSend: 2,
      giftReceive: 2,
    },
    secretGiftNoteMaxGraphemes: 200,
    stockingMessageMaxGraphemes: 120,
    festiveStarterPackQty: 5, // per seat, once
    festiveDailyPackQty: 1, // per seat, per local 06:00 day while season active
    surplusToFestiveCost: 2,
    surplusToFestiveYield: 1,
    nightLanternStartHour: 20,
    nightLanternEndHour: 6,
    christmasEveMonth: 12,
    christmasEveDay: 24,
    petEggChanceThreshold: 0.45, // deterministic daily hash < threshold
  },

  // Scheme B catch game persistence limits
  catchGame: {
    rulesVersion: 'v22-catch-1',
    roundDurationMs: 45_000,
    minValidDurationMs: 44_500, // small guard while matching 45s deterministic runs
    maxScoreSanity: 5000,
    maxHistoryEntries: 40,
    maxChallenges: 40,
  },
} as const;
