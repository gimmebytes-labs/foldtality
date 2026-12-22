import * as THREE from 'three';
import type { CameraRig } from './game/cameraRig';

/** A point the camera flies to: static, or live (follows something that moves). */
export type CinePoint = THREE.Vector3 | (() => THREE.Vector3);

export interface CinematicKeyframe {
  /** Camera position. */
  pos: CinePoint;
  /** Where the camera looks. */
  look: CinePoint;
  /** Real-time seconds to travel from the previous keyframe (or the start pose) to this one. */
  duration: number;
  /**
   * Real-time seconds to stay on this keyframe after arriving. `Infinity` holds until the owner
   * calls `advance()`, `play()` or `stop()`.
   */
  hold?: number;
  /** Field of view while on this keyframe (default: the rig's base FOV). */
  fov?: number;
  /** Name plate shown while the camera travels to and holds on this keyframe. */
  label?: { title: string; sub?: string };
  /** Called once when the camera reaches this keyframe. */
  onArrive?: () => void;
}

export interface CinematicShot {
  /** Short id for tests and debugging (e.g. `intro-1`, `foldtality-chase`). */
  id: string;
  keyframes: CinematicKeyframe[];
  /** Space skips the shot (default true). */
  skippable?: boolean;
  /** Called once when the shot ends: `skipped` is true for a skip or a forced stop. */
  onEnd?: (skipped: boolean) => void;
}

const resolve = (p: CinePoint, out: THREE.Vector3) => out.copy(typeof p === 'function' ? p() : p);
const ease = (t: number) => t * t * (3 - 2 * t);

/**
 * Cinematic camera director (GIMME-95): keyframed camera flights with a letterbox overlay,
 * a name plate per keyframe, input lock while active and an instant skip.
 *
 * It owns no game rules. It drives the CameraRig's `cinematic` mode and its own DOM overlay,
 * so the level intro, the FOLDTALITY takedown and later the in-game credits all reuse it.
 * Runs on real time: hit-stop and slow-mo never slow the camera down.
 */
export class CinematicDirector {
  private rig: CameraRig;
  private shot: CinematicShot | null = null;
  private index = 0;
  private segTime = 0;
  private arrived = false;
  private fromPos = new THREE.Vector3();
  private fromLook = new THREE.Vector3();
  private fromFov = 56;
  private toPos = new THREE.Vector3();
  private toLook = new THREE.Vector3();
  private outPos = new THREE.Vector3();
  private outLook = new THREE.Vector3();

  private overlay: HTMLElement | null = null;
  private plate: HTMLElement | null = null;
  private plateTitle: HTMLElement | null = null;
  private plateSub: HTMLElement | null = null;
  private skipHint: HTMLElement | null = null;

  /** Fires when a shot starts or ends (HUD hooks). */
  public onChange?: (active: boolean, shot: CinematicShot) => void;

  constructor(rig: CameraRig, root: HTMLElement | null = typeof document !== 'undefined' ? document.body : null) {
    this.rig = rig;
    if (root) this.buildOverlay(root);
  }

  /** A shot is running: gameplay input is locked. */
  public get isActive(): boolean {
    return this.shot !== null;
  }

  /** Id of the running shot (null when idle). */
  public get currentShotId(): string | null {
    return this.shot?.id ?? null;
  }

  public get keyframeIndex(): number {
    return this.index;
  }

  /** Name plate titles of the running shot (HUD, tests). */
  public get labels(): string[] {
    return this.shot?.keyframes.flatMap((k) => (k.label ? [k.label.title] : [])) ?? [];
  }

  /** Start a shot from the current camera pose. A running shot is replaced (its onEnd gets `skipped = true`). */
  public play(shot: CinematicShot) {
    if (shot.keyframes.length === 0) return;
    const prev = this.shot;
    this.shot = null;
    prev?.onEnd?.(true);
    this.shot = shot;
    this.index = 0;
    this.startSegment();
    this.overlay?.classList.add('active');
    this.skipHint?.classList.toggle('hidden', shot.skippable === false);
    document.body?.classList.add('cinematic-active');
    this.onChange?.(true, shot);
  }

  /** Space: end a skippable shot right away. Returns true if something was skipped. */
  public skip(): boolean {
    if (!this.shot || this.shot.skippable === false) return false;
    this.finish(true);
    return true;
  }

  /** Stop any shot, skippable or not (level restart). */
  public stop() {
    if (this.shot) this.finish(true);
  }

  /** Jump to the next keyframe now (e.g. the rocket reached the hinge). */
  public advance() {
    if (!this.shot) return;
    this.index++;
    if (this.index >= this.shot.keyframes.length) this.finish(false);
    else this.startSegment();
  }

  /** Advance the shot (real time) and hand the camera pose to the rig. */
  public update(realDelta: number) {
    const shot = this.shot;
    if (!shot) return;
    const kf = shot.keyframes[this.index];
    this.segTime += realDelta;
    const t = kf.duration > 0 ? Math.min(1, this.segTime / kf.duration) : 1;
    const k = ease(t);
    resolve(kf.pos, this.toPos);
    resolve(kf.look, this.toLook);
    this.outPos.lerpVectors(this.fromPos, this.toPos, k);
    this.outLook.lerpVectors(this.fromLook, this.toLook, k);
    const fov = THREE.MathUtils.lerp(this.fromFov, kf.fov ?? this.rig.baseFov, k);
    this.rig.setCinematicPose(this.outPos, this.outLook, fov);

    if (t >= 1 && !this.arrived) {
      this.arrived = true;
      kf.onArrive?.();
      // onArrive may have replaced or stopped the shot.
      if (this.shot !== shot) return;
    }
    if (this.segTime >= kf.duration + (kf.hold ?? 0)) this.advance();
  }

  private startSegment() {
    const shot = this.shot!;
    const kf = shot.keyframes[this.index];
    const pose = this.rig.cinematicPose;
    if (pose) {
      this.fromPos.copy(pose.pos);
      this.fromLook.copy(pose.look);
      this.fromFov = pose.fov;
    } else {
      // First segment: start from wherever the gameplay camera is right now.
      const cam = this.rig.camera;
      this.fromPos.copy(cam.position);
      this.fromLook.copy(cam.position).add(cam.getWorldDirection(new THREE.Vector3()).multiplyScalar(10));
      this.fromFov = cam.fov;
    }
    this.segTime = 0;
    this.arrived = false;
    this.showLabel(kf.label);
  }

  private finish(skipped: boolean) {
    const shot = this.shot;
    if (!shot) return;
    this.shot = null;
    this.rig.clearCinematic();
    this.overlay?.classList.remove('active');
    this.showLabel(undefined);
    document.body?.classList.remove('cinematic-active');
    this.onChange?.(false, shot);
    shot.onEnd?.(skipped);
  }

  private showLabel(label?: { title: string; sub?: string }) {
    if (!this.plate) return;
    if (!label) {
      this.plate.classList.remove('show');
      return;
    }
    this.plateTitle!.textContent = label.title;
    this.plateSub!.textContent = label.sub ?? '';
    this.plate.classList.remove('show');
    void this.plate.offsetWidth;
    this.plate.classList.add('show');
  }

  private buildOverlay(root: HTMLElement) {
    const overlay = document.createElement('div');
    overlay.id = 'cinematic-overlay';
    overlay.className = 'cine-overlay';
    overlay.innerHTML = `
      <div class="cine-bar cine-bar-top"></div>
      <div class="cine-bar cine-bar-bottom"></div>
      <div id="cinematic-plate" class="cine-plate"><b class="cine-plate-title"></b><span class="cine-plate-sub"></span></div>
      <div id="cinematic-skip" class="cine-skip"><kbd>Space</kbd> skip</div>`;
    root.appendChild(overlay);
    this.overlay = overlay;
    this.plate = overlay.querySelector('.cine-plate');
    this.plateTitle = overlay.querySelector('.cine-plate-title');
    this.plateSub = overlay.querySelector('.cine-plate-sub');
    this.skipHint = overlay.querySelector('.cine-skip');
  }
}
