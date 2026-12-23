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
  /**
   * Hard cut: the travel to this keyframe starts from this pose instead of where the camera is
   * (scene changes in the credits parade).
   */
  from?: { pos: CinePoint; look: CinePoint; fov?: number };
}

/** A callback at a fixed time on the shot clock (music sync). */
export interface CinematicCue {
  /** Seconds since the shot started (shot clock, see `CinematicShot.rate`). */
  at: number;
  run: () => void;
}

export interface CinematicShot {
  /** Short id for tests and debugging (e.g. `intro-1`, `foldtality-chase`). */
  id: string;
  keyframes: CinematicKeyframe[];
  /** Space skips the shot (default true). */
  skippable?: boolean;
  /** Called once when the shot ends: `skipped` is true for a skip or a forced stop. */
  onEnd?: (skipped: boolean) => void;
  /** Timed callbacks; cues at 0 s run before the shot's first frame. */
  cues?: CinematicCue[];
  /** Shot clock speed (default 1). Tests and previews fast-forward with it. */
  rate?: number;
}

/** Shot length on its own clock: travel plus hold of every keyframe (Infinity if a hold is open-ended). */
export function shotDuration(shot: CinematicShot): number {
  return shot.keyframes.reduce((t, k) => t + k.duration + (k.hold ?? 0), 0);
}

const resolve = (p: CinePoint, out: THREE.Vector3) => out.copy(typeof p === 'function' ? p() : p);
const ease = (t: number) => t * t * (3 - 2 * t);

/**
 * Cinematic camera director (GIMME-95): keyframed camera flights with a letterbox overlay,
 * a name plate per keyframe, input lock while active and an instant skip.
 *
 * It owns no game rules. It drives the CameraRig's `cinematic` mode and its own DOM overlay,
 * so the level intro, the FOLDTALITY takedown and the in-game credits all reuse it.
 * Runs on real time: hit-stop and slow-mo never slow the camera down.
 *
 * GIMME-111 (credits): `play()` takes a shot chain that runs back to back without an
 * `onChange(false)` in between, shots carry timed `cues`, `elapsed` exposes the shot clock and
 * keyframe overshoot carries over, so a 56 s chain stays on the music's beat.
 */
export class CinematicDirector {
  private rig: CameraRig;
  private shot: CinematicShot | null = null;
  /** Shots queued behind the running one (chain). */
  private queue: CinematicShot[] = [];
  /** Shot whose onEnd runs while the chain hands over to the next one. */
  private handoff: CinematicShot | null = null;
  private index = 0;
  private segTime = 0;
  private shotTime = 0;
  private cues: CinematicCue[] = [];
  private cueIndex = 0;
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

  /**
   * Fires with `true` for every shot that starts (chained shots included) and with `false` once
   * when the chain ends. The game forwards it as a `cinematic` GameEvent.
   */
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

  /** Seconds on the running shot's clock (0 when idle). */
  public get elapsed(): number {
    return this.shot ? this.shotTime : 0;
  }

  /** Shots still queued behind the running one. */
  public get queuedShots(): number {
    return this.queue.length;
  }

  /** Name plate titles of the running shot (HUD, tests). */
  public get labels(): string[] {
    return this.shot?.keyframes.flatMap((k) => (k.label ? [k.label.title] : [])) ?? [];
  }

  /**
   * Start a shot (or a chain of shots played back to back) from the current camera pose.
   * A running chain is replaced: its current shot's onEnd gets `skipped = true`.
   */
  public play(shots: CinematicShot | CinematicShot[]) {
    const list = (Array.isArray(shots) ? shots : [shots]).filter((s) => s.keyframes.length > 0);
    if (list.length === 0) return;
    const prev = this.shot;
    this.shot = null;
    this.queue = [];
    prev?.onEnd?.(true);
    this.overlay?.classList.add('active');
    document.body?.classList.add('cinematic-active');
    this.queue = list.slice(1);
    this.startShot(list[0], 0);
  }

  /** Space / Esc: end a skippable shot (and its chain) right away. Returns true if something was skipped. */
  public skip(): boolean {
    if (this.handoff) return this.stopHandoff();
    if (!this.shot || this.shot.skippable === false) return false;
    this.finish(true);
    return true;
  }

  /** Stop any shot, skippable or not (level restart). */
  public stop() {
    if (this.handoff) this.stopHandoff();
    else if (this.shot) this.finish(true);
  }

  /** stop() / skip() from inside a chained shot's onEnd: end the chain there. */
  private stopHandoff(): boolean {
    const shot = this.handoff!;
    this.handoff = null;
    this.queue = [];
    this.cleanup(shot);
    return true;
  }

  /** Jump to the next keyframe now (e.g. the rocket reached the hinge). */
  public advance() {
    this.next(0);
  }

  /** Advance the shot (real time) and hand the camera pose to the rig. */
  public update(realDelta: number) {
    const shot = this.shot;
    if (!shot) return;
    const dt = realDelta * (shot.rate ?? 1);
    this.shotTime += dt;
    this.runCues(shot);
    // A cue may have replaced or stopped the shot.
    if (this.shot !== shot) return;
    const kf = shot.keyframes[this.index];
    this.segTime += dt;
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
    // Carry the overshoot into the next keyframe, so long chains do not drift off the music.
    const over = this.segTime - (kf.duration + (kf.hold ?? 0));
    if (over >= 0) this.next(over);
  }

  /** Next keyframe, or the next shot of the chain, starting `carry` seconds in. */
  private next(carry: number) {
    const shot = this.shot;
    if (!shot) return;
    this.index++;
    if (this.index < shot.keyframes.length) {
      this.startSegment(carry);
      return;
    }
    const following = this.queue.shift();
    if (!following) {
      this.finish(false);
      return;
    }
    // Chained: no clearCinematic / onChange(false) in between, the camera flies on.
    this.shot = null;
    this.handoff = shot;
    shot.onEnd?.(false);
    // onEnd may have started a new shot or stopped the chain itself.
    const chained = this.handoff === shot;
    this.handoff = null;
    if (!chained || this.shot !== null) return;
    this.startShot(following, carry);
  }

  private startShot(shot: CinematicShot, carry: number) {
    this.shot = shot;
    this.index = 0;
    this.shotTime = carry;
    this.cues = [...(shot.cues ?? [])].sort((a, b) => a.at - b.at);
    this.cueIndex = 0;
    this.skipHint?.classList.toggle('hidden', shot.skippable === false);
    this.onChange?.(true, shot);
    if (this.shot !== shot) return;
    this.runCues(shot);
    if (this.shot !== shot) return;
    this.startSegment(carry);
  }

  private runCues(shot: CinematicShot) {
    while (this.shot === shot && this.cueIndex < this.cues.length && this.cues[this.cueIndex].at <= this.shotTime) {
      this.cues[this.cueIndex++].run();
    }
  }

  private startSegment(carry = 0) {
    const shot = this.shot!;
    const kf = shot.keyframes[this.index];
    const pose = this.rig.cinematicPose;
    if (kf.from) {
      resolve(kf.from.pos, this.fromPos);
      resolve(kf.from.look, this.fromLook);
      this.fromFov = kf.from.fov ?? kf.fov ?? this.rig.baseFov;
      // Hand the cut pose to the rig right away: no frame of the old scene's camera.
      this.rig.setCinematicPose(this.fromPos, this.fromLook, this.fromFov);
    } else if (pose) {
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
    this.segTime = carry;
    this.arrived = false;
    this.showLabel(kf.label);
  }

  private finish(skipped: boolean) {
    const shot = this.shot;
    if (!shot) return;
    this.shot = null;
    this.queue = [];
    this.cleanup(shot);
    shot.onEnd?.(skipped);
  }

  /** Give the camera back and drop the overlay (chain over). */
  private cleanup(shot: CinematicShot) {
    this.rig.clearCinematic();
    this.overlay?.classList.remove('active');
    this.showLabel(undefined);
    document.body?.classList.remove('cinematic-active');
    this.onChange?.(false, shot);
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
      <div id="cinematic-skip" class="cine-skip"><kbd>Space</kbd> / <kbd>Esc</kbd> skip</div>`;
    root.appendChild(overlay);
    this.overlay = overlay;
    this.plate = overlay.querySelector('.cine-plate');
    this.plateTitle = overlay.querySelector('.cine-plate-title');
    this.plateSub = overlay.querySelector('.cine-plate-sub');
    this.skipHint = overlay.querySelector('.cine-skip');
  }
}
