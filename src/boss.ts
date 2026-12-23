import * as THREE from 'three';
import type { BirdData } from './models/birds';
import type { FXSystem } from './fx';
import { sound } from './sound';
import { makeGlow } from './models/biomes/props';

export type BossPhase = 1 | 2 | 3;
export type RayState = 'idle' | 'charging' | 'firing';

export interface BossShot {
  baseDamage: number;
  folds: number;
  focusPerfect: boolean;
  impactPos: THREE.Vector3;
  velocity: THREE.Vector3;
}

export interface BossHitResult {
  damage: number;
  blocked: boolean;
  weakSpot: boolean;
  interrupted: boolean;
  label: string;
}

export const BOSS_MAX_HP = 12;
/** HP at or below which phase 2 / phase 3 start. */
export const PHASE2_HP = 8;
export const PHASE3_HP = 4;
/** Folds needed to punch through the Ceramic Shield without a Perfect Focus shot. */
export const SHIELD_BREAK_FOLDS = 4;

/** Hinge angle the sand jams the phone at in stage 3 (half open, between flat 0 and pocket ~1.5). */
export const HINGE_JAM_ANGLE = 0.72;

/**
 * Bossfight 2.0 (GIMME-99): the three boss phases are three stages with their own ammo.
 * Stage 1 paper / foil cracks the Keynote Shield, stage 2 throws water bombs at an
 * "IPX8" phone, stage 3 sandblasts the hinge until FOLDTALITY is ready.
 */
export const PHASE_INFO: Record<BossPhase, { name: string; hint: string; ammo: string }> = {
  1: { name: 'Stage 1 · Keynote Shield', ammo: 'Paper / Foil', hint: `Shield blocks weak paper. Fold ${SHIELD_BREAK_FOLDS}+ or land a Perfect Focus shot.` },
  2: { name: 'Stage 2 · IPX8 Water Test', ammo: 'Water bombs', hint: 'Water bombs loaded. "IPX8", it says. Perfect Focus soaks the hinge core for double damage.' },
  3: { name: 'Stage 3 · Sandblaster', ammo: 'Sandblaster', hint: 'Sand in the hinge! Hit it while the ray charges to interrupt. At 1-2 HP: FOLDTALITY.' }
};

/**
 * Multi-phase iPhone Duo boss. Owns movement, the orbiting Ceramic Shield, the
 * exposed hinge weak spot and the telegraphed Unfold Ray attack that flattens the
 * player's folded sheet back to zero if it lands.
 */
export class BossController {
  public boss: BirdData;
  public phase: BossPhase = 1;
  public rayState: RayState = 'idle';
  public rayTimer = 0;
  public rayInterrupts = 0;
  public raysLanded = 0;
  public staggerTimer = 0;
  /** Seconds until the next ray starts charging. */
  public rayCooldown = 9;

  public onPhaseChange?: (phase: BossPhase) => void;
  public onRayCharge?: () => void;
  public onRayFire?: () => void;
  public onRayInterrupted?: () => void;

  private scene: THREE.Scene;
  private fx: FXSystem;
  private time = 0;
  private shieldGroup: THREE.Group;
  private shieldMat: THREE.MeshBasicMaterial;
  private coreGlow: THREE.Sprite;
  private core: THREE.Mesh;
  /** Hex plates of the procedural shield (hidden once the GLB shield is in). */
  private plates: THREE.Mesh[] = [];
  private exposed = false;
  private beam: THREE.Mesh;
  private beamMat: THREE.MeshBasicMaterial;
  private chargeGlow: THREE.Sprite;
  private marker: THREE.Mesh;
  private target: THREE.Vector3;
  private readonly homeX = 0;
  private homeZ: number;

  constructor(scene: THREE.Scene, fx: FXSystem, boss: BirdData, rayTarget: THREE.Vector3) {
    this.scene = scene;
    this.fx = fx;
    this.boss = boss;
    this.target = rayTarget.clone();
    this.homeZ = boss.mesh.position.z;
    boss.health = BOSS_MAX_HP;
    boss.maxHealth = BOSS_MAX_HP;
    boss.bossPhase = 'closed';

    // Ceramic Shield: hexagonal glass plates orbiting the phone.
    this.shieldGroup = new THREE.Group();
    this.shieldMat = new THREE.MeshBasicMaterial({
      color: 0x7fe7ff,
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const hex = new THREE.CircleGeometry(0.32, 6);
    for (let i = 0; i < 6; i++) {
      const plate = new THREE.Mesh(hex, this.shieldMat);
      const a = (i / 6) * Math.PI * 2;
      plate.position.set(Math.cos(a) * 1.3, Math.sin(a) * 1.3, 0.35);
      plate.rotation.z = a;
      this.shieldGroup.add(plate);
      this.plates.push(plate);
    }
    const halo = new THREE.Mesh(new THREE.RingGeometry(1.28, 1.33, 64), this.shieldMat);
    halo.position.z = 0.34;
    this.shieldGroup.add(halo);
    boss.mesh.add(this.shieldGroup);

    // Hinge core weak spot (hidden until the phone unfolds).
    this.core = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffe066, toneMapped: false })
    );
    this.core.position.set(0, 0, 0.18);
    this.coreGlow = makeGlow(0xffb020, 1.4);
    this.coreGlow.position.copy(this.core.position);
    this.core.visible = false;
    this.coreGlow.visible = false;
    boss.mesh.add(this.core, this.coreGlow);

    // Unfold Ray beam + charge glow + ground marker.
    this.beamMat = new THREE.MeshBasicMaterial({
      color: 0xff2d7a,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false
    });
    const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 16, 1, true);
    beamGeo.translate(0, 0.5, 0);
    this.beam = new THREE.Mesh(beamGeo, this.beamMat);
    this.beam.visible = false;
    this.beam.frustumCulled = false;
    scene.add(this.beam);

    this.chargeGlow = makeGlow(0xff2d7a, 1, 0);
    scene.add(this.chargeGlow);

    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.7, 0.95, 40),
      new THREE.MeshBasicMaterial({ color: 0xff2d55, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })
    );
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.position.copy(this.target).setY(this.target.y + 0.02);
    scene.add(this.marker);
  }

  public get hp(): number {
    return this.boss.health ?? 0;
  }

  public get alive(): boolean {
    return this.boss.alive;
  }

  /** World position of the weak spot (hinge core). */
  public weakSpotPosition(): THREE.Vector3 {
    return this.core.getWorldPosition(new THREE.Vector3());
  }

  /** Apply shield / weak spot / interrupt rules and return the resolved hit. */
  public resolveHit(shot: BossShot): BossHitResult {
    let damage = shot.baseDamage;
    let label = '';

    if (this.phase === 1 && shot.folds < SHIELD_BREAK_FOLDS && !shot.focusPerfect) {
      sound.playCeramicShieldDeflect();
      this.fx.spray(shot.impactPos, shot.velocity.clone().multiplyScalar(-1), 0x9ff0ff, 40, 18);
      this.fx.shockwave(shot.impactPos, 0x7fe7ff, 4, 0.4);
      this.shieldMat.opacity = 0.9;
      return { damage: 0, blocked: true, weakSpot: false, interrupted: false, label: 'BLOCKED' };
    }

    const weakSpot = this.phase >= 2 && shot.focusPerfect;
    if (weakSpot) {
      damage *= 2;
      label = 'WEAK SPOT';
    }

    let interrupted = false;
    if (this.rayState === 'charging') {
      interrupted = true;
      damage += 1;
      this.rayInterrupts++;
      this.cancelRay();
      this.staggerTimer = 1.6;
      label = 'INTERRUPTED';
      sound.playHingeMechanical();
      this.onRayInterrupted?.();
    }

    if (this.phase === 1) {
      // Breaking through the shield shatters a plate visually.
      this.shieldMat.opacity = 1;
      this.fx.burst(shot.impactPos, 0x9ff0ff, 30, 10, 0.35);
    }

    return { damage, blocked: false, weakSpot, interrupted, label };
  }

  /** Called after HP changed; advances phases with their set-pieces. */
  public syncPhase() {
    const hp = this.hp;
    const next: BossPhase = hp <= PHASE3_HP ? 3 : hp <= PHASE2_HP ? 2 : 1;
    if (next === this.phase || !this.alive) return;
    this.phase = next;
    const model = this.boss.iphoneDuoModel;
    model?.setPhase(next);
    // A big jump (1 -> 3) still breaks the shield and exposes the hinge first.
    if (next >= 2 && !this.exposed) {
      this.boss.bossPhase = 'unfolded';
      if (model) {
        model.targetFoldAngle = 0;
        model.triggerCrashScreen();
      }
      this.shieldGroup.visible = false;
      this.exposed = true;
      this.core.visible = !model?.weakRing;
      this.coreGlow.visible = true;
      this.rayCooldown = 3.5;
      sound.playHingeMechanical();
      sound.playAppleErrorAlert();
      this.fx.shockwave(this.boss.mesh.position, 0x7fe7ff, 14, 0.8);
      this.fx.burst(this.boss.mesh.position, 0x9ff0ff, 120, 22, 0.6);
    }
    if (next === 3) {
      if (model) {
        // Sand in the hinge: it grinds back up and jams half open (GIMME-99).
        model.targetFoldAngle = HINGE_JAM_ANGLE;
        model.triggerPanicScreen();
      }
      this.rayCooldown = 2.5;
      sound.playMacStartupChime();
      this.fx.shockwave(this.boss.mesh.position, 0xff2d55, 16, 0.9);
    }
    this.cancelRay();
    this.onPhaseChange?.(next);
  }

  private cancelRay() {
    this.rayState = 'idle';
    this.rayTimer = 0;
    this.beam.visible = false;
    this.beamMat.opacity = 0;
    (this.chargeGlow.material as THREE.SpriteMaterial).opacity = 0;
    (this.marker.material as THREE.MeshBasicMaterial).opacity = 0;
    this.rayCooldown = this.phase === 3 ? 4.5 : 7;
  }

  /** Remove helper meshes when the level ends. */
  public dispose() {
    this.scene.remove(this.beam, this.chargeGlow, this.marker);
    this.boss.mesh.remove(this.shieldGroup, this.core, this.coreGlow);
  }

  public update(delta: number, allowAttacks: boolean) {
    this.time += delta;
    const m = this.boss.mesh;

    const model = this.boss.iphoneDuoModel;
    if (!this.alive) {
      this.cancelRay();
      this.shieldGroup.visible = false;
      if (model?.shield) model.shield.visible = false;
      return;
    }

    // Shield spin and fade back after a flash.
    this.shieldGroup.rotation.z += delta * (0.8 + (12 - this.hp) * 0.05);
    this.shieldMat.opacity = THREE.MathUtils.lerp(this.shieldMat.opacity, 0.32 + Math.sin(this.time * 3) * 0.06, delta * 4);
    // The GLB shield (phase1_shield) orbits in sync and flashes with the procedural halo.
    if (model?.shield) {
      for (const p of this.plates) p.visible = false;
      model.shield.rotation.z = this.shieldGroup.rotation.z;
      model.shield.visible = this.shieldGroup.visible && this.phase === 1;
      model.setShieldGlow(this.shieldMat.opacity);
    }
    if (model?.weakRing && this.exposed) this.core.visible = false;

    if (this.exposed) {
      const pulse = 1 + Math.sin(this.time * 9) * 0.25;
      this.core.scale.setScalar(pulse);
      this.coreGlow.scale.setScalar(1.4 * pulse);
    }

    // Movement: drift, wider in phase 2, frantic zig-zag in phase 3. Hover while charging.
    const speedMul = this.phase === 1 ? 0.35 : this.phase === 2 ? 0.55 : 1.1;
    const hovering = this.rayState !== 'idle' || this.staggerTimer > 0;
    const t = this.time * speedMul;
    const amp = this.phase === 1 ? 9 : this.phase === 2 ? 13 : 15;
    const targetX = this.homeX + Math.sin(t) * amp;
    const targetY = this.boss.baseAltitude + Math.sin(t * 1.7) * (this.phase === 3 ? 2.4 : 1.0);
    const targetZ = this.homeZ + (this.phase === 3 ? Math.cos(t * 1.3) * 3 : 0);
    const follow = hovering ? delta * 0.6 : delta * 2.2;
    const prevX = m.position.x;
    m.position.x = THREE.MathUtils.lerp(m.position.x, targetX, follow);
    m.position.y = THREE.MathUtils.lerp(m.position.y, targetY, follow);
    m.position.z = THREE.MathUtils.lerp(m.position.z, targetZ, follow);
    this.boss.speed = (m.position.x - prevX) / Math.max(delta, 1e-4);
    m.rotation.x = 0.32;
    m.rotation.y = THREE.MathUtils.lerp(m.rotation.y, THREE.MathUtils.clamp(-m.position.x * 0.02, -0.3, 0.3), delta * 2);
    m.rotation.z = THREE.MathUtils.lerp(m.rotation.z, THREE.MathUtils.clamp(-this.boss.speed * 0.03, -0.25, 0.25), delta * 3);
    if (this.staggerTimer > 0) {
      this.staggerTimer -= delta;
      m.rotation.z += Math.sin(this.time * 40) * 0.08;
    }

    // Unfold Ray state machine (phase 2+).
    if (this.phase < 2 || !allowAttacks) {
      if (this.rayState !== 'idle') this.cancelRay();
      return;
    }

    const origin = this.weakSpotPosition();
    if (this.rayState === 'idle') {
      if (this.staggerTimer <= 0) this.rayCooldown -= delta;
      if (this.rayCooldown <= 0) {
        this.rayState = 'charging';
        this.rayTimer = this.phase === 3 ? 1.6 : 2.2;
        sound.playUnfoldRayCharge();
        this.onRayCharge?.();
      }
    } else if (this.rayState === 'charging') {
      this.rayTimer -= delta;
      const total = this.phase === 3 ? 1.6 : 2.2;
      const p = 1 - this.rayTimer / total;
      const glow = this.chargeGlow.material as THREE.SpriteMaterial;
      glow.opacity = 0.4 + p * 0.6;
      this.chargeGlow.position.copy(origin);
      this.chargeGlow.scale.setScalar(1 + p * 5 + Math.sin(this.time * 30) * 0.4);
      // Thin aiming laser that flickers faster as it locks.
      this.placeBeam(origin, this.target, 0.04 + p * 0.06);
      this.beam.visible = Math.sin(this.time * (20 + p * 60)) > -0.2;
      this.beamMat.opacity = 0.45;
      const marker = this.marker.material as THREE.MeshBasicMaterial;
      marker.opacity = 0.5 + Math.sin(this.time * 18) * 0.4;
      this.marker.scale.setScalar(1.6 - p * 0.8);
      if (this.rayTimer <= 0) {
        this.rayState = 'firing';
        this.rayTimer = 0.7;
        this.raysLanded++;
        sound.playUnfoldRayFire();
        this.fx.shockwave(this.target, 0xff2d7a, 5, 0.6);
        this.fx.burst(this.target, 0xff5fa0, 80, 14, 0.5);
        this.onRayFire?.();
      }
    } else if (this.rayState === 'firing') {
      this.rayTimer -= delta;
      this.placeBeam(origin, this.target, 0.55 + Math.sin(this.time * 50) * 0.12);
      this.beam.visible = true;
      this.beamMat.opacity = Math.min(1, this.rayTimer * 2);
      (this.chargeGlow.material as THREE.SpriteMaterial).opacity = this.rayTimer;
      if (this.rayTimer <= 0) this.cancelRay();
    }
  }

  private placeBeam(from: THREE.Vector3, to: THREE.Vector3, radius: number) {
    const dir = to.clone().sub(from);
    const len = dir.length();
    this.beam.position.copy(from);
    this.beam.scale.set(radius, len, radius);
    this.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  }
}
