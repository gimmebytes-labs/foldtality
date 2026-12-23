import type * as THREE from 'three';
import type { BirdData } from '../models/birds';
import type { CreaseQuality } from '../models/paper';
import type { SpecialTarget } from '../models/biomes/types';
import type { CampaignLevel } from '../levels';
import type { BossPhase } from '../boss';

export type GamePhase = 'folding' | 'aiming' | 'flying';

export interface TargetItem {
  id: string;
  kind: string;
  name: string;
  position: THREE.Vector3;
  speed: number;
  bird?: BirdData;
  special?: SpecialTarget;
}

export interface GameState {
  score: number;
  birdsHitCount: number;
  bestCombo: number;
  currentCombo: number;
  paperCount: number;
}

export type BannerTone = 'hit' | 'gold' | 'boss' | 'warn' | 'fail' | 'info';

export type GameEvent =
  | { type: 'banner'; title: string; sub: string; tone: BannerTone; points?: string; duration?: number }
  | { type: 'fold-hold'; beatMs: number; perfectStart: number; goodStart: number }
  | { type: 'fold-burst'; count: number; quality: CreaseQuality; chain: number }
  | { type: 'crease-result'; quality: CreaseQuality; chain: number }
  | { type: 'tear' }
  | { type: 'level-start'; level: CampaignLevel }
  | { type: 'level-complete'; level: CampaignLevel; stars: number; score: number; isNewRecord: boolean; newlyUnlocked?: string }
  | { type: 'level-failed'; level: CampaignLevel; reason: string }
  | { type: 'boss-phase'; phase: BossPhase }
  /** Bossfight 2.0 (GIMME-99): the iPhone Duo brags / panics. */
  | { type: 'boss-callout'; text: string; tone: 'paper' | 'water' | 'sand' }
  | { type: 'ray-warning' }
  | { type: 'ray-fire'; hitPlayer: boolean }
  | { type: 'focus-release'; accuracy: number; perfect: boolean }
  | { type: 'storm'; state: 'ready' | 'active' | 'ended' }
  | { type: 'foil-unlocked' }
  | { type: 'rocket'; state: 'armed' | 'launched' }
  | { type: 'foldtality'; state: 'ready' | 'off' | 'takedown' | 'impact' }
  /** CinematicDirector: a shot started (chained shots too) or the whole chain ended. */
  | { type: 'cinematic'; state: 'start' | 'end'; shotId: string };
