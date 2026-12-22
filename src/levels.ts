import type { BirdType } from './models/birds';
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
export type SkyKey = 'garden' | 'skyline' | 'applePark';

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
  id: number;
  title: string;
  subtitle: string;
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
  wind: WindConfig;
  /** Optional fairness help for manual aiming (extra contact radius in metres). */
  assist?: { hitTolerance: number };
  sky: SkyKey;
  starHints: [string, string, string];
  checkStars: (stats: StarStats) => number;
}

export interface LevelProgress {
  stars: number;
  highscore: number;
  unlocked: boolean;
}

export const CAMPAIGN_STORAGE_KEY = 'foldtality_campaign_v2';

export const CAMPAIGN_LEVELS: CampaignLevel[] = [
  {
    id: 1,
    title: 'Backyard Blitz',
    subtitle: 'Level 1 · Suburban Garden',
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
    wind: { base: 0.4, gust: 0.4, frequency: 0.1 },
    assist: { hitTolerance: 0.9 },
    sky: 'garden',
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
    id: 2,
    title: 'Skyline Express',
    subtitle: 'Level 2 · Downtown Rooftop',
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
    wind: { base: -3.2, gust: 2.6, frequency: 0.22 },
    sky: 'skyline',
    starHints: ['Clear the level', 'Use 4 sheets or fewer', 'Land 2 Perfect Focus shots'],
    checkStars: ({ objectiveMet, sheetsUsed, focusPerfects }) => {
      if (!objectiveMet) return 0;
      let stars = 1;
      if (sheetsUsed <= 4) stars++;
      if (focusPerfects >= 2) stars++;
      return stars;
    }
  },
  {
    id: 3,
    title: 'One More Thing',
    subtitle: 'Level 3 · Apple Park HQ',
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
    sky: 'applePark',
    starHints: ['Defeat the iPhone Duo', 'Use 10 sheets or fewer', 'Interrupt 1 Unfold Ray'],
    checkStars: ({ objectiveMet, sheetsUsed, rayInterrupts }) => {
      if (!objectiveMet) return 0;
      let stars = 1;
      if (sheetsUsed <= 10) stars++;
      if (rayInterrupts >= 1) stars++;
      return stars;
    }
  }
];

export class CampaignProgressManager {
  private static progressCache: Record<number, LevelProgress> | null = null;

  public static loadProgress(): Record<number, LevelProgress> {
    if (this.progressCache) return this.progressCache;

    const initial: Record<number, LevelProgress> = {};
    for (const lvl of CAMPAIGN_LEVELS) {
      initial[lvl.id] = { stars: 0, highscore: 0, unlocked: lvl.id === 1 };
    }

    const stored = safeLocalStorage.getItem(CAMPAIGN_STORAGE_KEY);
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        for (const lvl of CAMPAIGN_LEVELS) {
          const p = parsed[lvl.id];
          if (p) {
            initial[lvl.id] = {
              stars: p.stars || 0,
              highscore: p.highscore || 0,
              unlocked: lvl.id === 1 || Boolean(p.unlocked)
            };
          }
        }
      } catch {
        // Corrupt save: start fresh.
      }
    }

    this.progressCache = initial;
    return this.progressCache;
  }

  public static saveLevelCompletion(
    levelId: number,
    earnedStars: number,
    score: number
  ): { isNewRecord: boolean; newlyUnlockedLevel?: number } {
    const progress = this.loadProgress();
    const current = progress[levelId] || { stars: 0, highscore: 0, unlocked: true };

    const isNewRecord = score > current.highscore || earnedStars > current.stars;
    current.stars = Math.max(current.stars, earnedStars);
    current.highscore = Math.max(current.highscore, score);
    progress[levelId] = current;

    let newlyUnlockedLevel: number | undefined;
    const next = progress[levelId + 1];
    if (earnedStars >= 1 && next && !next.unlocked) {
      next.unlocked = true;
      newlyUnlockedLevel = levelId + 1;
    }

    safeLocalStorage.setItem(CAMPAIGN_STORAGE_KEY, JSON.stringify(progress));
    return { isNewRecord, newlyUnlockedLevel };
  }

  public static unlockAll(): void {
    const progress = this.loadProgress();
    for (const lvl of CAMPAIGN_LEVELS) {
      if (progress[lvl.id]) progress[lvl.id].unlocked = true;
    }
    safeLocalStorage.setItem(CAMPAIGN_STORAGE_KEY, JSON.stringify(progress));
  }

  public static resetProgress(): void {
    this.progressCache = null;
    safeLocalStorage.removeItem(CAMPAIGN_STORAGE_KEY);
    this.loadProgress();
  }
}
