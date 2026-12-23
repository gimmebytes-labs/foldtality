import * as THREE from 'three';
import confetti from 'canvas-confetti';
import type { CinematicCue, CinematicDirector, CinematicKeyframe, CinematicShot } from './cinematicDirector';
import { creditsMusic } from './audio/creditsMusic';
import { CAMPAIGN_LEVELS, CampaignProgressManager, finaleLevel } from './levels';
import type { BiomeKey, CampaignLevel, LevelSpawnConfig, SkyKey } from './levels';
import { SKY_PRESETS } from './sky';
import { createStylizedMaterial } from './materials';
import { IPhoneDuoModel } from './models/iphoneDuo';
import type { Environment } from './models/environment';
import type { BirdManager } from './models/birds';
import type { SpecialTarget } from './models/biomes/types';
import type { FXSystem } from './fx';
import type { FlockSwarm, SwarmConfig } from './game/flock';
import type { Atmosphere } from './game/atmosphere';

/**
 * In-game credits (GIMME-111): a Mario-style parade through the five campaign dioramas, cut to
 * the 55.97 s credits theme (GIMME-110). Six sections, one CinematicShot each, played as one
 * director chain; biome swaps, gags, fireworks and credit cards run as shot cues.
 *
 * The module owns its props (stage phone, paper planes, rockets) and its DOM overlay. The game
 * only starts it, cancels it on a level change and ticks it once per frame.
 */

/** The slice of the game the parade needs. */
export interface CreditsHost {
  readonly director: CinematicDirector;
  readonly environment: Environment;
  readonly atmosphere: Atmosphere;
  readonly birdManager: BirdManager;
  readonly flock: FlockSwarm;
  readonly fx: FXSystem;
  readonly scene: THREE.Scene;
  readonly currentLevel: CampaignLevel | null;
}

export type CreditsTrigger = 'finale' | 'replay';
export type CreditsState = 'idle' | 'playing';

export interface CreditsOptions {
  trigger: CreditsTrigger;
  /** Shot clock speed (tests). Anything but 1 plays without music. */
  rate?: number;
  /** The parade is over (watched to the end or skipped); the world is back to the current level. */
  onEnd?: (skipped: boolean) => void;
}

/** Section ids in play order (tests, debugging). */
export const CREDITS_SECTIONS = ['garden', 'terminal1', 'hypeLab', 'theCloud', 'applePark', 'outro'] as const;
export type CreditsSectionId = (typeof CREDITS_SECTIONS)[number];

/** Length of the credits theme (public/audio/credits-theme.*). */
export const CREDITS_DURATION = 55.97;

/** True once the finale has been cleared: the "Watch the credits" buttons show up. */
export function creditsUnlocked(): boolean {
  const finale = finaleLevel();
  return !!finale && (CampaignProgressManager.loadProgress()[finale.id]?.stars ?? 0) >= 1;
}

interface CreditLine { role: string; name: string }
interface CreditCard {
  at: number;
  dur: number;
  kicker: string;
  lines?: CreditLine[];
  gag?: string;
}

interface SectionDef {
  id: CreditsSectionId;
  biome: BiomeKey;
  sky: SkyKey;
  act: string;
  place: string;
  spawns: LevelSpawnConfig[];
  /** Swarm config; default: the swarm of the campaign level in this biome. */
  swarm?: SwarmConfig | null;
  /** Paper planes circle here (null: no planes). */
  planes: { center: THREE.Vector3; radius: number } | null;
  keyframes: (p: Parade) => CinematicKeyframe[];
  gags: (p: Parade) => CinematicCue[];
  cards: CreditCard[];
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------------------
// Props owned by the parade
// ---------------------------------------------------------------------------

/** Folded paper dart: two wings and a keel. */
function paperPlaneGeometry(): THREE.BufferGeometry {
  const nose = [0, 0, 0.55];
  const tail = [0, 0.02, -0.42];
  const left = [-0.38, 0.06, -0.44];
  const right = [0.38, 0.06, -0.44];
  const keel = [0, -0.14, -0.38];
  const tris = [nose, left, tail, nose, tail, right, nose, keel, tail];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
  g.computeVertexNormals();
  return g;
}

class PaperPlaneSquadron {
  public readonly group = new THREE.Group();
  private planes: THREE.Mesh[] = [];
  private center = new THREE.Vector3();
  private radius = 6;
  private t = 0;
  private tmp = new THREE.Vector3();

  constructor(count = 6) {
    this.group.name = 'credits_paper_planes';
    const geo = paperPlaneGeometry();
    const colors = [0xfff8e8, 0xf5b73b, 0xd3ece6, 0xf2a7b5, 0xfff8e8, 0xc9d7e6];
    for (let i = 0; i < count; i++) {
      const mat = createStylizedMaterial({ color: colors[i % colors.length], side: THREE.DoubleSide });
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.scale.setScalar(1.3);
      this.planes.push(m);
      this.group.add(m);
    }
    this.group.visible = false;
  }

  public setOrbit(center: THREE.Vector3 | null, radius = 6) {
    this.group.visible = !!center;
    if (center) this.center.copy(center);
    this.radius = radius;
  }

  private at(i: number, t: number, out: THREE.Vector3) {
    const n = this.planes.length;
    const a = t * 0.55 + (i / n) * Math.PI * 2;
    const r = this.radius * (0.8 + (i % 3) * 0.14);
    return out.set(
      this.center.x + Math.cos(a) * r,
      this.center.y + Math.sin(t * 1.3 + i * 1.7) * 0.9 + (i % 2) * 0.8,
      this.center.z + Math.sin(a) * r
    );
  }

  public update(delta: number) {
    if (!this.group.visible) return;
    this.t += delta;
    this.planes.forEach((p, i) => {
      this.at(i, this.t, p.position);
      p.lookAt(this.at(i, this.t + 0.08, this.tmp));
      p.rotateZ(Math.sin(this.t * 2 + i) * 0.35 - 0.3);
    });
  }
}

/** Paper rockets for the keynote fireworks: fly up with a smoke trail, burst at the apex. */
class PaperRocketFireworks {
  public readonly group = new THREE.Group();
  private rockets: { mesh: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; t: number; life: number; color: number }[] = [];
  private pool: THREE.Mesh[] = [];
  private fx: FXSystem;
  private dir = new THREE.Vector3();

  constructor(fx: FXSystem) {
    this.fx = fx;
    this.group.name = 'credits_rockets';
    const geo = new THREE.ConeGeometry(0.22, 0.9, 5);
    geo.rotateX(Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(geo, createStylizedMaterial({ color: i % 2 ? 0xd4455c : 0xfff8e8 }));
      m.visible = false;
      this.pool.push(m);
      this.group.add(m);
    }
  }

  public get activeCount(): number {
    return this.rockets.length;
  }

  public launch(from: THREE.Vector3, to: THREE.Vector3, color: number) {
    const mesh = this.pool.find((m) => !m.visible);
    if (!mesh) return;
    mesh.visible = true;
    mesh.position.copy(from);
    this.rockets.push({ mesh, from: from.clone(), to: to.clone(), t: 0, life: 1.05, color });
  }

  public clear() {
    for (const r of this.rockets) r.mesh.visible = false;
    this.rockets = [];
  }

  public update(delta: number) {
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.t += delta;
      const k = Math.min(1, r.t / r.life);
      // Ease out: fast off the stage, slowing into the apex.
      const e = 1 - (1 - k) * (1 - k);
      const prev = r.mesh.position.clone();
      r.mesh.position.lerpVectors(r.from, r.to, e);
      r.mesh.position.x += Math.sin(k * Math.PI) * 0.8;
      this.dir.copy(r.mesh.position).sub(prev);
      if (this.dir.lengthSq() > 1e-6) r.mesh.lookAt(r.mesh.position.clone().add(this.dir));
      this.fx.trail(r.mesh.position.clone(), 0xfff3d6, 0.3);
      if (k >= 1) {
        r.mesh.visible = false;
        this.fx.burst(r.to, r.color, 90, 13, 0.55);
        this.fx.burst(r.to, 0xfff8e8, 40, 8, 0.4);
        this.fx.shockwave(r.to, r.color, 7, 0.6);
        this.rockets.splice(i, 1);
      }
    }
  }
}

/** Canvas doodle on the hinge cast. */
function castTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f7f3ea';
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = 'rgba(160, 140, 110, 0.18)';
  for (let i = 0; i < 260; i++) ctx.fillRect(Math.random() * 512, Math.random() * 256, 2, 2);
  ctx.font = 'bold 40px "Comic Sans MS", "Marker Felt", cursive';
  ctx.fillStyle = '#2b5fd9';
  ctx.fillText('Get well soon!', 40, 92);
  ctx.font = '30px "Comic Sans MS", "Marker Felt", cursive';
  ctx.fillStyle = '#d4455c';
  ctx.fillText('♥ Tim', 300, 150);
  ctx.fillStyle = '#3e2f27';
  ctx.fillText('AppleCare: no', 60, 206);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The defeated iPhone Duo on the keynote stage: folded shut, plastered, a cast on the hinge, sand trickling out. */
class StagePhone {
  public readonly group = new THREE.Group();
  public readonly phone = new IPhoneDuoModel();
  private sand: THREE.Points;
  private sandVel: Float32Array;
  private t = 0;
  /** Plaster and hinge cast, fitted to the phone once its GLB has loaded. */
  private extras = new THREE.Group();
  private fitted = false;

  constructor() {
    this.group.name = 'credits_stage_phone';
    const phone = this.phone;
    this.group.add(phone.rootGroup, phone.overlay);
    phone.applyFoldAngle(Math.PI * 0.5);
    phone.targetFoldAngle = Math.PI * 0.5;
    phone.wetness = 0.35;
    phone.grit = 1;
    phone.triggerPanicScreen();

    // The orbiting keynote shield is gone for good.
    phone.overlay.visible = false;
    this.group.add(this.extras);
    this.extras.visible = false;

    // Sand trickling out of the hinge (recycled points, phone-local space).
    const n = 140;
    const pos = new Float32Array(n * 3);
    this.sandVel = new Float32Array(n);
    for (let i = 0; i < n; i++) this.respawnGrain(pos, i, Math.random());
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.sand = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xe3c58c, size: 0.035, sizeAttenuation: true }));
    this.sand.name = 'credits_hinge_sand';
    this.sand.frustumCulled = false;
    this.group.add(this.sand);

    this.group.scale.setScalar(2.3);
    this.group.rotation.set(-0.08, 0, 0.14);
  }

  /** Hinge edge in group space (sand source), set by `fit()`. */
  private hinge = new THREE.Vector3(0.5, -0.55, 0);

  /**
   * Fit the plaster X on the visible face and the cast around the hinge edge to the phone's
   * real bounds (the GLB replaces the procedural body after loading).
   */
  private fit() {
    // Defeated: no shield, no weak-spot ring, no glowing heat fins.
    for (const part of [this.phone.shield, this.phone.weakRing, this.phone.heatFins]) if (part) part.visible = false;
    this.group.updateMatrixWorld(true);
    const inv = this.group.matrixWorld.clone().invert();
    const box = new THREE.Box3();
    this.phone.rootGroup.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.visible || !m.geometry) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      box.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld).applyMatrix4(inv));
    });
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    this.extras.clear();
    const plaster = createStylizedMaterial({ color: 0xf0c9a2 });
    const strip = new THREE.BoxGeometry(size.x * 0.95, size.y * 0.09, 0.012);
    for (const [y, rot] of [[0.12, 0.55], [0.12, -0.55], [-0.3, 0.2]] as const) {
      const st = new THREE.Mesh(strip, plaster);
      st.position.set(c.x, c.y + y * size.y, box.max.z + 0.012);
      st.rotation.z = rot;
      st.name = 'credits_plaster';
      this.extras.add(st);
    }
    // Cast around the hinge (the +X edge facing the camera's right in the close-up).
    const r = Math.max(size.z * 0.75, 0.12);
    const cast = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, size.y * 0.42, 20),
      createStylizedMaterial({ color: 0xffffff, map: castTexture(), roughness: 0.95 })
    );
    cast.name = 'credits_hinge_cast';
    cast.position.set(box.max.x - r * 0.4, c.y - size.y * 0.08, c.z);
    cast.rotation.y = -Math.PI * 0.62;
    this.extras.add(cast);
    this.hinge.set(box.max.x - r * 0.4, c.y - size.y * 0.3, c.z);
    this.extras.visible = true;
    this.fitted = true;
  }

  private respawnGrain(pos: Float32Array, i: number, age = 0) {
    pos[i * 3] = this.hinge.x + (Math.random() - 0.5) * 0.12;
    pos[i * 3 + 1] = this.hinge.y - age * 1.2 + (Math.random() - 0.5) * 0.4;
    pos[i * 3 + 2] = this.hinge.z + (Math.random() - 0.5) * 0.12;
    this.sandVel[i] = 0.6 + Math.random() * 0.9;
  }

  public update(delta: number) {
    if (!this.group.visible) return;
    this.t += delta;
    this.phone.update(delta);
    if (!this.fitted && (this.phone.glbLoaded || this.t > 3)) this.fit();
    // A tired little twitch every now and then.
    this.group.rotation.z = 0.14 + Math.max(0, Math.sin(this.t * 2.3)) * Math.sin(this.t * 40) * 0.015;
    const attr = this.sand.geometry.getAttribute('position') as THREE.BufferAttribute;
    const pos = attr.array as Float32Array;
    for (let i = 0; i < this.sandVel.length; i++) {
      pos[i * 3 + 1] -= this.sandVel[i] * delta;
      if (pos[i * 3 + 1] < this.hinge.y - 1.2) this.respawnGrain(pos, i);
    }
    attr.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

type Parade = CreditsParade;

const SECTION_DEFS: SectionDef[] = [
  {
    id: 'garden', biome: 'garden', sky: 'garden',
    act: 'Act I · Overture', place: 'Suburban Garden',
    spawns: [
      { type: 'pigeon', altitude: 5.2, x: -14, z: -16, speed: 2.6, patrol: 14 },
      { type: 'pigeon', altitude: 6.4, x: 10, z: -19, speed: -2.9, patrol: 14 },
      { type: 'goose', altitude: 9.4, x: -2, z: -24, speed: 3.4, patrol: 16 }
    ],
    planes: { center: v(-6, 5.5, -15), radius: 7 },
    keyframes: (p) => [
      { from: { pos: v(-34, 15, 12), look: v(-22, 3, -26) }, pos: v(-12, 7.5, 3), look: v(-19, 2, -22), duration: 4, fov: 52 },
      { pos: () => p.special('special-cat').clone().add(v(5, 2.6, 6.5)), look: () => p.special('special-cat'), duration: 2.6, hold: 0.2, fov: 44 },
      { pos: v(5, 5, -8), look: () => p.special('special-sheep', v(15, 0.6, -24)), duration: 3, hold: 0.2, fov: 46 }
    ],
    gags: (p) => [
      { at: 1.4, run: () => p.hit('special-grill') },
      { at: 4.6, run: () => p.hit('special-cat') },
      { at: 6.6, run: () => p.environment.garden.triggerFaintingSheep() },
      { at: 8.4, run: () => p.hit('special-sheep') }
    ],
    cards: [
      { at: 0.5, dur: 4.4, kicker: 'Starring', lines: [{ role: 'The Cat', name: 'as Herself (unbothered)' }, { role: 'The Sheep', name: 'Professional Fainting Ensemble' }, { role: 'The Grill', name: 'Medium Rare' }] },
      { at: 5.3, dur: 4.3, kicker: 'Disclaimer', gag: 'No sheep were harmed. Several fainted dramatically.' }
    ]
  },
  {
    id: 'terminal1', biome: 'terminal1', sky: 'terminal1',
    act: 'Act II · Takeoff', place: 'Terminal 1 Observation Deck',
    spawns: [
      // FL-404 low pass across the apron, timed for the third camera move.
      { type: 'airplane', altitude: 9.5, x: -64, z: -44, speed: 12 },
      { type: 'seagull', altitude: 6.4, x: -8, z: -16, speed: 3.4, patrol: 14 },
      { type: 'seagull', altitude: 8.6, x: 12, z: -20, speed: -3.6, patrol: 15 }
    ],
    planes: { center: v(4, 6, -20), radius: 8 },
    keyframes: (p) => [
      { from: { pos: v(-16, 6.5, 6), look: v(-2, 0, -26) }, pos: v(6, 5, -8), look: () => p.special('special-catering', v(15, 0, -24)), duration: 3.4, fov: 50 },
      { pos: v(20, 7, -40), look: v(38, 15, -74), duration: 3.2, fov: 48 },
      { pos: v(-4, 5.5, -20), look: () => p.birdPos('airplane', v(20, 9, -44)), duration: 3.2, hold: 0.2, fov: 50 }
    ],
    gags: (p) => [
      { at: 0.8, run: () => p.hit('special-baggage-train') },
      { at: 2.2, run: () => p.hit('special-follow-me') },
      { at: 4.0, run: () => p.hit('special-pushback') },
      { at: 5.6, run: () => p.hit('special-follow-me') },
      { at: 7.6, run: () => p.hit('special-baggage-train') }
    ],
    cards: [
      { at: 0.5, dur: 4.4, kicker: 'Ground Crew', lines: [{ role: 'Flight FL-404', name: 'Destination not found' }, { role: 'Baggage Train', name: 'Percussion' }, { role: 'Follow-Me Car', name: 'Choreography' }] },
      { at: 5.3, dur: 4.3, kicker: 'IT Support', gag: 'Have you tried folding it off and on again?' }
    ]
  },
  {
    id: 'hypeLab', biome: 'hypeLab', sky: 'hypeLab',
    act: 'Act III · Startup Hustle', place: 'AI Start-up Office',
    spawns: [
      { type: 'drone', altitude: 5.6, x: -8, z: -9, speed: 3.2, patrol: 11 },
      { type: 'drone', altitude: 7.4, x: 7, z: -13, speed: -3.6, patrol: 12 }
    ],
    planes: { center: v(0, 5.5, -9), radius: 6 },
    keyframes: (p) => [
      { from: { pos: v(-15, 7.5, 5), look: v(0, 2.5, -11) }, pos: v(-10, 4.2, 1.5), look: () => p.special('special-espresso', v(-6, 2, -3)), duration: 3.3, fov: 50 },
      { pos: v(-3, 2.6, 0.5), look: () => p.special('special-robot-vacuum', v(-1, 0.3, -5)), duration: 3.3, fov: 50 },
      { pos: v(6, 5, -2), look: () => p.special('special-agi-hologram', v(0, 4.5, -11)), duration: 3.2, hold: 0.2, fov: 48 }
    ],
    gags: (p) => [
      { at: 1.6, run: () => p.hit('special-espresso') },
      { at: 2.0, run: () => p.hit('special-agi-hologram') },
      { at: 3.8, run: () => p.hit('special-robot-vacuum') },
      { at: 4.5, run: () => p.hit('special-agi-hologram') },
      { at: 6.2, run: () => p.hit('special-robot-vacuum') },
      { at: 7.0, run: () => p.hit('special-agi-hologram') },
      { at: 9.0, run: () => p.hit('special-agi-hologram') }
    ],
    cards: [
      { at: 0.5, dur: 3.0, kicker: 'The Team', lines: [{ role: 'Robot Vacuum', name: 'Chief Roaming Officer' }, { role: 'Espresso Machine', name: 'Head of Steam' }, { role: '"AGI" Hologram', name: 'Two weeks away' }] },
      { at: 3.7, dur: 2.8, kicker: 'Series A', gag: 'We disrupted paper with AI. Valuation: $4.2B (pre-crease).' },
      { at: 6.8, dur: 3.0, kicker: 'Accessibility', gag: 'iAim™ cannot be disabled. This is courage.' }
    ]
  },
  {
    id: 'theCloud', biome: 'theCloud', sky: 'theCloud',
    act: 'Act IV · Neon Float', place: 'The Cloud Data Centre',
    spawns: [
      { type: 'drone', altitude: 8.6, x: -10, z: -16, speed: 3.8, patrol: 14 },
      { type: 'goose', altitude: 12.4, x: 6, z: -24, speed: -3.6, patrol: 16 }
    ],
    planes: { center: v(0, 9, -24), radius: 9 },
    keyframes: (p) => [
      { from: { pos: v(-26, 15, 2), look: v(-12, 4, -21) }, pos: v(-5, 9.5, -6), look: () => p.special('special-server-rack', v(-12, 5, -21)), duration: 3.3, fov: 50 },
      { pos: v(5, 10, -10), look: () => p.special('special-cooling-pod', v(14, 7, -27)), duration: 3.3, fov: 50 },
      { pos: v(-7, 12.5, -24), look: () => p.special('special-agi-core', v(1.5, 10, -42)), duration: 3.2, hold: 0.2, fov: 48 }
    ],
    gags: (p) => [
      { at: 1.0, run: () => p.hit('special-server-rack') },
      { at: 3.6, run: () => p.hit('special-cooling-pod') },
      { at: 5.4, run: () => p.hit('special-maintenance-bot') },
      { at: 7.0, run: () => p.hit('special-agi-core') },
      { at: 9.0, run: () => p.hit('special-agi-core') }
    ],
    cards: [
      { at: 0.5, dur: 3.0, kicker: 'Infrastructure', lines: [{ role: 'AGI Core', name: 'Glowing with confidence' }, { role: 'Maintenance Bot', name: 'Turned it off and on again' }, { role: 'Cooling Pod', name: 'Turbo, mostly' }] },
      { at: 3.7, dur: 2.8, kicker: 'Sustainability Report', gag: 'Powered by 0 GPUs, 1 Sheet of A4 & Espresso.' },
      { at: 6.8, dur: 3.0, kicker: 'Production', lines: [{ role: 'Directed by', name: 'The CinematicDirector' }, { role: 'Music', name: 'ElevenLabs Music (ACE-Step drafts)' }, { role: 'Engine', name: 'three.js & one very patient GPU' }] }
    ]
  },
  {
    id: 'applePark', biome: 'applePark', sky: 'applePark',
    act: 'Act V · Keynote Finale', place: 'Apple Park HQ',
    spawns: [],
    // Origami birds circling the keynote stage.
    swarm: {
      scoreValue: 0,
      palette: [0xfff8e8, 0xffd34d, 0xf2a7b5, 0xd3ece6, 0xff8fa0],
      clusters: [
        { x: -6, z: -40, altitude: 11, patrol: 12, speed: 2.4, size: 6 },
        { x: 6, z: -46, altitude: 14, patrol: 13, speed: -2.8, size: 6 },
        { x: 0, z: -36, altitude: 8.5, patrol: 10, speed: 2.0, size: 5 }
      ]
    },
    planes: { center: v(0, 5.5, -42), radius: 6.5 },
    keyframes: (p) => [
      { from: { pos: v(0, 48, 58), look: v(0, 0, -34) }, pos: v(-26, 15, -10), look: () => p.phonePos(), duration: 3.6, fov: 50 },
      { pos: v(13, 6.5, -30), look: () => p.phonePos(), duration: 3.0, fov: 44 },
      { pos: v(-6.5, 5.2, -31.5), look: () => p.phonePos(), duration: 3.2, hold: 0.2, fov: 42 }
    ],
    gags: (p) => [
      ...[0.6, 1.4, 2.2, 3.0, 3.8, 4.6, 5.4, 6.2, 7.0, 7.6, 8.2, 8.8, 9.4].map((at, i) => ({ at, run: () => p.fireRocket(i) })),
      { at: 0.1, run: () => p.environment.applePark.setAlertLevel(2) },
      { at: 2.5, run: () => p.hit('special-podium') },
      { at: 5.0, run: () => p.hit('special-apple') }
    ],
    cards: [
      { at: 0.5, dur: 3.0, kicker: 'Special Guest', lines: [{ role: 'iPhone Duo', name: 'The Villain (now in a cast)' }, { role: 'The Sandblaster', name: 'Hinge Specialist' }, { role: 'The Paper Rocket', name: 'Stunt Double' }] },
      { at: 3.7, dur: 2.8, kicker: 'Tech Specs', gag: 'IPX8 Water Resistant. IP00 Sandblaster Resistant. Warranty Void.' },
      { at: 6.8, dur: 3.0, kicker: 'Folded by', lines: [{ role: 'Created by', name: 'Marvin & the Agentic Factory' }, { role: 'Crew', name: 'Jen · Moss · Roy · Richmond · Douglas' }, { role: 'Chief Innovation Maverick', name: 'Douglas Reynholm (allegedly)' }] }
    ]
  },
  {
    id: 'outro', biome: 'applePark', sky: 'applePark',
    act: 'Grand Outro', place: 'Apple Park HQ',
    spawns: [],
    swarm: null,
    planes: { center: v(0, 16, -36), radius: 9 },
    keyframes: () => [
      // Crane up and away into the night sky, then hold on the finale card.
      { pos: v(0, 24, -2), look: v(0, 22, -60), duration: 3.6, fov: 54 },
      { pos: v(0, 25, 1), look: v(0, 23, -60), duration: 2.37, fov: 54 }
    ],
    gags: (p) => [
      { at: 0.2, run: () => p.confettiRain(0) },
      { at: 0.3, run: () => p.showFinale() },
      { at: 0.6, run: () => p.fireRocket(0) },
      { at: 1.2, run: () => p.fireRocket(1) },
      { at: 1.6, run: () => p.confettiRain(1) },
      { at: 2.4, run: () => p.fireRocket(2) },
      { at: 2.7, run: () => p.showOneMoreThing() },
      { at: 3.2, run: () => p.confettiRain(2) },
      { at: 4.2, run: () => p.confettiRain(3) }
    ],
    cards: []
  }
];

/** Section start times on the music: 0, 10, 20, 30, 40, 50. */
export const CREDITS_SECTION_STARTS: Record<CreditsSectionId, number> = {
  garden: 0, terminal1: 10, hypeLab: 20, theCloud: 30, applePark: 40, outro: 50
};

// ---------------------------------------------------------------------------
// The parade
// ---------------------------------------------------------------------------

export class CreditsParade {
  public state: CreditsState = 'idle';
  public trigger: CreditsTrigger | null = null;
  /** Section on screen (null when idle). */
  public section: CreditsSectionId | null = null;
  /** Biomes shown during the last run, in order (tests). */
  public visited: BiomeKey[] = [];
  /** Gag / cast cards shown during the last run (tests). */
  public shownCards: string[] = [];
  public rate = 1;

  public readonly environment: Environment;
  private host: CreditsHost;
  private onEnd?: (skipped: boolean) => void;
  private stagePhone: StagePhone | null = null;
  private planes = new PaperPlaneSquadron();
  private rockets: PaperRocketFireworks;
  private cardTimer: number | null = null;
  private withMusic = false;

  private overlay: HTMLElement | null = null;
  private actEl: HTMLElement | null = null;
  private cardEl: HTMLElement | null = null;
  private finaleEl: HTMLElement | null = null;
  private omtEl: HTMLElement | null = null;
  private musicHint: HTMLElement | null = null;

  constructor(host: CreditsHost) {
    this.host = host;
    this.environment = host.environment;
    this.rockets = new PaperRocketFireworks(host.fx);
    host.scene.add(this.planes.group, this.rockets.group);
    if (typeof document !== 'undefined') this.buildOverlay(document.body);
  }

  public get isActive(): boolean {
    return this.state === 'playing';
  }

  /** Total parade length on the shot clock. */
  public get duration(): number {
    return CREDITS_DURATION;
  }

  /** Music state (tests, HUD). */
  public get musicState() {
    return creditsMusic.state;
  }

  /** Start the parade. A running one is replaced. */
  public start(opts: CreditsOptions) {
    if (this.state === 'playing') this.teardown();
    const h = this.host;
    this.state = 'playing';
    this.trigger = opts.trigger;
    this.onEnd = opts.onEnd;
    this.rate = opts.rate ?? 1;
    this.visited = [];
    this.shownCards = [];
    this.withMusic = this.rate === 1;

    // Build every diorama now (hidden): their GLBs stream in while the first sections play.
    for (const s of SECTION_DEFS) h.environment.biome(s.biome);
    this.ensureStagePhone();

    document.body.classList.add('credits-active');
    this.overlay?.classList.add('active');
    this.finaleEl?.classList.remove('show');
    this.omtEl?.classList.remove('show');

    const shots = SECTION_DEFS.map((s) => this.buildShot(s));
    h.director.play(shots);

    if (this.withMusic) {
      void creditsMusic.play({ fadeInMs: 400 }).then((ok) => {
        // A late start (still loading): jump to where the parade is, so the cuts stay on the beat.
        if (ok && this.state === 'playing' && Math.abs(creditsMusic.currentTime - this.paradeTime) > 0.12) creditsMusic.seek(this.paradeTime);
      });
    }
  }

  /** Parade time in seconds since the start (music position). */
  public get paradeTime(): number {
    if (!this.section) return 0;
    return CREDITS_SECTION_STARTS[this.section] + this.host.director.elapsed;
  }

  /** Space / Esc: same as the director skip. */
  public skip(): boolean {
    if (this.state !== 'playing') return false;
    return this.host.director.skip();
  }

  /** Silent stop for a level change: no world restore, no onEnd. */
  public cancel() {
    if (this.state !== 'playing') return;
    this.onEnd = undefined;
    this.teardown();
    // The director chain belongs to us: end it without our own end handling.
    if (this.host.director.currentShotId?.startsWith('credits-')) this.host.director.stop();
  }

  public update(delta: number) {
    if (this.state !== 'playing') return;
    this.planes.update(delta);
    this.rockets.update(delta);
    this.stagePhone?.update(delta);
    this.musicHint?.classList.toggle('hidden', !this.withMusic || creditsMusic.state !== 'blocked');
    this.syncToMusic();
  }

  /**
   * The music is the master clock. Long frames (the game clamps a frame to 0.1 s, e.g. while a
   * diorama builds) leave the parade behind: fast-forward the director by the gap. A music start
   * that came late is seeked to the parade instead.
   */
  private syncToMusic() {
    if (!this.withMusic || creditsMusic.state !== 'playing' || !this.section) return;
    const drift = creditsMusic.currentTime - this.paradeTime;
    if (drift > 0.08) this.host.director.update(drift);
    else if (drift < -0.25) creditsMusic.seek(this.paradeTime);
  }

  // -------------------------------------------------------------------------
  // Helpers for the section scripts
  // -------------------------------------------------------------------------

  /** Live position of a biome special target (fallback if the biome has no such target). */
  public special(id: string, fallback = v(0, 2, -15)): THREE.Vector3 {
    const st = this.findSpecial(id);
    return st ? st.getPosition() : fallback;
  }

  /** Trigger a biome gag exactly as a hit would (points are ignored). */
  public hit(id: string) {
    if (this.state !== 'playing') return;
    try {
      this.findSpecial(id)?.hit();
    } catch (err) {
      console.warn(`credits gag ${id} failed`, err);
    }
  }

  public birdPos(type: string, fallback: THREE.Vector3): THREE.Vector3 {
    const b = this.host.birdManager.birds.find((x) => x.type === type && x.alive);
    return b ? b.mesh.position.clone() : fallback;
  }

  public phonePos(): THREE.Vector3 {
    const g = this.stagePhone?.group;
    return g ? g.getWorldPosition(new THREE.Vector3()).add(v(0, 0.4, 0)) : v(0, 4, -42);
  }

  public fireRocket(i: number) {
    const side = i % 2 ? 1 : -1;
    const from = v(side * (7 + (i % 3) * 2.5), 1.2, -43 + (i % 4));
    const to = v(side * (2 + Math.random() * 9), 16 + Math.random() * 8, -40 - Math.random() * 8);
    const colors = [0xffd34d, 0xff4d8d, 0x7fe7ff, 0x5aa66a, 0xf5b73b];
    this.rockets.launch(from, to, colors[i % colors.length]);
  }

  public confettiRain(i: number) {
    try {
      confetti({
        particleCount: 140, spread: 140, startVelocity: 38, gravity: 0.8, ticks: 260,
        origin: { x: 0.15 + (i % 4) * 0.23, y: -0.05 },
        colors: ['#fff8e8', '#f5b73b', '#d4455c', '#2b8780', '#f2a7b5', '#ffffff']
      });
    } catch { /* no canvas (tests without DOM) */ }
  }

  public showFinale() {
    this.finaleEl?.classList.add('show');
    this.shownCards.push('THANK YOU FOR FOLDING!');
  }

  public showOneMoreThing() {
    if (!this.omtEl) return;
    const bonus = CAMPAIGN_LEVELS.find((l) => l.isBonus);
    this.omtEl.innerHTML = `<b>One more thing…</b> Bonus level unlocked: ${bonus ? `${bonus.icon} <i>${bonus.title}</i> · ${bonus.location}` : '🌆 Rooftop Skyline'}!`;
    this.omtEl.classList.add('show');
    this.shownCards.push(this.omtEl.textContent ?? '');
  }

  // -------------------------------------------------------------------------

  private findSpecial(id: string): SpecialTarget | undefined {
    const key = this.environment.currentBiome;
    if (!key) return undefined;
    return this.environment.peekBiome(key)?.specialTargets.find((s) => s.id === id);
  }

  private buildShot(s: SectionDef): CinematicShot {
    const cues: CinematicCue[] = [
      { at: 0, run: () => this.enterSection(s) },
      ...s.gags(this),
      ...s.cards.map((c) => ({ at: c.at, run: () => this.showCard(c) }))
    ];
    return {
      id: `credits-${s.id}`,
      keyframes: s.keyframes(this),
      skippable: true,
      rate: this.rate,
      cues,
      onEnd: (skipped) => {
        if (this.state !== 'playing') return;
        // Chained shots end with skipped = false; the last one (or a skip) ends the parade.
        if (skipped || s.id === 'outro') this.finish(skipped);
      }
    };
  }

  private enterSection(s: SectionDef) {
    const h = this.host;
    this.section = s.id;
    if (h.environment.currentBiome !== s.biome || s.id !== 'outro') {
      h.environment.setBiome(s.biome);
      h.atmosphere.apply(SKY_PRESETS[s.sky]);
    }
    if (!this.visited.includes(s.biome)) this.visited.push(s.biome);
    if (s.id !== 'outro') {
      h.birdManager.loadLevelSpawns(s.spawns);
      const level = CAMPAIGN_LEVELS.find((l) => l.biome === s.biome);
      h.flock.setLevel(s.swarm === undefined ? level?.swarm : s.swarm);
    }
    this.rockets.clear();
    this.planes.setOrbit(s.planes?.center ?? null, s.planes?.radius);
    if (this.stagePhone) this.stagePhone.group.visible = s.biome === 'applePark';
    if (this.actEl) {
      this.actEl.innerHTML = `<span>${s.act}</span><b>${s.place}</b>`;
      this.actEl.classList.remove('show');
      void this.actEl.offsetWidth;
      this.actEl.classList.toggle('show', s.id !== 'outro');
    }
    this.hideCard();
  }

  private showCard(c: CreditCard) {
    const el = this.cardEl;
    if (!el || this.state !== 'playing') return;
    const lines = (c.lines ?? []).map((l) => `<div class="credits-line"><span>${l.role}</span><b>${l.name}</b></div>`).join('');
    el.innerHTML = `<div class="credits-kicker">${c.kicker}</div>${lines}${c.gag ? `<div class="credits-gag">“${c.gag}”</div>` : ''}`;
    el.classList.toggle('gag', !!c.gag);
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    this.shownCards.push(c.gag ?? c.lines?.map((l) => `${l.role}: ${l.name}`).join(' · ') ?? c.kicker);
    if (this.cardTimer !== null) window.clearTimeout(this.cardTimer);
    this.cardTimer = window.setTimeout(() => this.hideCard(), (c.dur / this.rate) * 1000);
  }

  private hideCard() {
    if (this.cardTimer !== null) window.clearTimeout(this.cardTimer);
    this.cardTimer = null;
    this.cardEl?.classList.remove('show');
  }

  private ensureStagePhone() {
    const park = this.environment.applePark;
    if (!this.stagePhone) {
      this.stagePhone = new StagePhone();
      // On the keynote stage (stage group sits at z = -44, its deck ~1.2 m up).
      this.stagePhone.group.position.set(0, 3.7, -41.5);
    }
    // Lives in the Apple Park biome group, so it shows and hides with the diorama.
    park.group.add(this.stagePhone.group);
    this.stagePhone.group.visible = false;
  }

  /** Parade over: hand the world back to the current level and tell the owner. */
  private finish(skipped: boolean) {
    const h = this.host;
    const onEnd = this.onEnd;
    this.onEnd = undefined;
    this.teardown();
    const lvl = h.currentLevel;
    if (lvl) {
      h.environment.setBiome(lvl.biome);
      h.atmosphere.apply(SKY_PRESETS[lvl.sky]);
    }
    // The finale's boss is gone; a replay restarts its level in the game.
    h.birdManager.loadLevelSpawns([]);
    h.flock.setLevel(null);
    onEnd?.(skipped);
  }

  /** Stop music, drop props and the overlay. */
  private teardown() {
    this.state = 'idle';
    this.section = null;
    this.hideCard();
    this.rockets.clear();
    this.planes.setOrbit(null);
    if (this.stagePhone) {
      this.stagePhone.group.visible = false;
      this.stagePhone.group.removeFromParent();
    }
    if (this.withMusic) void creditsMusic.stop({ fadeOutMs: 600 });
    this.withMusic = false;
    document.body.classList.remove('credits-active');
    this.overlay?.classList.remove('active');
    this.actEl?.classList.remove('show');
    this.finaleEl?.classList.remove('show');
    this.omtEl?.classList.remove('show');
    this.musicHint?.classList.add('hidden');
  }

  private buildOverlay(root: HTMLElement) {
    const o = document.createElement('div');
    o.id = 'credits-overlay';
    o.className = 'credits-overlay';
    o.innerHTML = `
      <div id="credits-act" class="credits-act"></div>
      <div id="credits-card" class="credits-card"></div>
      <div id="credits-finale" class="credits-finale">
        <h1>THANK YOU<br/>FOR FOLDING!</h1>
        <p id="credits-omt" class="credits-omt"></p>
      </div>
      <button id="credits-music-hint" class="credits-music-hint hidden" type="button">🔇 Click anywhere to start the credits music</button>`;
    root.appendChild(o);
    this.overlay = o;
    this.actEl = o.querySelector('#credits-act');
    this.cardEl = o.querySelector('#credits-card');
    this.finaleEl = o.querySelector('#credits-finale');
    this.omtEl = o.querySelector('#credits-omt');
    this.musicHint = o.querySelector('#credits-music-hint');
    // The click itself is the gesture CreditsMusic waits for; it must not reach the game.
    this.musicHint?.addEventListener('pointerdown', (e) => e.stopPropagation());
  }
}

