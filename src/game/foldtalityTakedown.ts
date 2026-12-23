import * as THREE from 'three';
import type { CinematicDirector, CinematicShot } from '../cinematicDirector';
import type { BossController } from '../boss';
import type { PaperSheet } from '../models/paper';
import type { FXSystem } from '../fx';
import type { PostFX } from '../postfx';
import { sound } from '../sound';
import type { CameraRig } from './cameraRig';
import type { GameClock } from './clock';
import type { GameEvent } from './types';

/** Boss HP at or below which the finisher unlocks (only in phase 3, "Overclocked"). */
export const FOLDTALITY_HP = 2;
/** Simulation speed while the rocket flies into the hinge. */
const TAKEDOWN_SLOWMO = 0.3;
/** Rocket reaches the hinge within this distance. */
const HINGE_REACH = 1.6;
/** Fully shut: a bit past the pocket-mode angle so the halves slam together. */
const SHUT_ANGLE = Math.PI * 0.5;
/** Blown open by the rocket for a beat before it slams shut. */
const BLOWN_OPEN_ANGLE = -0.35;

/** The slice of the game the takedown needs. */
export interface TakedownHost {
  readonly director: CinematicDirector;
  readonly clock: GameClock;
  readonly rig: CameraRig;
  readonly paper: PaperSheet;
  readonly fx: FXSystem;
  readonly postfx: PostFX;
  readonly boss: BossController | null;
  readonly levelEnded: boolean;
  emit(e: GameEvent): void;
  schedule(fn: () => void, ms: number): number;
  /** Apply the killing blow at the hinge and start the boss finale. */
  finishBoss(pos: THREE.Vector3, velocity: THREE.Vector3): void;
}

type TakedownState = 'idle' | 'ready' | 'chase' | 'collapse';

/**
 * FOLDTALITY takedown (GIMME-95): at 1-2 HP in phase 3 the prompt "FOLDTALITY READY" shows.
 * A Paper Rocket thrown then is handed to the CinematicDirector: slow-mo, the camera chases
 * the rocket straight into the hinge, and the iPhone Duo folds itself shut.
 */
export class FoldtalityTakedown {
  public state: TakedownState = 'idle';
  private host: TakedownHost;
  private targetAngle = SHUT_ANGLE;
  private animating = false;
  private chaseCam = new THREE.Vector3();
  private dir = new THREE.Vector3();

  constructor(host: TakedownHost) {
    this.host = host;
  }

  /** The finisher prompt is up: a rocket thrown now triggers the takedown. */
  public get isReady(): boolean {
    return this.state === 'ready';
  }

  /** The rocket is flying into the hinge under director control. */
  public get isChasing(): boolean {
    return this.state === 'chase';
  }

  /** Boss conditions for the finisher, independent of the announced state. */
  public conditionsMet(): boolean {
    const b = this.host.boss;
    return !!b && b.alive && b.phase === 3 && b.hp <= FOLDTALITY_HP && !this.host.levelEnded;
  }

  public reset() {
    if (this.state === 'ready') this.host.emit({ type: 'foldtality', state: 'off' });
    this.state = 'idle';
    this.animating = false;
  }

  /** Per frame: announce or withdraw the prompt, steer the dying phone's hinge. */
  public update(delta: number) {
    if (this.state === 'idle' && this.conditionsMet()) {
      this.state = 'ready';
      sound.playHingeMechanical();
      this.host.postfx.inkFrame(0.2);
      this.host.emit({ type: 'foldtality', state: 'ready' });
      this.host.emit({ type: 'banner', title: 'FOLDTALITY READY', sub: 'Land 3 Perfect releases in a row on one sheet. The Paper Rocket finishes it.', tone: 'boss', duration: 3200 });
    } else if (this.state === 'ready' && !this.conditionsMet()) {
      this.state = 'idle';
      this.host.emit({ type: 'foldtality', state: 'off' });
    }

    const model = this.host.boss?.boss.iphoneDuoModel;
    if (this.animating && model) {
      // The boss is dead, so BirdManager no longer animates the model: drive the hinge here.
      const k = Math.min(1, delta * (this.targetAngle === SHUT_ANGLE ? 9 : 14));
      model.applyFoldAngle(THREE.MathUtils.lerp(model.currentFoldAngle, this.targetAngle, k));
      model.targetFoldAngle = this.targetAngle;
    }
  }

  /** The rocket was just thrown while the prompt is up: hand the flight to the director. */
  public start() {
    if (this.state !== 'ready') return;
    const h = this.host;
    this.state = 'chase';
    h.clock.slowMo(TAKEDOWN_SLOWMO, 12);
    h.postfx.flash(0xffe3a3, 0.3);
    h.emit({ type: 'foldtality', state: 'takedown' });
    const paper = h.paper;
    const chase: CinematicShot = {
      id: 'foldtality-chase',
      skippable: false,
      keyframes: [{
        pos: () => {
          this.dir.copy(paper.velocity);
          if (this.dir.lengthSq() < 0.01) this.dir.set(0, 0, -1);
          this.dir.normalize();
          return this.chaseCam.copy(paper.mesh.position).addScaledVector(this.dir, -3.4).add(new THREE.Vector3(0.6, 0.9, 0));
        },
        look: () => this.hingePosition() ?? paper.mesh.position,
        duration: 0.3,
        // Hold until the takedown moves on (`advance()` / next `play()`) or aborts.
        hold: Infinity,
        fov: 46,
        label: { title: '🚀 FOLDTALITY', sub: 'Straight into the hinge.' }
      }]
    };
    h.director.play(chase);
  }

  /** Where the rocket steers during the chase (the hinge core). */
  public hingePosition(): THREE.Vector3 | null {
    return this.host.boss?.weakSpotPosition() ?? null;
  }

  /**
   * Chase step: true once the rocket reached the hinge (impact handled here). `step` is the
   * distance flown this frame, so a slow frame cannot tunnel the rocket past the hinge.
   */
  public checkImpact(step = 0): boolean {
    if (this.state !== 'chase') return false;
    const hinge = this.hingePosition();
    const paper = this.host.paper;
    if (!hinge || paper.mesh.position.distanceTo(hinge) > HINGE_REACH + step) return false;
    this.impact(hinge.clone(), paper.velocity.clone());
    return true;
  }

  /** The rocket missed or the flight ended early: give the camera and time back. */
  public abort() {
    if (this.state !== 'chase') return;
    this.state = this.conditionsMet() ? 'ready' : 'idle';
    this.host.clock.reset();
    this.host.director.stop();
  }

  private impact(hinge: THREE.Vector3, velocity: THREE.Vector3) {
    const h = this.host;
    const boss = h.boss;
    if (!boss) return;
    this.state = 'collapse';
    h.fx.shockwave(hinge, 0xffd34d, 14, 0.8);
    h.fx.burst(hinge, 0xffb340, 160, 22, 0.8);
    h.finishBoss(hinge, velocity);
    // finishBoss started the regular finale (orbit, slow-mo, confetti). Keep the phone up for its last fold.
    boss.boss.hitVelocity.set(0, 1.4, 0);
    this.animating = true;
    this.targetAngle = BLOWN_OPEN_ANGLE;
    h.schedule(() => {
      // ...and slam it shut.
      this.targetAngle = SHUT_ANGLE;
      sound.playHingeMechanical();
      sound.playImpact(1);
      h.rig.addTrauma(0.9);
      h.postfx.flash(0xffffff, 0.5);
      h.postfx.kick(2);
      const p = boss.boss.mesh.position.clone();
      h.fx.shockwave(p, 0xff2d55, 18, 0.9);
      h.fx.burst(p, 0xfff3d6, 120, 18, 0.6);
      h.emit({ type: 'foldtality', state: 'impact' });
    }, 650);

    const bossMesh = boss.boss.mesh;
    const collapse: CinematicShot = {
      id: 'foldtality-collapse',
      skippable: true,
      keyframes: [{
        pos: () => bossMesh.position.clone().add(new THREE.Vector3(3.2, 1.1, 6.5)),
        look: () => bossMesh.position,
        duration: 0.35,
        hold: 2.6,
        fov: 42
      }]
    };
    h.director.play(collapse);
  }
}
