import * as THREE from 'three';
import { HINGE_JAM_ANGLE, PHASE3_HP, type BossController, type BossPhase } from '../boss';
import type { FXSystem } from '../fx';
import { createStylizedMaterial } from '../materials';
import type { PaperSheet } from '../models/paper';
import type { PostFX } from '../postfx';
import { sound } from '../sound';
import { ArenaParticles } from './arenaParticles';
import type { CameraRig } from './cameraRig';
import { FOLDTALITY_HP } from './foldtalityTakedown';
import type { GameEvent } from './types';

/**
 * What the player throws at the iPhone Duo. Stage 1: the sheet itself (paper or foil).
 * Stage 2: a paper water bomb. Stage 3: a sandblaster salvo. FOLDTALITY: back to paper.
 */
export type BossAmmo = 'paper' | 'foil' | 'water' | 'sand';

export const AMMO_INFO: Record<BossAmmo, { icon: string; name: string }> = {
  paper: { icon: '📄', name: 'Paper' },
  foil: { icon: '🌯', name: 'Foil' },
  water: { icon: '💧', name: 'Water bomb' },
  sand: { icon: '⏳', name: 'Sandblaster' }
};

export const STAGE_BANNERS: Record<BossPhase, { title: string; sub: string }> = {
  1: { title: '📄 STAGE 1 · KEYNOTE SHIELD', sub: 'Paper or foil. Crack the marketing shield.' },
  2: { title: '💧 STAGE 2 · IPX8 WATER TEST', sub: 'Keynote Shield cracked! "IPX8 WATER RESISTANT!" it brags. Water bombs loaded.' },
  3: { title: '⏳ STAGE 3 · SANDBLASTER', sub: 'The final boss of every foldable. Aim for the hinge.' }
};

/** Boss bragging / panicking per stage (world-anchored callouts). */
export const STAGE_CALLOUTS = {
  ipx8: 'IPX8 WATER RESISTANT!',
  hinge: 'WARNING: PARTICLE IN HINGE — WARRANTY VOID!',
  backToPaper: 'Back to paper. One Paper Rocket into the jammed hinge.'
} as const;

const WATER_QUIPS = ['"Totally fine."', '"Just a little damp."', '"Rice. I need rice."', 'LIQUID CONTACT: RED', '"Still IPX8!"'];
const SAND_QUIPS = ['*CRUNCH*', 'WARRANTY VOID', 'HINGE 87% BEACH', '"Genius Bar: 2031"', '"It\'s… gritty."'];

/** The slice of the game the boss arsenal needs. */
export interface ArsenalHost {
  readonly scene: THREE.Scene;
  readonly fx: FXSystem;
  readonly postfx: PostFX;
  readonly rig: CameraRig;
  readonly paper: PaperSheet;
  emit(e: GameEvent): void;
  stats(): void;
  schedule(fn: () => void, ms: number): number;
}

/**
 * Bossfight 2.0 (GIMME-99): stage-specific ammo, payload meshes, particles, sounds and
 * the iPhone Duo's stage damage (wet display in stage 2, sand-jammed hinge in stage 3).
 * Purely presentation on top of BossController's rules: no input is ever gated here,
 * so a phase change or a missed throw cannot softlock the fight.
 */
export class BossArsenal {
  public readonly particles: ArenaParticles;
  /** Ammo of the sheet currently in the air (fixed at launch). */
  public flightAmmo: BossAmmo = 'paper';
  /** Boss hits per stage (rotates the quips). */
  public stageHits = 0;

  private host: ArsenalHost;
  private controller: BossController | null = null;
  private lastAmmo: BossAmmo | null = null;
  private payload = new THREE.Group();
  private waterBomb: THREE.Mesh;
  private sandCharge: THREE.Group;
  private time = 0;
  private ambientTimer = 0;
  private trailFlip = 0;
  private judder = 0;
  private tmp = new THREE.Vector3();

  constructor(host: ArsenalHost) {
    this.host = host;
    this.particles = new ArenaParticles(host.scene);

    // Origami water bomb: a glossy, sloshing water blob with a folded paper skin.
    const waterMat = new THREE.MeshStandardMaterial({ color: 0x4fb8ec, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.86, emissive: 0x0b3a5c, emissiveIntensity: 0.35 });
    this.waterBomb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 3), waterMat);
    const skin = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.26), createStylizedMaterial({ color: 0xf5eedc, transparent: true, opacity: 0.55 }));
    skin.rotation.set(0.6, 0.8, 0.2);
    this.waterBomb.add(skin);

    // Sandblaster charge: a paper cone packed with sand.
    this.sandCharge = new THREE.Group();
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.34, 10, 1, true), createStylizedMaterial({ color: 0xf3ead6, side: THREE.DoubleSide }));
    cone.rotation.x = Math.PI;
    const sand = new THREE.Mesh(new THREE.DodecahedronGeometry(0.15, 1), createStylizedMaterial({ color: 0xd2a75e, roughness: 1, flatShading: true }));
    sand.position.y = 0.13;
    sand.scale.y = 0.6;
    this.sandCharge.add(cone, sand);

    this.payload.add(this.waterBomb, this.sandCharge);
    this.payload.visible = false;
    this.payload.name = 'boss-ammo-payload';
    host.scene.add(this.payload);
  }

  /** Bind to the level's boss (or none). Clears all stage damage and particles. */
  public attach(controller: BossController | null) {
    this.controller = controller;
    this.flightAmmo = 'paper';
    this.lastAmmo = null;
    this.stageHits = 0;
    this.judder = 0;
    this.payload.visible = false;
    this.particles.clear();
    const model = controller?.boss.iphoneDuoModel;
    if (model) {
      model.wetness = 0;
      model.grit = 0;
    }
  }

  /** Ammo for the next throw. Derived from boss state only, so it can never get stuck. */
  public get ammo(): BossAmmo {
    const b = this.controller;
    const sheet: BossAmmo = this.host.paper.materialType === 'foil' ? 'foil' : 'paper';
    if (!b || !b.alive) return sheet;
    if (b.phase === 2) return 'water';
    if (b.phase === 3) return b.hp <= FOLDTALITY_HP ? 'paper' : 'sand';
    return sheet;
  }

  /**
   * Most damage one hit may deal so no stage is skipped: stage 1 ends in stage 2, stage 2 ends
   * in the sand stage, and the sandblaster leaves at least 1 HP for the FOLDTALITY window.
   * Inside the FOLDTALITY window (1-2 HP) any hit may finish the boss.
   */
  public stageDamageCap(): number {
    const b = this.controller;
    if (!b || !b.alive) return Infinity;
    const floor = b.phase === 1 ? PHASE3_HP + 1 : b.phase === 2 ? FOLDTALITY_HP + 1 : b.hp > FOLDTALITY_HP ? 1 : 0;
    return Math.max(1, b.hp - floor);
  }

  /** Stage the boss is in (0 when there is no live boss). */
  public get stage(): 0 | BossPhase {
    return this.controller?.alive ? this.controller.phase : 0;
  }

  /** The sheet just left the hand. Rockets are always paper. */
  public onLaunch(rocket: boolean) {
    if (!this.controller?.alive) {
      this.flightAmmo = 'paper';
      return;
    }
    this.flightAmmo = rocket ? 'paper' : this.ammo;
    const pos = this.host.paper.mesh.position;
    const vel = this.host.paper.velocity;
    if (this.flightAmmo === 'water') {
      sound.playWaterBombThrow();
      this.particles.cone('water', pos, vel, 16, vel.length() * 0.35, 0.3);
    } else if (this.flightAmmo === 'sand') {
      // The sandblaster salvo follows the charge out of the nozzle.
      sound.playSandBlast();
      this.particles.cone('sand', pos, vel, 110, vel.length() * 0.75, 0.1);
      this.particles.cone('dust', pos, vel, 8, vel.length() * 0.25, 0.25, 0.8);
      this.host.rig.addTrauma(0.12);
    }
    this.syncPayload();
  }

  /** Flight trail for water / sand. Returns false when the regular paper trail should run. */
  public trail(pos: THREE.Vector3): boolean {
    if (this.flightAmmo === 'water') {
      for (let i = 0; i < 2; i++) this.particles.emit('water', pos, this.tmp.set((Math.random() - 0.5) * 1.2, -0.5 - Math.random(), (Math.random() - 0.5) * 1.2));
      return true;
    }
    if (this.flightAmmo === 'sand') {
      for (let i = 0; i < 4; i++) this.particles.emit('sand', pos, this.tmp.set((Math.random() - 0.5) * 1.6, -Math.random() * 1.5, (Math.random() - 0.5) * 1.6));
      if (++this.trailFlip % 5 === 0) this.particles.emit('dust', pos, this.tmp.set(0, 0.2, 0), 0.5);
      return true;
    }
    return false;
  }

  /** A throw reached the boss and dealt damage (after shield rules). */
  public onHit(pos: THREE.Vector3, velocity: THREE.Vector3, damage: number, quiet: boolean) {
    const model = this.controller?.boss.iphoneDuoModel;
    const ammo = quiet ? this.ammo : this.flightAmmo;
    const h = this.host;
    const w = Math.min(1, 0.45 + damage * 0.15);
    // Part of the payload bounces back towards the thrower.
    const back = velocity.clone().negate().add(this.tmp.set(0, velocity.length() * 0.3, 0));
    if (ammo === 'water') {
      this.particles.burst('water', pos, quiet ? 30 : 150, 10, 0.45);
      this.particles.burst('foam', pos, quiet ? 6 : 26, 5, 0.3);
      if (quiet) return;
      this.particles.cone('water', pos, back, 50, 9, 0.35);
      this.stageHits++;
      sound.playWaterSplash(w);
      h.schedule(() => sound.playWaterShortCircuit(), 140);
      h.fx.shockwave(pos, 0x7fd8ff, 4.5, 0.45);
      h.postfx.flash(0x6fd0ff, 0.12);
      if (model) model.wetness = Math.min(1, model.wetness + 0.22 + damage * 0.04);
      this.quip(pos, WATER_QUIPS, 'ft-water');
    } else if (ammo === 'sand') {
      this.particles.burst('sand', pos, quiet ? 40 : 220, 9, 0.25);
      this.particles.burst('dust', pos, quiet ? 3 : 14, 2.4, 0.2, 1.2);
      if (quiet) return;
      this.particles.cone('sand', pos, back, 70, 8, 0.4);
      this.stageHits++;
      sound.playSandCrunch(w);
      h.schedule(() => sound.playHingeGrind(), 120);
      h.fx.shockwave(pos, 0xb88a40, 4.5, 0.5);
      h.postfx.flash(0xe8c98a, 0.08);
      if (model) model.grit = Math.min(1, model.grit + 0.2 + damage * 0.04);
      this.judder = 0.6;
      this.quip(pos, SAND_QUIPS, 'ft-sand');
    }
  }

  /** The sheet landed without a hit: water splashes, sand puffs. Never blocks the reset. */
  public onMiss(pos: THREE.Vector3) {
    if (this.flightAmmo === 'water') {
      this.particles.burst('water', pos, 70, 6, 0.6);
      this.particles.burst('foam', pos, 12, 3, 0.4);
      sound.playWaterSplash(0.45);
    } else if (this.flightAmmo === 'sand') {
      this.particles.burst('sand', pos, 80, 5, 0.5);
      this.particles.burst('dust', pos, 8, 1.6, 0.4, 1.1);
      sound.playSandCrunch(0.4);
    }
  }

  /** The flight is over (hit, miss or fast reset): the next sheet starts clean. */
  public endFlight() {
    this.flightAmmo = 'paper';
    this.payload.visible = false;
  }

  /** Stage set-piece: banner, callout, sound, arena particles, phone damage state. */
  public onStage(phase: BossPhase) {
    const b = this.controller;
    const h = this.host;
    this.stageHits = 0;
    const banner = STAGE_BANNERS[phase];
    h.emit({ type: 'banner', title: banner.title, sub: banner.sub, tone: 'boss', duration: 3200 });
    if (!b) return;
    const model = b.boss.iphoneDuoModel;
    const pos = b.boss.mesh.position;
    const above = pos.clone().add(new THREE.Vector3(0, 2.6, 0));
    if (phase === 2) {
      if (model) model.wetness = Math.max(model.wetness, 0.12);
      this.particles.burst('water', pos, 220, 12, 0.5, 1.3);
      this.particles.burst('foam', pos, 40, 6, 0.4);
      sound.playWaterSplash(1);
      h.schedule(() => sound.playIPX8Boast(), 350);
      h.fx.floatText(above, STAGE_CALLOUTS.ipx8, 'ft-callout ft-water', 2.6);
      h.emit({ type: 'boss-callout', text: STAGE_CALLOUTS.ipx8, tone: 'water' });
    } else if (phase === 3) {
      if (model) model.grit = Math.max(model.grit, 0.2);
      this.particles.burst('sand', pos, 260, 11, 0.3, 1.2);
      this.particles.burst('dust', pos, 22, 3, 0.2, 1.6);
      sound.playSandBlast();
      sound.playHingeGrind();
      h.schedule(() => sound.playWarrantyVoidAlarm(), 300);
      h.fx.floatText(above, STAGE_CALLOUTS.hinge, 'ft-callout ft-sand', 2.8);
      h.emit({ type: 'boss-callout', text: STAGE_CALLOUTS.hinge, tone: 'sand' });
    }
  }

  public update(delta: number) {
    this.time += delta;
    this.particles.update(delta);
    this.syncPayload();

    const b = this.controller;
    const ammo = this.ammo;
    if (b && ammo !== this.lastAmmo) {
      const back = this.lastAmmo === 'sand' && ammo === 'paper' && b.alive;
      this.lastAmmo = ammo;
      if (back) this.host.emit({ type: 'boss-callout', text: STAGE_CALLOUTS.backToPaper, tone: 'paper' });
      this.host.stats();
    }
    if (!b) return;
    const model = b.boss.iphoneDuoModel;
    if (!b.alive) {
      if (model) model.wetness = Math.max(0, model.wetness - delta * 0.5);
      return;
    }

    // Arena ambience: the wet phone drips, the sanded hinge keeps trickling sand.
    const hinge = b.weakSpotPosition();
    this.ambientTimer -= delta;
    if (this.ambientTimer <= 0) {
      this.ambientTimer = 0.05;
      if (b.phase === 2 && model) {
        const n = 1 + Math.round(model.wetness * 3);
        for (let i = 0; i < n; i++) {
          this.tmp.set(hinge.x + (Math.random() - 0.5) * 2.4, hinge.y - 0.6, hinge.z + (Math.random() - 0.5) * 0.6);
          this.particles.emit('water', this.tmp, new THREE.Vector3(0, -1, 0));
        }
      } else if (b.phase === 3) {
        // Sand rains into the hinge from above.
        const n = 3 + Math.round((model?.grit ?? 0) * 5);
        for (let i = 0; i < n; i++) {
          this.tmp.set(hinge.x + (Math.random() - 0.5) * 0.35, hinge.y + 1.1 + Math.random() * 0.4, hinge.z + (Math.random() - 0.5) * 0.35);
          this.particles.emit('sand', this.tmp, new THREE.Vector3(0, -2, 0));
        }
        if (Math.random() < 0.25) this.particles.emit('dust', hinge, new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.3, 0.2), 0.7);
      }
    }

    if (model && b.phase === 3) {
      // Water dries off, the hinge stays jammed half open and stutters when hit.
      model.wetness = Math.max(0, model.wetness - delta * 0.4);
      this.judder = Math.max(0, this.judder - delta);
      const stutter = this.judder > 0 ? Math.sin(this.time * 48) * 0.09 * (this.judder / 0.6) : Math.sin(this.time * 2.1) * 0.015;
      model.targetFoldAngle = HINGE_JAM_ANGLE + stutter;
    }
  }

  public dispose() {
    this.particles.dispose();
    this.payload.removeFromParent();
  }

  /** Payload rides with the flying sheet (water bomb / sand cone). */
  private syncPayload() {
    const p = this.host.paper;
    const show = p.isFlying && (this.flightAmmo === 'water' || this.flightAmmo === 'sand');
    this.payload.visible = show;
    if (!show) return;
    this.waterBomb.visible = this.flightAmmo === 'water';
    this.sandCharge.visible = this.flightAmmo === 'sand';
    this.payload.position.copy(p.mesh.position).add(this.tmp.set(0, 0.14, 0));
    if (this.flightAmmo === 'water') {
      this.payload.quaternion.identity();
      // Slosh: squash and stretch around the flight axis.
      const s = Math.sin(this.time * 18) * 0.12;
      this.waterBomb.scale.set(1 + s, 1 - s, 1 + s * 0.5);
      this.waterBomb.rotation.y += 0.08;
    } else {
      const v = p.velocity;
      if (v.lengthSq() > 0.01) this.payload.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), this.tmp.copy(v).normalize().negate());
      this.sandCharge.rotation.y += 0.2;
    }
  }

  private quip(pos: THREE.Vector3, list: string[], cls: string) {
    const text = list[(this.stageHits - 1) % list.length];
    this.host.fx.floatText(pos.clone().add(new THREE.Vector3(0, 2.4, 0)), text, `ft-callout ${cls}`, 1.6);
  }
}
