import * as THREE from 'three';
import confetti from 'canvas-confetti';
import { BossController, PHASE_INFO } from '../boss';
import type { BirdData, BirdManager } from '../models/birds';
import type { Environment } from '../models/environment';
import type { PaperSheet } from '../models/paper';
import type { PostFX } from '../postfx';
import type { FXSystem } from '../fx';
import { sound } from '../sound';
import { BossArsenal } from './bossArsenal';
import type { CameraRig } from './cameraRig';
import type { GameEvent, GamePhase, GameState } from './types';

/** The slice of the game facade the boss fight needs. Keeps this module free of FoldtalityGame. */
export interface BossEncounterHost {
  readonly scene: THREE.Scene;
  readonly fx: FXSystem;
  readonly postfx: PostFX;
  readonly rig: CameraRig;
  readonly birdManager: BirdManager;
  readonly environment: Environment;
  readonly paper: PaperSheet;
  readonly state: GameState;
  readonly phase: GamePhase;
  readonly chain: number;
  readonly lastShotPerfect: boolean;
  emit(e: GameEvent): void;
  stats(): void;
  freeze(seconds: number): void;
  /** Level-scoped timeout; dropped when the level restarts. */
  schedule(fn: () => void, ms: number): number;
  slowMo(scale: number, seconds: number): void;
  impactJuice(pos: THREE.Vector3, weight: number, color: number, cinematic?: boolean): void;
  shotDamage(): number;
  /** Score a hit through the hit chain / Paper Storm multipliers (spawns the points popup). */
  scoreHit(pos: THREE.Vector3, base: number, source: 'boss', fromPaper?: boolean): number;
  /** Mark the current flight as having hit something. */
  markTargetHit(): void;
  /** The boss is down: the level objective is met. */
  completeObjective(): void;
  /** Flatten the sheet lying on the table (Unfold Ray). Returns the folds lost. */
  unfoldTableSheet(): number;
}

/** A hit that is not the thrown sheet (Paper Storm auto-dart). */
export interface BossShotOverride {
  pos: THREE.Vector3;
  velocity: THREE.Vector3;
  folds: number;
  focusPerfect: boolean;
  baseDamage: number;
  /** No banners, no flight bookkeeping (rapid fire). */
  quiet: boolean;
}

/** Wires the BossController into the game: hits, phase changes, Unfold Ray and the finale. */
export class BossEncounter {
  public controller: BossController | null = null;
  /** Bossfight 2.0 (GIMME-99): stage ammo (paper/foil → water → sandblaster) and its effects. */
  public readonly arsenal: BossArsenal;

  private host: BossEncounterHost;

  constructor(host: BossEncounterHost) {
    this.host = host;
    this.arsenal = new BossArsenal(host);
  }

  /** Create a controller for the level's boss bird (or none if the level has no boss). */
  public setup() {
    this.controller?.dispose();
    this.controller = null;
    const h = this.host;
    const bird = h.birdManager.birds.find((b) => b.type === 'iphone_duo');
    if (!bird) {
      this.arsenal.attach(null);
      return;
    }
    const boss = new BossController(h.scene, h.fx, bird, new THREE.Vector3(0, 1.26, 0));
    boss.onPhaseChange = (phase) => {
      h.environment.peekBiome('applePark')?.setAlertLevel(phase - 1);
      h.emit({ type: 'boss-phase', phase });
      this.arsenal.onStage(phase);
      h.rig.addTrauma(0.6);
      h.postfx.flash(phase === 3 ? 0xe8b060 : 0x5cc4f2, 0.35);
      h.postfx.inkFrame(0.2);
      h.stats();
    };
    boss.onRayCharge = () => h.emit({ type: 'ray-warning' });
    boss.onRayFire = () => this.onUnfoldRay();
    boss.onRayInterrupted = () => h.stats();
    this.controller = boss;
    this.arsenal.attach(boss);
  }

  public onBossHit(bird: BirdData, shot?: BossShotOverride) {
    const boss = this.controller;
    if (!boss) return;
    const h = this.host;
    const quiet = shot?.quiet ?? false;
    const pos = shot ? shot.pos.clone() : h.paper.mesh.position.clone();
    const velocity = shot ? shot.velocity.clone() : h.paper.velocity.clone();
    const result = boss.resolveHit({
      baseDamage: shot?.baseDamage ?? h.shotDamage(),
      folds: shot?.folds ?? h.paper.folds,
      focusPerfect: shot?.focusPerfect ?? h.lastShotPerfect,
      impactPos: pos,
      velocity
    });
    if (!shot) h.markTargetHit();

    if (result.blocked) {
      if (quiet) {
        h.fx.floatText(pos, 'BLOCKED', 'ft-block', 0.6);
        return;
      }
      h.freeze(0.08);
      h.rig.addTrauma(0.3);
      h.fx.floatText(pos, 'BLOCKED', 'ft-block', 1.0);
      h.emit({ type: 'banner', title: '🛡️ KEYNOTE SHIELD', sub: PHASE_INFO[1].hint, tone: 'warn', points: 'NO DAMAGE', duration: 2200 });
      h.paper.velocity.multiplyScalar(-0.3);
      return;
    }

    const damage = Math.min(4, result.damage, this.arsenal.stageDamageCap());
    // Stage effects first: the hit lands in the stage it was thrown in (water / sand).
    this.arsenal.onHit(pos, velocity, damage, quiet);
    const destroyed = h.birdManager.hitBird(bird, velocity, damage);
    // The boss is the biggest thing in the sky: the hardest camera kick in the game.
    const weight = Math.min(1, 0.75 + damage * 0.06);
    h.impactJuice(pos, quiet ? 0.55 : weight, result.weakSpot ? 0xffd34d : 0xff4d8d, !quiet);
    if (!quiet) h.slowMo(0.25, 0.7);
    // Folds still pay off here through damage (shotDamage); the score runs through the hit chain.
    const points = h.scoreHit(pos.clone().add(new THREE.Vector3(0, 2.2, 0)), 1500 * damage * (result.interrupted ? 2 : 1), 'boss', !shot);
    h.fx.floatText(pos, `-${damage}`, result.weakSpot ? 'ft-crit ft-big' : 'ft-dmg ft-big', 1.3);
    if (result.label) h.fx.floatText(pos.clone().add(new THREE.Vector3(0, 1.5, 0)), result.label, 'ft-gold', 1.2);

    if (destroyed) {
      this.startFinale(bird);
      return;
    }
    boss.syncPhase();
    if (quiet) return;
    const ammo = this.arsenal.flightAmmo;
    const direct = ammo === 'water' ? '💦 SPLASH HIT!' : ammo === 'sand' ? '⏳ SANDBLASTED!' : '💥 DIRECT HIT!';
    const title = result.interrupted ? '⚡ RAY INTERRUPTED!' : result.weakSpot ? '💥 WEAK SPOT CRIT!' : direct;
    h.emit({ type: 'banner', title, sub: `${damage} damage · ${boss.hp}/${bird.maxHealth} HP left`, tone: 'boss', points: `+${points.toLocaleString('en-US')}`, duration: 1600 });
  }

  /**
   * FOLDTALITY takedown (GIMME-95): the Paper Rocket reached the hinge. Whatever HP is left
   * goes at once; the camera belongs to the CinematicDirector, so no impact camera here.
   */
  public foldtalityFinish(bird: BirdData, pos: THREE.Vector3, velocity: THREE.Vector3) {
    const boss = this.controller;
    if (!boss || !bird.alive) return;
    const h = this.host;
    const damage = Math.max(1, boss.hp);
    h.markTargetHit();
    h.birdManager.hitBird(bird, velocity, damage);
    h.impactJuice(pos, 1, 0xffd34d, false);
    const points = h.scoreHit(pos.clone().add(new THREE.Vector3(0, 2.2, 0)), 1500 * damage * 2, 'boss', true);
    h.fx.floatText(pos, `-${damage}`, 'ft-crit ft-big', 1.3);
    h.fx.floatText(pos.clone().add(new THREE.Vector3(0, 1.5, 0)), 'HINGE CRITICAL', 'ft-gold', 1.2);
    this.startFinale(bird, `+${points.toLocaleString('en-US')}`);
  }

  /** The boss ray flattens whatever is lying on the table. */
  private onUnfoldRay() {
    const h = this.host;
    h.rig.addTrauma(0.7);
    h.postfx.flash(0xff2d7a, 0.45);
    h.postfx.kick(1.5);
    const onTable = h.phase !== 'flying';
    if (onTable && h.paper.folds > 0) {
      const lost = h.unfoldTableSheet();
      sound.playUnfold();
      h.fx.floatText(h.paper.mesh.position.clone(), 'UNFOLDED!', 'ft-bad ft-big', 1.4);
      h.emit({ type: 'banner', title: '📄 UNFOLDED!', sub: `The Unfold Ray flattened your ${lost}-fold sheet. Rude.`, tone: 'fail', duration: 2400 });
    } else if (!onTable) {
      h.emit({ type: 'banner', title: '😎 DODGED', sub: 'Your sheet was already airborne.', tone: 'info', duration: 1400 });
    }
    h.emit({ type: 'ray-fire', hitPlayer: onTable });
    h.stats();
  }

  private startFinale(bird: BirdData, foldtalityPoints?: string) {
    const h = this.host;
    h.completeObjective();
    h.rig.startFinale(bird.mesh.position);
    h.freeze(0.3);
    h.slowMo(0.25, 2.6);
    h.rig.addTrauma(1);
    h.postfx.flash(0xffffff, 0.8);
    h.postfx.kick(2.5);
    h.postfx.inkFrame(0.25);
    for (let i = 0; i < 4; i++) {
      h.schedule(() => {
        const p = h.rig.finalePoint.clone().add(new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4, 0));
        h.fx.shockwave(p, i % 2 ? 0xff2d55 : 0x7fe7ff, 10 + i * 4, 0.9);
        h.fx.burst(p, i % 2 ? 0xffd34d : 0xff4d8d, 140, 24, 0.8);
        sound.playImpact(1);
      }, 250 + i * 380);
    }
    for (let i = 0; i < 3; i++) {
      h.schedule(() => confetti({ particleCount: 160, spread: 120, startVelocity: 55, origin: { x: 0.2 + i * 0.3, y: 0.55 }, colors: ['#ff2d55', '#ffd60a', '#30d158', '#0a84ff', '#bf5af2', '#ffffff'] }), 600 + i * 450);
    }
    h.environment.peekBiome('applePark')?.setAlertLevel(2);
    const sub = foldtalityPoints
      ? 'Paper Rocket, straight into the hinge. The iPhone Duo folded itself shut. Forever.'
      : 'The iPhone Duo has been folded. Permanently.';
    h.emit({ type: 'banner', title: 'F O L D T A L I T Y', sub, tone: 'gold', points: foldtalityPoints ? `FOLDTALITY · ${foldtalityPoints}` : 'BOSS DEFEATED', duration: 4200 });
  }
}
