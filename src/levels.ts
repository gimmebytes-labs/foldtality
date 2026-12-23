import type { BirdType } from './models/birds';
import type { SwarmConfig } from './game/flock';
import { safeLocalStorage } from './storage';

export interface LevelSpawnConfig {
  type: BirdType;
  altitude: number;
  x: number;
  z: number;
  speed?: number;
  /** Turn around at ±patrol m instead of crossing the whole sky (omit = wrap at ±65 m). */
  patrol?: number;
}

export type TargetActionType = 'hit_birds' | 'defeat_boss';
export type SkyKey = 'garden' | 'terminal1' | 'skyline' | 'applePark' | 'hypeLab' | 'theCloud';
/** Diorama a level is played in. Built lazily by `Environment` on first entry. */
export type BiomeKey = 'garden' | 'terminal1' | 'skyline' | 'applePark' | 'hypeLab' | 'theCloud';

export interface WindConfig {
  /** Mean wind in m/s along world X (positive = blows to the right). */
  base: number;
  /** Gust amplitude in m/s. */
  gust: number;
  /** Gust frequency in Hz. */
  frequency: number;
}

export interface StarStats {
  objectiveMet: boolean;
  sheetsUsed: number;
  maxSheets: number;
  perfectCreases: number;
  bestChain: number;
  focusPerfects: number;
  rayInterrupts: number;
  score: number;
}

export interface CampaignLevel {
  /** Stable save key. Never renumber or rename: progress is stored under it. */
  id: string;
  title: string;
  /** Place name; the "Level N ·" prefix is derived from the registry order (see `levelSubtitle`). */
  location: string;
  description: string;
  icon: string;
  objective: string;
  maxSheets: number;
  targetAction: TargetActionType;
  requiredTargetCount: number;
  targetBirdTypes: BirdType[];
  spawns: LevelSpawnConfig[];
  /** Birds that keep the sky busy but do not count for the objective. */
  ambient: LevelSpawnConfig[];
  /** Instanced ambient flock (GIMME-91): free points, chain reactions and Paper Storm charge. */
  swarm?: SwarmConfig;
  wind: WindConfig;
  /** Optional fairness help for manual aiming (extra contact radius in metres). */
  assist?: { hitTolerance: number };
  biome: BiomeKey;
  sky: SkyKey;
  /** Last main level: boss fight, crown result screen, boss banner. */
  isFinale: boolean;
  /** Optional side level: no level number, skipped by "Next level", unlocked with the main level before it. */
  isBonus: boolean;
  starHints: [string, string, string];
  checkStars: (stats: StarStats) => number;
}

export interface LevelProgress {
  stars: number;
  highscore: number;
  unlocked: boolean;
}

export const CAMPAIGN_STORAGE_KEY = 'foldtality_campaign_v3';
/** v2 saves keyed progress by level number (1..3). Read once for the migration, never written. */
export const LEGACY_CAMPAIGN_STORAGE_KEY_V2 = 'foldtality_campaign_v2';
/** v2 level number -> stable v3 level id. Frozen: only the three original levels ever existed in v2. */
export const LEGACY_V2_LEVEL_IDS: Readonly<Record<string, string>> = Object.freeze({
  1: 'backyard-blitz',
  2: 'skyline-express',
  3: 'one-more-thing'
});
/**
 * Standalone "intro seen" key from GIMME-95 (array of level ids). Merged into the v3 save on load,
 * then removed: the campaign save is the only place progress lives.
 */
export const LEGACY_INTRO_SEEN_KEY = 'foldtality_intro_seen_v1';

/** Persistent campaign state (save format v3). */
export interface CampaignSave {
  version: 3;
  levels: Record<string, LevelProgress>;
  /** Aluminium foil reached once (1,500 pts): stays unlocked across reloads. */
  foilUnlocked: boolean;
  /** Level ids whose intro flyover already played (GIMME-95). Optional in older v3 saves. */
  introSeen: string[];
}

export const CAMPAIGN_LEVELS: CampaignLevel[] = [
  {
    id: 'backyard-blitz',
    title: 'Backyard Blitz',
    location: 'Suburban Garden',
    description: 'A sunny garden, a nosy cat and a sky full of origami pigeons. Learn to fold, focus and fire.',
    icon: '🏡',
    objective: 'Hit 3 origami birds',
    maxSheets: 6,
    targetAction: 'hit_birds',
    requiredTargetCount: 3,
    targetBirdTypes: ['pigeon', 'goose'],
    // Tuned for manual aiming (no auto-lock since GIMME-82): slower, slightly lower birds,
    // calmer wind and a forgiving contact radius, so the first level teaches instead of punishing.
    spawns: [
      // patrol keeps them inside the default aim view (GIMME-88), instead of 75 % of the time off-screen.
      { type: 'pigeon', altitude: 4.2, x: -9, z: -11, speed: 2.5, patrol: 12 },
      { type: 'pigeon', altitude: 5.6, x: 11, z: -13, speed: 2.8, patrol: 13 },
      { type: 'goose', altitude: 8.6, x: -2, z: -15, speed: 3.6, patrol: 15 }
    ],
    ambient: [],
    // 16 swarm birds in 4 loose clusters, behind and around the 3 objective birds.
    swarm: {
      scoreValue: 60,
      palette: [0xfff8e8, 0xf6c9a8, 0xd3ece6, 0xf5b73b, 0xf2a7b5],
      clusters: [
        { x: -6, z: -16, altitude: 7.2, patrol: 14, speed: 2.2, size: 4 },
        { x: 8, z: -19, altitude: 10.4, patrol: 16, speed: -2.6, size: 5 },
        { x: 0, z: -23, altitude: 13.6, patrol: 18, speed: 2.0, size: 4 },
        { x: -12, z: -13, altitude: 5.4, patrol: 12, speed: -1.8, size: 3, spread: 1.3 }
      ]
    },
    wind: { base: 0.4, gust: 0.4, frequency: 0.1 },
    assist: { hitTolerance: 0.9 },
    biome: 'garden',
    sky: 'garden',
    isFinale: false,
    isBonus: false,
    starHints: ['Clear the level', 'Use 4 sheets or fewer', 'Land a crease chain of 3'],
    checkStars: ({ objectiveMet, sheetsUsed, bestChain }) => {
      if (!objectiveMet) return 0;
      let stars = 1;
      if (sheetsUsed <= 4) stars++;
      if (bestChain >= 3) stars++;
      return stars;
    }
  },
  {
    id: 'terminal-one',
    title: 'Final Boarding Call',
    location: 'Terminal 1 Observation Deck',
    description: 'Blue hour on the airport deck. Baggage trains, a jumpy Follow-Me car and flight FL-404 on final approach.',
    icon: '🛫',
    objective: 'Down the FL-404 airliner and 2 seagulls',
    maxSheets: 6,
    targetAction: 'hit_birds',
    requiredTargetCount: 3,
    targetBirdTypes: ['seagull', 'airplane'],
    // Between the garden and the rooftop: patrolling gulls inside the aim view, a slower FL-404 than
    // the Skyline lane and a mild headwind.
    spawns: [
      { type: 'seagull', altitude: 5.8, x: -10, z: -15, speed: 3.4, patrol: 14 },
      { type: 'seagull', altitude: 8.4, x: 12, z: -18, speed: 3.8, patrol: 15 },
      { type: 'airplane', altitude: 19, x: -30, z: -34, speed: 7.5 }
    ],
    ambient: [],
    // 16 apron pigeons in 4 clusters over the baggage lanes.
    swarm: {
      scoreValue: 70,
      palette: [0xfff8e8, 0xd6dcf5, 0xf2c2c8, 0xf5b73b, 0xa8c4e8],
      clusters: [
        { x: -8, z: -18, altitude: 7.6, patrol: 15, speed: 2.4, size: 4 },
        { x: 9, z: -22, altitude: 11.2, patrol: 17, speed: -2.8, size: 5 },
        { x: 0, z: -27, altitude: 14.4, patrol: 19, speed: 2.1, size: 4 },
        { x: -13, z: -14, altitude: 5.2, patrol: 12, speed: -1.9, size: 3, spread: 1.3 }
      ]
    },
    wind: { base: 1.4, gust: 1.2, frequency: 0.15 },
    assist: { hitTolerance: 0.6 },
    biome: 'terminal1',
    sky: 'terminal1',
    isFinale: false,
    isBonus: false,
    starHints: ['Clear the level', 'Use 4 sheets or fewer', 'Land 3 Perfect creases'],
    checkStars: ({ objectiveMet, sheetsUsed, perfectCreases }) => {
      if (!objectiveMet) return 0;
      let stars = 1;
      if (sheetsUsed <= 4) stars++;
      if (perfectCreases >= 3) stars++;
      return stars;
    }
  },
  {
    // GIMME-104: closed interior world. Everything flies under the 10.5 m ceiling and patrols
    // inside the ±20 m room, so spawns are lower, slower and closer than outdoors.
    id: 'hype-lab',
    title: 'Hype Lab',
    location: 'AI Start-up Office',
    description: 'Neon evening in an open-plan AI start-up. Rogue courier drones, a Roomba with ambitions and an "AGI" demo that is always two weeks away.',
    icon: '🧠',
    objective: 'Ground 3 courier drones',
    maxSheets: 6,
    targetAction: 'hit_birds',
    requiredTargetCount: 3,
    targetBirdTypes: ['drone'],
    spawns: [
      { type: 'drone', altitude: 5.2, x: -8, z: -9, speed: 3.4, patrol: 12 },
      { type: 'drone', altitude: 7.4, x: 7, z: -13, speed: 3.9, patrol: 13 },
      { type: 'drone', altitude: 4.4, x: 3, z: -7, speed: 3.0, patrol: 10 }
    ],
    ambient: [],
    // 16 origami birds in 4 knots under the ceiling, between the desks and the neon sign.
    swarm: {
      scoreValue: 90,
      palette: [0xfff8e8, 0xffc2cc, 0xc9fff6, 0xf5b73b, 0xe8735d],
      clusters: [
        { x: -6, z: -11, altitude: 6.4, patrol: 12, speed: 2.2, size: 4 },
        { x: 6, z: -15, altitude: 8.2, patrol: 13, speed: -2.5, size: 5 },
        { x: 0, z: -17, altitude: 7.0, patrol: 14, speed: 1.9, size: 4 },
        { x: -10, z: -14, altitude: 5.2, patrol: 9, speed: -1.7, size: 3, spread: 1.2 }
      ]
    },
    // Air-conditioning draft instead of weather.
    wind: { base: 0.5, gust: 0.4, frequency: 0.28 },
    assist: { hitTolerance: 0.5 },
    biome: 'hypeLab',
    sky: 'hypeLab',
    isFinale: false,
    isBonus: false,
    starHints: ['Clear the level', 'Use 4 sheets or fewer', 'Land a crease chain of 4'],
    checkStars: ({ objectiveMet, sheetsUsed, bestChain }) => {
      if (!objectiveMet) return 0;
      let stars = 1;
      if (sheetsUsed <= 4) stars++;
      if (bestChain >= 4) stars++;
      return stars;
    }
  },
  {
    // GIMME-109: data centre on floating cloud islands at neon night, the last world before
    // the finale. Objective targets patrol between the islands; the bonus gags sit on them.
    id: 'the-cloud',
    title: 'Cloud Nine',
    location: 'The Cloud Data Centre',
    description: 'Neon night above the cloud sea. Server racks on floating islands, a turbo-happy cooling pod and an "AGI" core that glows with confidence.',
    icon: '☁️',
    objective: 'Ground 2 courier drones and the origami crane',
    maxSheets: 6,
    targetAction: 'hit_birds',
    requiredTargetCount: 3,
    targetBirdTypes: ['drone', 'goose'],
    spawns: [
      { type: 'drone', altitude: 7.6, x: -10, z: -16, speed: 4.2, patrol: 14 },
      { type: 'drone', altitude: 10.6, x: 11, z: -20, speed: 4.6, patrol: 15 },
      { type: 'goose', altitude: 13.2, x: 0, z: -27, speed: 4.0, patrol: 17 }
    ],
    ambient: [],
    // 18 neon origami birds in 4 clusters between the islands.
    swarm: {
      scoreValue: 100,
      palette: [0xfff8e8, 0xc9fff6, 0xffc2e2, 0xf5b73b, 0xb8b2ff],
      clusters: [
        { x: -8, z: -18, altitude: 8.4, patrol: 15, speed: 2.5, size: 5 },
        { x: 9, z: -23, altitude: 12.2, patrol: 17, speed: -2.9, size: 5 },
        { x: 0, z: -30, altitude: 16.0, patrol: 19, speed: 2.2, size: 4 },
        { x: -12, z: -14, altitude: 6.0, patrol: 12, speed: -1.9, size: 4, spread: 1.3 }
      ]
    },
    // Updraft from the cooling pods: steady drift to the left with gusts.
    wind: { base: -1.8, gust: 1.8, frequency: 0.2 },
    assist: { hitTolerance: 0.5 },
    biome: 'theCloud',
    sky: 'theCloud',
    isFinale: false,
    isBonus: false,
    starHints: ['Clear the level', 'Use 4 sheets or fewer', 'Land 4 Perfect creases'],
    checkStars: ({ objectiveMet, sheetsUsed, perfectCreases }) => {
      if (!objectiveMet) return 0;
      let stars = 1;
      if (sheetsUsed <= 4) stars++;
      if (perfectCreases >= 4) stars++;
      return stars;
    }
  },
  {
    id: 'one-more-thing',
    title: 'One More Thing',
    location: 'Apple Park HQ',
    description: 'The Spaceship. The keynote. The iPhone Duo. Break its Ceramic Shield, dodge the Unfold Ray, fold it for good.',
    icon: '📱',
    objective: 'Defeat the iPhone Duo',
    maxSheets: 14,
    targetAction: 'defeat_boss',
    requiredTargetCount: 1,
    targetBirdTypes: ['iphone_duo'],
    spawns: [
      { type: 'iphone_duo', altitude: 17, x: 0, z: -26, speed: 3.2 }
    ],
    ambient: [],
    wind: { base: 1.2, gust: 1.4, frequency: 0.16 },
    biome: 'applePark',
    sky: 'applePark',
    isFinale: true,
    isBonus: false,
    starHints: ['Defeat the iPhone Duo', 'Use 10 sheets or fewer', 'Interrupt 1 Unfold Ray'],
    checkStars: ({ objectiveMet, sheetsUsed, rayInterrupts }) => {
      if (!objectiveMet) return 0;
      let stars = 1;
      if (sheetsUsed <= 10) stars++;
      if (rayInterrupts >= 1) stars++;
      return stars;
    }
  },
  {
    // GIMME-109: the rooftop left the main campaign for the 5-world line-up. As a bonus level
    // after the finale it unlocks with the finale clear and keeps its id (old progress stays).
    id: 'skyline-express',
    title: 'Skyline Express',
    location: 'Downtown Rooftop',
    description: 'Golden hour, 300 m up. Gusty crosswinds, courier drones and flight FL-404 on final approach.',
    icon: '🌆',
    objective: 'Down the FL-404 airliner and 2 drones',
    maxSheets: 6,
    targetAction: 'hit_birds',
    requiredTargetCount: 3,
    targetBirdTypes: ['drone', 'airplane'],
    spawns: [
      { type: 'drone', altitude: 9, x: -16, z: -18, speed: 6.5 },
      { type: 'drone', altitude: 13, x: 18, z: -20, speed: 7.2 },
      { type: 'airplane', altitude: 22, x: -30, z: -30, speed: 9.0 }
    ],
    ambient: [
      { type: 'seagull', altitude: 7, x: 6, z: -14, speed: 5.0 }
    ],
    // 18 rooftop pigeons in 4 clusters between the drones and the airliner lane.
    swarm: {
      scoreValue: 80,
      palette: [0xfff8e8, 0xe9c9a0, 0xc9d7e6, 0xf5b73b, 0xe98f7a],
      clusters: [
        { x: -10, z: -20, altitude: 11, patrol: 18, speed: 3.0, size: 5 },
        { x: 10, z: -24, altitude: 15, patrol: 20, speed: -3.4, size: 5 },
        { x: 0, z: -17, altitude: 7.5, patrol: 14, speed: 2.6, size: 4 },
        { x: -4, z: -29, altitude: 19, patrol: 22, speed: -2.4, size: 4 }
      ]
    },
    wind: { base: -3.2, gust: 2.6, frequency: 0.22 },
    biome: 'skyline',
    sky: 'skyline',
    isFinale: false,
    isBonus: true,
    starHints: ['Clear the level', 'Use 4 sheets or fewer', 'Land 2 Perfect Focus shots'],
    checkStars: ({ objectiveMet, sheetsUsed, focusPerfects }) => {
      if (!objectiveMet) return 0;
      let stars = 1;
      if (sheetsUsed <= 4) stars++;
      if (focusPerfects >= 2) stars++;
      return stars;
    }
  }
];

// ---------------------------------------------------------------------------
// Registry lookups: everything that used to compare level numbers goes through these.
// ---------------------------------------------------------------------------

export function getLevel(id: string): CampaignLevel | undefined {
  return CAMPAIGN_LEVELS.find((l) => l.id === id);
}

/** First level of the campaign (fresh saves start here). */
export function firstLevel(): CampaignLevel {
  return CAMPAIGN_LEVELS.find((l) => !l.isBonus) ?? CAMPAIGN_LEVELS[0];
}

/** The boss finale (also what the B debug key jumps to). */
export function finaleLevel(): CampaignLevel | undefined {
  return CAMPAIGN_LEVELS.find((l) => l.isFinale);
}

/** 1-based position among the main levels; null for bonus levels. */
export function levelNumber(level: CampaignLevel): number | null {
  if (level.isBonus) return null;
  return CAMPAIGN_LEVELS.filter((l) => !l.isBonus).indexOf(level) + 1;
}

/** "Level 2" or "Bonus". */
export function levelLabel(level: CampaignLevel): string {
  const n = levelNumber(level);
  return n === null ? 'Bonus' : `Level ${n}`;
}

/** "Level 2 · Downtown Rooftop". */
export function levelSubtitle(level: CampaignLevel): string {
  return `${levelLabel(level)} · ${level.location}`;
}

/** Main level after `level` (bonus levels have none: they return to the campaign via the level select). */
export function nextMainLevel(level: CampaignLevel): CampaignLevel | undefined {
  if (level.isBonus) return undefined;
  const idx = CAMPAIGN_LEVELS.indexOf(level);
  return CAMPAIGN_LEVELS.slice(idx + 1).find((l) => !l.isBonus);
}

/**
 * Levels a clear of `level` unlocks: the next main level plus the bonus levels that sit between
 * the two in the registry.
 */
export function levelsUnlockedBy(level: CampaignLevel): CampaignLevel[] {
  const idx = CAMPAIGN_LEVELS.indexOf(level);
  if (idx < 0) return [];
  const out: CampaignLevel[] = [];
  for (const l of CAMPAIGN_LEVELS.slice(idx + 1)) {
    out.push(l);
    if (!l.isBonus) break;
  }
  return out;
}

/** Main level whose clear unlocks `level` (the closest main level before it); undefined for the first one. */
export function unlockedByLevel(level: CampaignLevel): CampaignLevel | undefined {
  const idx = CAMPAIGN_LEVELS.indexOf(level);
  return idx > 0 ? CAMPAIGN_LEVELS.slice(0, idx).reverse().find((l) => !l.isBonus) : undefined;
}

const freshProgress = (level: CampaignLevel): LevelProgress => ({
  stars: 0,
  highscore: 0,
  unlocked: level === firstLevel()
});

/** Level ids from a stored list; anything that is not an array of strings/numbers is dropped. */
const readIdList = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((v) => typeof v === 'string' || typeof v === 'number').map(String) : [];

/** Read the GIMME-95 intro helper key; a corrupt value counts as empty. */
function readLegacyIntroSeen(): string[] {
  const raw = safeLocalStorage.getItem(LEGACY_INTRO_SEEN_KEY);
  if (!raw) return [];
  try {
    return readIdList(JSON.parse(raw));
  } catch {
    return [];
  }
}

const readProgress = (raw: unknown): Partial<LevelProgress> | null =>
  raw && typeof raw === 'object' ? (raw as Partial<LevelProgress>) : null;

/**
 * Turn a v2 save (`{ "1": {...}, "2": {...} }`) into v3 level entries. Foil was never saved in v2:
 * a level highscore of 1,500+ proves the player crossed the threshold, so that counts as unlocked.
 * @internal exported for tests
 */
export function migrateV2Save(v2: unknown, foilScore: number): CampaignSave {
  const save: CampaignSave = { version: 3, levels: {}, foilUnlocked: false, introSeen: [] };
  if (!v2 || typeof v2 !== 'object') return save;
  for (const [num, id] of Object.entries(LEGACY_V2_LEVEL_IDS)) {
    const p = readProgress((v2 as Record<string, unknown>)[num]);
    if (!p) continue;
    save.levels[id] = { stars: Number(p.stars) || 0, highscore: Number(p.highscore) || 0, unlocked: Boolean(p.unlocked) };
    if (save.levels[id].highscore >= foilScore) save.foilUnlocked = true;
  }
  return save;
}

export class CampaignProgressManager {
  /** Score that unlocks the aluminium foil for good. */
  public static readonly FOIL_UNLOCK_SCORE = 1500;

  private static cache: CampaignSave | null = null;

  /** Load (and if needed migrate) the save. Every registry level gets an entry. */
  private static load(): CampaignSave {
    if (this.cache) return this.cache;

    let stored: CampaignSave | null = null;
    const raw = safeLocalStorage.getItem(CAMPAIGN_STORAGE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.version === 3 && parsed.levels && typeof parsed.levels === 'object') {
          stored = {
            version: 3,
            levels: parsed.levels,
            foilUnlocked: Boolean(parsed.foilUnlocked),
            introSeen: readIdList(parsed.introSeen)
          };
        }
      } catch {
        // Corrupt v3 save: fall through to the v2 migration / a fresh start.
      }
    }

    let migrated = false;
    if (!stored) {
      const legacy = safeLocalStorage.getItem(LEGACY_CAMPAIGN_STORAGE_KEY_V2);
      if (legacy) {
        try {
          stored = migrateV2Save(JSON.parse(legacy), this.FOIL_UNLOCK_SCORE);
          migrated = true;
        } catch {
          // Corrupt v2 save: start fresh.
        }
      }
    }

    const save: CampaignSave = {
      version: 3,
      levels: {},
      foilUnlocked: stored?.foilUnlocked ?? false,
      introSeen: stored?.introSeen ?? []
    };
    // Take over intros recorded by the GIMME-95 helper key (union, no duplicates).
    const hadLegacyIntros = safeLocalStorage.getItem(LEGACY_INTRO_SEEN_KEY) !== null;
    const legacyIntros = readLegacyIntroSeen();
    if (legacyIntros.length) save.introSeen = [...new Set([...save.introSeen, ...legacyIntros])];
    // Keep entries of levels this build does not know (yet): a rollback must not wipe them.
    if (stored) {
      for (const [id, p] of Object.entries(stored.levels)) {
        const r = readProgress(p);
        if (r) save.levels[id] = { stars: Number(r.stars) || 0, highscore: Number(r.highscore) || 0, unlocked: Boolean(r.unlocked) };
      }
    }
    for (const lvl of CAMPAIGN_LEVELS) {
      const p = save.levels[lvl.id] ?? freshProgress(lvl);
      if (lvl === firstLevel()) p.unlocked = true;
      save.levels[lvl.id] = p;
    }
    // A main level added in a later build (e.g. Terminal 1 between garden and rooftop) must not
    // lock a player out of a path they already walked: open it if a later main level is open.
    if (stored) {
      CAMPAIGN_LEVELS.forEach((lvl, i) => {
        if (lvl.isBonus || stored!.levels[lvl.id]) return;
        if (CAMPAIGN_LEVELS.slice(i + 1).some((l) => !l.isBonus && save.levels[l.id]?.unlocked)) save.levels[lvl.id].unlocked = true;
      });
      // A reordered registry (GIMME-109: rooftop moved to the bonus shelf, Hype Lab now follows
      // Terminal 1) must not strand a player: whatever a cleared level unlocks today is open.
      for (const lvl of CAMPAIGN_LEVELS) {
        if ((save.levels[lvl.id]?.stars ?? 0) < 1) continue;
        for (const next of levelsUnlockedBy(lvl)) save.levels[next.id].unlocked = true;
      }
    }

    this.cache = save;
    // The v2 key stays untouched as a backup; v3 is written once so the migration runs only once.
    // The intro helper key goes away once its ids are safely in v3.
    if (migrated || hadLegacyIntros) this.persist();
    if (hadLegacyIntros) safeLocalStorage.removeItem(LEGACY_INTRO_SEEN_KEY);
    return save;
  }

  private static persist() {
    if (this.cache) safeLocalStorage.setItem(CAMPAIGN_STORAGE_KEY, JSON.stringify(this.cache));
  }

  /** Progress per level id. */
  public static loadProgress(): Record<string, LevelProgress> {
    return this.load().levels;
  }

  public static saveLevelCompletion(
    levelId: string,
    earnedStars: number,
    score: number
  ): { isNewRecord: boolean; newlyUnlockedLevel?: string } {
    const progress = this.loadProgress();
    const current = progress[levelId] || { stars: 0, highscore: 0, unlocked: true };

    const isNewRecord = score > current.highscore || earnedStars > current.stars;
    current.stars = Math.max(current.stars, earnedStars);
    current.highscore = Math.max(current.highscore, score);
    progress[levelId] = current;

    let newlyUnlockedLevel: string | undefined;
    const level = getLevel(levelId);
    if (earnedStars >= 1 && level) {
      for (const next of levelsUnlockedBy(level)) {
        const p = progress[next.id];
        if (p && !p.unlocked) {
          p.unlocked = true;
          // Report the main level: that is where "Next level" goes.
          if (!next.isBonus || !newlyUnlockedLevel) newlyUnlockedLevel = next.id;
        }
      }
    }

    this.persist();
    return { isNewRecord, newlyUnlockedLevel };
  }

  public static isFoilUnlocked(): boolean {
    return this.load().foilUnlocked;
  }

  /** Persist the foil unlock. Returns true only the first time. */
  public static unlockFoil(): boolean {
    const save = this.load();
    if (save.foilUnlocked) return false;
    save.foilUnlocked = true;
    this.persist();
    return true;
  }

  /** True once the intro flyover of `levelId` has played. */
  public static hasSeenIntro(levelId: string): boolean {
    return this.load().introSeen.includes(levelId);
  }

  public static markIntroSeen(levelId: string): void {
    const save = this.load();
    if (save.introSeen.includes(levelId)) return;
    save.introSeen.push(levelId);
    this.persist();
  }

  /** Forget all seen intros: every level plays its flyover again on the next visit. @internal tests */
  public static resetIntros(): void {
    const save = this.load();
    save.introSeen = [];
    this.persist();
  }

  public static unlockAll(): void {
    const progress = this.loadProgress();
    for (const lvl of CAMPAIGN_LEVELS) {
      if (progress[lvl.id]) progress[lvl.id].unlocked = true;
    }
    this.persist();
  }

  /**
   * Wipe the campaign (v3 and the v2 backup, otherwise the next load would migrate it back).
   * Seen intros survive: replaying flyovers is a separate menu action (`resetIntros`).
   */
  public static resetProgress(): void {
    const introSeen = [...this.load().introSeen];
    this.cache = null;
    safeLocalStorage.removeItem(CAMPAIGN_STORAGE_KEY);
    safeLocalStorage.removeItem(LEGACY_CAMPAIGN_STORAGE_KEY_V2);
    const save = this.load();
    save.introSeen = introSeen;
    if (introSeen.length) this.persist();
  }

  /** Drop the in-memory copy so the next read comes from storage. @internal tests */
  public static reloadFromStorage(): void {
    this.cache = null;
  }
}
