import * as THREE from 'three';

/** Aim-camera tilt per degree of throw pitch (GIMME-88: was 0.85, targets hid behind the HUD). */
const AIM_CAM_PITCH_FACTOR = 0.7;

export type CameraMode = 'folding' | 'aiming' | 'flying';

/** Pose the CinematicDirector hands the rig every frame while a shot runs. */
export interface CinematicPose {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  fov: number;
}

/** Everything the rig needs to know about the game for one frame. */
export interface CameraContext {
  phase: CameraMode;
  isChaosSpectating: boolean;
  paperFlying: boolean;
  paperPos: THREE.Vector3;
  paperVel: THREE.Vector3;
  flightDuration: number;
  pitchDeg: number;
  yawDeg: number;
  foldPitchOffset: number;
  foldYawOffset: number;
  /** Live boss position for the finale orbit (falls back to the finale center). */
  bossPos?: THREE.Vector3;
}

export const FINALE_DURATION = 4.8;

/**
 * Camera rig: fold / aim / follow / impact / chaos / finale cameras plus trauma shake and
 * FOV punch. Owns no game rules; it only reads a CameraContext each frame.
 */
export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  public readonly baseFov = 56;
  public readonly foldCamPos = new THREE.Vector3(0, 2.3, 2.15);
  public readonly aimCamPos = new THREE.Vector3(0, 2.05, 3.8);
  private chaosCamPos = new THREE.Vector3(0, 5.8, 9.2);
  private chaosCamTarget = new THREE.Vector3(0.5, 1.2, -18.0);
  private targetCamPos = new THREE.Vector3();
  private targetCamLookAt = new THREE.Vector3();
  private camLook = new THREE.Vector3(0, -0.5, -1).normalize();

  private trauma = 0;
  private fovKick = 0;
  private impactCamTimer = 0;
  private impactPoint = new THREE.Vector3();
  private finaleTimerValue = 0;
  private finaleCenter = new THREE.Vector3();
  private cinematic: CinematicPose | null = null;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(this.baseFov, aspect, 0.1, 900);
    this.camera.position.copy(this.foldCamPos);
  }

  /** Seconds left in the boss finale orbit (0 when inactive). */
  public get finaleTimer(): number {
    return this.finaleTimerValue;
  }

  public addTrauma(amount: number) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Set the FOV punch to an exact value. */
  public setFovKick(value: number) {
    this.fovKick = value;
  }

  /** Raise the FOV punch to at least `value`. */
  public kickFov(value: number) {
    this.fovKick = Math.max(this.fovKick, value);
  }

  public impact(point: THREE.Vector3, seconds = 0.75) {
    this.impactCamTimer = seconds;
    this.impactPoint.copy(point);
  }

  public clearImpact() {
    this.impactCamTimer = 0;
  }

  public startFinale(center: THREE.Vector3) {
    this.finaleTimerValue = FINALE_DURATION;
    this.finaleCenter.copy(center);
  }

  public get finalePoint(): THREE.Vector3 {
    return this.finaleCenter;
  }

  public clearFinale() {
    this.finaleTimerValue = 0;
  }

  /**
   * `cinematic` mode: the CinematicDirector owns the camera. Overrides every other camera
   * (finale orbit included) until `clearCinematic()`; shake still applies on top.
   */
  public setCinematicPose(pos: THREE.Vector3, look: THREE.Vector3, fov: number) {
    if (!this.cinematic) this.cinematic = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov };
    this.cinematic.pos.copy(pos);
    this.cinematic.look.copy(look);
    this.cinematic.fov = fov;
  }

  public clearCinematic() {
    this.cinematic = null;
  }

  /** Current cinematic pose (null outside `cinematic` mode). */
  public get cinematicPose(): Readonly<CinematicPose> | null {
    return this.cinematic;
  }

  /** Count down impact / finale timers. Call once per frame before game logic. */
  public tick(realDelta: number) {
    if (this.impactCamTimer > 0) this.impactCamTimer -= realDelta;
    if (this.finaleTimerValue > 0) this.finaleTimerValue = Math.max(0, this.finaleTimerValue - realDelta);
  }

  public setAspect(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public update(realDelta: number, ctx: CameraContext) {
    let lerp = 0.15;
    if (this.cinematic) {
      // The director already eases between keyframes: follow it exactly.
      this.targetCamPos.copy(this.cinematic.pos);
      this.targetCamLookAt.copy(this.cinematic.look);
      lerp = 1;
    } else if (this.finaleTimerValue > 0) {
      // Slow orbit around the falling boss.
      const t = FINALE_DURATION - this.finaleTimerValue;
      const angle = t * 0.45;
      const c = ctx.bossPos ?? this.finaleCenter;
      this.targetCamPos.set(c.x + Math.sin(angle) * 22, Math.max(4, c.y + 3), c.z + Math.cos(angle) * 22);
      this.targetCamLookAt.copy(c);
      lerp = 0.06;
    } else if (this.impactCamTimer > 0) {
      const dir = this.impactPoint.clone().sub(this.aimCamPos).normalize();
      this.targetCamPos.copy(this.impactPoint).addScaledVector(dir, -9).add(new THREE.Vector3(0, 1.5, 0));
      this.targetCamLookAt.copy(this.impactPoint);
      lerp = 0.12;
    } else if (ctx.isChaosSpectating) {
      this.targetCamPos.copy(this.chaosCamPos);
      this.targetCamLookAt.copy(this.chaosCamTarget);
      lerp = 0.08;
    } else if (ctx.phase === 'flying' && ctx.paperFlying) {
      // Follow cam: chase the sheet from behind and slightly above.
      const v = ctx.paperVel.clone();
      const dir = v.lengthSq() > 0.01 ? v.normalize() : new THREE.Vector3(0, 0, -1);
      const back = Math.min(4.5, 1.5 + ctx.flightDuration * 6);
      this.targetCamPos.copy(ctx.paperPos).addScaledVector(dir, -back).add(new THREE.Vector3(0, 0.9, 0));
      this.targetCamLookAt.copy(ctx.paperPos).addScaledVector(dir, 6);
      lerp = 0.18;
    } else if (ctx.phase === 'aiming' || ctx.phase === 'flying') {
      this.targetCamPos.copy(this.aimCamPos);
      // The camera tilts less than the throw: at the default 32° throw it looks ~22° up, so
      // the low Level 1 birds (8-19° above the eye) clear the HUD and the boss stays below its bar.
      const pr = THREE.MathUtils.degToRad(ctx.pitchDeg * AIM_CAM_PITCH_FACTOR);
      const yr = THREE.MathUtils.degToRad(ctx.yawDeg);
      this.targetCamLookAt.set(
        this.aimCamPos.x - Math.sin(yr) * Math.cos(pr) * 25,
        this.aimCamPos.y + Math.sin(pr) * 25,
        this.aimCamPos.z - Math.cos(yr) * Math.cos(pr) * 25
      );
    } else {
      this.targetCamPos.copy(this.foldCamPos);
      const pr = THREE.MathUtils.degToRad(-32 + ctx.foldPitchOffset);
      const yr = THREE.MathUtils.degToRad(ctx.foldYawOffset);
      this.targetCamLookAt.set(
        this.foldCamPos.x - Math.sin(yr) * Math.cos(pr) * 20,
        this.foldCamPos.y + Math.sin(pr) * 20,
        this.foldCamPos.z - Math.cos(yr) * Math.cos(pr) * 20
      );
    }

    const camera = this.camera;
    const k = 1 - Math.pow(1 - lerp, realDelta * 60);
    camera.position.lerp(this.targetCamPos, k);
    const targetDir = this.targetCamLookAt.clone().sub(camera.position).normalize();
    this.camLook.lerp(targetDir, k).normalize();
    camera.lookAt(camera.position.clone().add(this.camLook));

    // Trauma-based shake (squared for a punchy falloff) + FOV punch.
    if (this.trauma > 0) {
      const s = this.trauma * this.trauma;
      const t = performance.now() * 0.05;
      camera.position.x += Math.sin(t * 1.3) * 0.35 * s;
      camera.position.y += Math.sin(t * 1.7 + 2) * 0.28 * s;
      camera.rotateZ(Math.sin(t * 2.1 + 4) * 0.04 * s);
      this.trauma = Math.max(0, this.trauma - realDelta * 1.6);
    }
    this.fovKick = Math.max(0, this.fovKick - realDelta * 18);
    const fov = (this.cinematic?.fov ?? this.baseFov) - this.fovKick;
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }
}
