import * as THREE from 'three';
import { createStylizedMaterial } from '../../materials';
import { sound } from '../../sound';
import { glowTexture } from '../../textures';
import { ASSETS, boundsOf, instanceAll, modelLoader } from '../../assetLoader';
import { buildMistSea, type MistSea } from './cityscape';
import { PropBurst } from './burst';
import { makeGlow, makeLightCone } from './props';
import type { Biome, SpecialTarget } from './types';

const CL = ASSETS.worlds.cloud;

/** Height of the cloud sea far below the islands. */
const SEA_Y = -28;
/** Rack scale: the real 2.2 m rack reads as a toy next to the oversized folding table otherwise. */
const RACK_SCALE = 1.5;
/** Width of one scaled rack (racks butt together along X). */
const RACK_W = 0.8 * RACK_SCALE;

const LED_COLORS = { teal: 0x4fe3d0, amber: 0xffb347, coral: 0xff6b5e } as const;
type LedKey = keyof typeof LED_COLORS;

/** A floating island the gameplay props stand on. Bobs gently; props are its children. */
interface Island {
  group: THREE.Group;
  baseY: number;
  phase: number;
  amp: number;
}

/** Light up the LED / glow materials of a cached GLB (shared by all of its clones). */
function lightUp(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const m = mat as THREE.MeshStandardMaterial;
      if (!m.isMeshStandardMaterial || m.userData.clLit) continue;
      m.userData.clLit = true;
      if (m.name.startsWith('ft_led_')) {
        m.emissive.copy(m.color);
        m.emissiveIntensity = 2.0;
        m.toneMapped = false;
      }
    }
  });
}

/** Give the LED meshes under `root` their own material copies (one set per rack row). */
function ownLeds(root: THREE.Object3D, shared: Map<string, THREE.MeshStandardMaterial>): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.name.startsWith('rack_leds_')) return;
    const src = mesh.material as THREE.MeshStandardMaterial;
    let mat = shared.get(mesh.name);
    if (!mat) {
      mat = src.clone();
      shared.set(mesh.name, mat);
    }
    mesh.material = mat;
  });
}

/**
 * Data pulses: glowing points that race along arcs between the islands (the "network").
 * One Points object for all arcs, positions rewritten per frame.
 */
class DataPulses {
  public readonly points: THREE.Points;
  private arcs: { a: () => THREE.Vector3; b: () => THREE.Vector3; lift: number; speed: number; offset: number }[] = [];
  private readonly perArc = 7;
  private readonly tmp = new THREE.Vector3();
  private readonly mid = new THREE.Vector3();
  private positions: Float32Array;
  private time = 0;

  constructor(arcs: { a: () => THREE.Vector3; b: () => THREE.Vector3; lift: number; color: number }[]) {
    this.positions = new Float32Array(arcs.length * this.perArc * 3);
    const colors = new Float32Array(arcs.length * this.perArc * 3);
    const c = new THREE.Color();
    arcs.forEach((arc, i) => {
      this.arcs.push({ a: arc.a, b: arc.b, lift: arc.lift, speed: 0.22 + (i % 3) * 0.05, offset: i * 0.37 });
      c.setHex(arc.color);
      for (let k = 0; k < this.perArc; k++) colors.set([c.r, c.g, c.b], (i * this.perArc + k) * 3);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      map: glowTexture(), size: 0.9, sizeAttenuation: true, vertexColors: true,
      transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    this.points.name = 'cl_data_pulses';
    this.points.frustumCulled = false;
  }

  public update(delta: number) {
    this.time += delta;
    this.arcs.forEach((arc, i) => {
      const a = arc.a();
      const b = arc.b();
      this.mid.addVectors(a, b).multiplyScalar(0.5).add(this.tmp.set(0, arc.lift, 0));
      for (let k = 0; k < this.perArc; k++) {
        // A short train of pulses: the head leads, the tail trails behind it.
        const t = (this.time * arc.speed + arc.offset - k * 0.018) % 1;
        const u = t < 0 ? t + 1 : t;
        const inv = 1 - u;
        this.tmp.set(
          inv * inv * a.x + 2 * inv * u * this.mid.x + u * u * b.x,
          inv * inv * a.y + 2 * inv * u * this.mid.y + u * u * b.y,
          inv * inv * a.z + 2 * inv * u * this.mid.z + u * u * b.z
        );
        this.positions.set([this.tmp.x, this.tmp.y, this.tmp.z], (i * this.perArc + k) * 3);
      }
    });
    (this.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}

/**
 * Procedural glow for the AGI core: the import finish strips emissive maps, so the world
 * builds the glow itself from a pulsing emissive copy of the core material, layered additive
 * halo sprites, an orbiting particle aura on three tilted rings and an uplink beam.
 */
class CoreAura {
  public readonly group = new THREE.Group();
  public readonly halo: THREE.Sprite;
  private readonly innerHalo: THREE.Sprite;
  private readonly aura: THREE.Points;
  private readonly beam: THREE.Mesh;
  private readonly ringTilt: THREE.Euler[] = [
    new THREE.Euler(0.4, 0, 0.2), new THREE.Euler(-0.5, 0.6, 0), new THREE.Euler(0.1, 1.2, -0.7)
  ];
  private readonly perRing = 22;
  private readonly radius: number;
  private positions: Float32Array;
  private time = 0;
  /** 0 = calm, 1 = full overload (decays). */
  public overload = 0;
  public coreMaterial: THREE.MeshStandardMaterial | null = null;

  constructor(radius: number) {
    this.radius = radius;
    this.group.name = 'agi_core_aura';
    this.halo = makeGlow(0x6ff2e0, radius * 3.4, 0.55);
    this.halo.name = 'agi_core_halo';
    this.innerHalo = makeGlow(0xd8fff8, radius * 1.6, 0.8);
    this.group.add(this.halo, this.innerHalo);

    this.positions = new Float32Array(this.ringTilt.length * this.perRing * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.aura = new THREE.Points(geo, new THREE.PointsMaterial({
      map: glowTexture(), color: 0x9ffcf0, size: 0.42, sizeAttenuation: true,
      transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    this.aura.name = 'agi_core_particles';
    this.aura.frustumCulled = false;
    this.group.add(this.aura);

    this.beam = makeLightCone(0x6ff2e0, 70, radius * 0.55, 0.13);
    this.beam.rotation.x = Math.PI;
    this.beam.name = 'agi_core_beam';
    this.group.add(this.beam);
  }

  public update(delta: number) {
    this.time += delta;
    this.overload = Math.max(0, this.overload - delta * 0.45);
    const o = this.overload;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 2.4);
    if (this.coreMaterial) this.coreMaterial.emissiveIntensity = 0.55 + pulse * 0.35 + o * 2.2;
    const flicker = o > 0 ? (Math.sin(this.time * 41) > 0 ? 1 : 0.55) : 1;
    (this.halo.material as THREE.SpriteMaterial).opacity = (0.42 + pulse * 0.18 + o * 0.4) * flicker;
    this.halo.scale.setScalar(this.radius * (3.2 + pulse * 0.35 + o * 2.4));
    (this.halo.material as THREE.SpriteMaterial).color.setHex(o > 0.25 ? 0xff8a7a : 0x6ff2e0);
    (this.innerHalo.material as THREE.SpriteMaterial).opacity = 0.65 + pulse * 0.2;
    (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.1 + pulse * 0.05 + o * 0.25;

    const spin = 0.9 + o * 5;
    const r = this.radius * (1.15 + o * 0.9);
    const v = new THREE.Vector3();
    this.ringTilt.forEach((tilt, ri) => {
      const q = new THREE.Quaternion().setFromEuler(tilt);
      for (let k = 0; k < this.perRing; k++) {
        const a = (k / this.perRing) * Math.PI * 2 + this.time * spin * (ri % 2 ? -1 : 1);
        const wobble = 1 + Math.sin(a * 3 + this.time * 2) * 0.06;
        v.set(Math.cos(a) * r * wobble, Math.sin(a * 2 + ri) * 0.12, Math.sin(a) * r * wobble).applyQuaternion(q);
        this.positions.set([v.x, v.y, v.z], (ri * this.perRing + k) * 3);
      }
    });
    (this.aura.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}

/**
 * The Cloud — a data centre on floating cloud islands at neon night. The folding table stands
 * on the home island; around it float a rack row (overheats when hit), a cooling pod (turbo
 * fan), a patrolling maintenance bot and, on the highest island, the glowing "AGI" core. Data
 * pulses race between the islands, the cloud sea glows violet far below.
 */
export class TheCloudBiome implements Biome {
  public group = new THREE.Group();
  public specialTargets: SpecialTarget[] = [];

  private time = 0;
  private burst = new PropBurst(200);
  private islands: Island[] = [];
  private mistSea: MistSea;

  // Rack row (island A)
  private rackIsland!: Island;
  private rackRow = new THREE.Group();
  private rackLeds = new Map<string, THREE.MeshStandardMaterial>();
  private rackDoors: { door: THREE.Object3D; open: number }[] = [];
  private rackTimer = 0;
  private rackAlarm: THREE.Sprite;

  // Maintenance bot (island A)
  private bot = new THREE.Group();
  private botT = 0;
  private botTimer = 0;
  private botSpin = 0;

  // Cooling pod (island B)
  private coolIsland!: Island;
  private coolPod = new THREE.Group();
  private coolingFan: THREE.Object3D | null = null;
  private coolingGlow: THREE.MeshStandardMaterial | null = null;
  private coolTimer = 0;

  // AGI core (island C)
  private coreIsland!: Island;
  private core = new THREE.Group();
  private coreAura: CoreAura;
  private coreTimer = 0;
  /** Height of the core's centre above its island deck. */
  private coreCenterY = 2.4;

  private pulses: DataPulses;
  private uplinkCones: THREE.Mesh[] = [];
  private homeLeds: THREE.MeshStandardMaterial[] = [];

  constructor() {
    this.group.name = 'the_cloud_biome';
    this.group.add(this.burst.mesh);

    this.buildHome();
    this.rackIsland = this.island('cl_island_racks', new THREE.Vector3(-12, 3.2, -21), 1.0, 0.5, 0.0);
    this.coolIsland = this.island('cl_island_cooling', new THREE.Vector3(14, 4.6, -27), 1.1, -0.45, 1.7);
    this.coreIsland = this.island('cl_island_core', new THREE.Vector3(1.5, 7.4, -42), 1.3, 0.0, 3.1);
    this.buildRackRow();
    this.buildBot();
    this.buildCooling();
    this.coreAura = new CoreAura(2.3);
    this.buildCore();
    this.buildFarIslands();

    this.mistSea = buildMistSea(SEA_Y, 0x2a2862);
    // The shared mist sea mixes its upper layers toward warm cream (golden hour); at neon night
    // they should stay violet/lilac.
    const tints = [0x2a2862, 0x4a3f8e, 0x6c5fb4];
    this.mistSea.group.children.forEach((m, i) => {
      const mat = (m as THREE.Mesh).material as THREE.MeshBasicMaterial;
      mat.color.setHex(tints[i] ?? tints[tints.length - 1]);
    });
    this.group.add(this.mistSea.group);

    this.rackAlarm = makeGlow(0xff5a4a, 5, 0);
    this.rackAlarm.position.set(0, 3.9, -0.4);
    this.rackIsland.group.add(this.rackAlarm);

    const home = () => new THREE.Vector3(0, 0.3, -6);
    this.pulses = new DataPulses([
      { a: home, b: () => this.rackIsland.group.position.clone().add(new THREE.Vector3(0, 0.3, 0)), lift: 4, color: 0x4fe3d0 },
      { a: home, b: () => this.coolIsland.group.position.clone().add(new THREE.Vector3(0, 0.3, 0)), lift: 5, color: 0xff9ad0 },
      { a: home, b: () => this.coreIsland.group.position.clone().add(new THREE.Vector3(0, 0.3, 0)), lift: 9, color: 0x9ffcf0 },
      { a: () => this.rackIsland.group.position.clone(), b: () => this.coreIsland.group.position.clone(), lift: 7, color: 0xffb347 },
      { a: () => this.coolIsland.group.position.clone(), b: () => this.coreIsland.group.position.clone(), lift: 6, color: 0x4fe3d0 }
    ]);
    this.group.add(this.pulses.points);

    // Order matters: the intro flyover visits the first four (ground gags first, hero last).
    this.specialTargets = [
      {
        id: 'special-server-rack', kind: 'server_rack', name: '🔥 Server Rack', radius: 3.0,
        getPosition: () => this.rackRow.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.8, 0)),
        hit: () => this.hitRacks(),
        bonusSheet: true,
        banner: { title: '🔥 RACK OVERHEATED!', sub: 'Have you tried turning it off and on again?' }
      },
      {
        id: 'special-cooling-pod', kind: 'cooling_pod', name: '❄️ Cooling Pod', radius: 3.0,
        getPosition: () => this.coolPod.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 2.6, 0)),
        hit: () => this.hitCooling(),
        bonusSheet: true,
        banner: { title: '❄️ TURBO COOLING!', sub: 'Fan speed: yes. Electricity bill: also yes.' }
      },
      {
        id: 'special-maintenance-bot', kind: 'maintenance_bot', name: '🤖 Maintenance Bot', radius: 2.0,
        getPosition: () => this.bot.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.2, 0)),
        hit: () => this.hitBot(),
        bonusSheet: true,
        banner: { title: '🤖 BOT SPIN CYCLE!', sub: 'Ticket closed: works as designed.' }
      },
      {
        id: 'special-agi-core', kind: 'agi_core', name: '🧠 AGI Core', radius: 3.4,
        getPosition: () => this.core.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, this.coreCenterY, 0)),
        hit: () => this.hitCore(),
        bonusSheet: true,
        banner: { title: '🧠 AGI OVERLOAD!', sub: 'Superintelligence achieved. It was a cron job.' }
      }
    ];
  }

  // ---------------------------------------------------------------------------
  // Islands
  // ---------------------------------------------------------------------------

  /** A cloud island (procedural disc until the GLB arrives). Deck top at the group origin. */
  private island(name: string, pos: THREE.Vector3, scale: number, yaw: number, phase: number): Island {
    const g = new THREE.Group();
    g.name = name;
    g.position.copy(pos);
    g.rotation.y = yaw;
    const placeholder = new THREE.Mesh(new THREE.CylinderGeometry(6 * scale, 4.5 * scale, 0.5, 24), createStylizedMaterial({ color: 0xd8cfe0 }));
    placeholder.position.y = -0.25;
    g.add(placeholder);
    modelLoader.swapIn(g, CL.cloudIsland, (m) => {
      lightUp(m);
      m.scale.setScalar(scale);
    }, [placeholder]);
    this.group.add(g);
    const island = { group: g, baseY: pos.y, phase, amp: 0.25 };
    this.islands.push(island);
    return island;
  }

  /** Home island under the folding table, flanked by two decorative rack rows. */
  private buildHome() {
    const g = new THREE.Group();
    g.name = 'cl_island_home';
    g.position.set(0, 0, -1);
    const placeholder = new THREE.Mesh(new THREE.CylinderGeometry(9.6, 7, 0.5, 32), createStylizedMaterial({ color: 0xd8cfe0 }));
    placeholder.position.y = -0.25;
    g.add(placeholder);
    modelLoader.swapIn(g, CL.cloudIsland, (m) => {
      lightUp(m);
      m.scale.setScalar(1.6);
      // Home deck lights pulse slowly (own copy, the other islands stay steady).
      const lights = m.getObjectByName('island_deck_lights') as THREE.Mesh | undefined;
      if (lights) {
        const mat = (lights.material as THREE.MeshStandardMaterial).clone();
        lights.material = mat;
        this.homeLeds.push(mat);
      }
    }, [placeholder]);
    this.group.add(g);

    modelLoader.loadShared(CL.serverRack).then((rack) => {
      lightUp(rack);
      const s = new THREE.Vector3(RACK_SCALE, RACK_SCALE, RACK_SCALE);
      const transforms: THREE.Matrix4[] = [];
      for (const side of [-1, 1]) {
        // Front (+Z) turned toward the table.
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -side * Math.PI / 2 + side * 0.35);
        for (let i = 0; i < 3; i++) transforms.push(new THREE.Matrix4().compose(new THREE.Vector3(side * 8.2 + side * i * 0.42, 0, 1.8 - i * RACK_W * 0.95), q, s));
      }
      const racks = instanceAll(rack, transforms);
      racks.name = 'cl_home_racks';
      g.add(racks);
    }).catch(() => undefined);
  }

  /** Rack row on island A: four racks with their own LED materials, so only they overheat. */
  private buildRackRow() {
    this.rackRow.name = 'cl_rack_row';
    this.rackRow.position.set(0, 0, -1.2);
    const placeholder = new THREE.Mesh(new THREE.BoxGeometry(RACK_W * 4, 2.2 * RACK_SCALE, 1.1 * RACK_SCALE), createStylizedMaterial({ color: 0x3a4664 }));
    placeholder.position.y = 1.1 * RACK_SCALE;
    this.rackRow.add(placeholder);
    this.rackIsland.group.add(this.rackRow);
    modelLoader.loadShared(CL.serverRack).then((shared) => {
      lightUp(shared);
      for (let i = 0; i < 4; i++) {
        const rack = shared.clone();
        rack.name = `cl_rack_${i}`;
        rack.scale.setScalar(RACK_SCALE);
        rack.position.x = (i - 1.5) * RACK_W;
        ownLeds(rack, this.rackLeds);
        const door = rack.getObjectByName('rack_door');
        // Every other door is closed; the open ones show the blinking blades.
        if (door) {
          const open = door.rotation.y;
          if (i % 2) door.rotation.y = 0;
          this.rackDoors.push({ door, open: i % 2 ? 0 : open });
        }
        this.rackRow.add(rack);
      }
      placeholder.removeFromParent();
    }).catch(() => undefined);
  }

  private buildBot() {
    this.bot.name = 'cl_maintenance_bot';
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2, 1.2), createStylizedMaterial({ color: 0xf4f1ea }));
    box.position.y = 1;
    this.bot.add(box);
    modelLoader.swapIn(this.bot, ASSETS.props.maintenance_bot, (m) => m.scale.setScalar(2.0), [box]);
    // Little teal status light above the bot.
    const lamp = makeGlow(0x4fe3d0, 0.9, 0.9);
    lamp.position.y = 2.45;
    lamp.name = 'cl_bot_lamp';
    this.bot.add(lamp);
    this.rackIsland.group.add(this.bot);
    this.placeBot();
  }

  private placeBot() {
    // Patrol loop in front of the rack row.
    const rx = 3.2;
    const rz = 0.9;
    const cz = 1.7;
    this.bot.position.set(Math.cos(this.botT) * rx, 0, cz + Math.sin(this.botT) * rz);
    const dx = -Math.sin(this.botT) * rx;
    const dz = Math.cos(this.botT) * rz;
    this.bot.rotation.y = Math.atan2(dx, dz) + this.botSpin;
  }

  private buildCooling() {
    this.coolPod.name = 'cl_cooling_pod';
    const placeholder = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 2, 4.2, 16), createStylizedMaterial({ color: 0xf4efe2 }));
    placeholder.position.y = 2.1;
    this.coolPod.add(placeholder);
    this.coolIsland.group.add(this.coolPod);
    modelLoader.swapIn(this.coolPod, CL.coolingPod, (pod) => {
      lightUp(pod);
      pod.scale.setScalar(1.5);
      this.coolingFan = pod.getObjectByName('cooling_fan') ?? null;
      const glow = pod.getObjectByName('cooling_glow') as THREE.Mesh | undefined;
      if (glow) {
        const mat = (glow.material as THREE.MeshStandardMaterial).clone();
        mat.emissive.setHex(LED_COLORS.teal);
        mat.emissiveIntensity = 1.6;
        mat.toneMapped = false;
        glow.material = mat;
        this.coolingGlow = mat;
      }
    }, [placeholder]);

    // Two racks next to the pod (instanced: they never react).
    modelLoader.loadShared(CL.serverRack).then((rack) => {
      lightUp(rack);
      const s = new THREE.Vector3(RACK_SCALE, RACK_SCALE, RACK_SCALE);
      const q = new THREE.Quaternion();
      const racks = instanceAll(rack, [-3.2, -3.2 + RACK_W, 2.6, 2.6 + RACK_W].map((x) => new THREE.Matrix4().compose(new THREE.Vector3(x, 0, -1.4), q, s)));
      racks.name = 'cl_cooling_racks';
      this.coolIsland.group.add(racks);
    }).catch(() => undefined);
  }

  private buildCore() {
    this.core.name = 'cl_agi_core';
    // Plinth: cream drum with a teal LED ring, so the core sits like an exhibit.
    const plinthMat = createStylizedMaterial({ color: 0xf1e8d8 });
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.9, 0.6, 40), plinthMat);
    plinth.position.y = 0.3;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    plinth.name = 'agi_core_plinth';
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.62, 0.07, 6, 48), new THREE.MeshBasicMaterial({ color: 0x6ff2e0, toneMapped: false }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.52;
    this.core.add(plinth, ring);

    const placeholder = new THREE.Mesh(new THREE.OctahedronGeometry(1.8, 1), createStylizedMaterial({ color: 0x6ff2e0, emissive: 0x6ff2e0, emissiveIntensity: 0.8 }));
    placeholder.position.y = 0.6 + 2.2;
    this.core.add(placeholder);
    this.coreAura.group.position.y = this.coreCenterY;
    this.core.add(this.coreAura.group);
    this.coreIsland.group.add(this.core);

    modelLoader.swapIn(this.core, ASSETS.props.agi_core, (m) => {
      m.scale.setScalar(2.4);
      m.position.y = 0.6;
      const box = boundsOf(m);
      this.coreCenterY = (box.min.y + box.max.y) / 2;
      this.coreAura.group.position.y = this.coreCenterY;
      // Emissive copy of the core material (the import finish removed the emissive map).
      m.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const src = mesh.material as THREE.MeshStandardMaterial;
        if (!src.isMeshStandardMaterial) return;
        const mat = src.clone();
        mat.emissive.setHex(0x5fe8d8);
        if (mat.map) mat.emissiveMap = mat.map;
        mat.emissiveIntensity = 0.7;
        mesh.material = mat;
        this.coreAura.coreMaterial = mat;
      });
    }, [placeholder]);
  }

  /** Distant islands with racks and neon uplink beams (all instanced, never react). */
  private buildFarIslands() {
    let seed = 109;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const spots: { pos: THREE.Vector3; scale: number; yaw: number }[] = [];
    const layout: [number, number, number][] = [
      [-42, 8, -58], [38, 12, -64], [-70, -4, -96], [64, 2, -102], [-18, 16, -118],
      [22, 20, -140], [-96, 10, -150], [96, 14, -160], [-34, -8, -40], [44, -6, -36]
    ];
    for (const [x, y, z] of layout) spots.push({ pos: new THREE.Vector3(x, y, z), scale: 0.8 + rnd() * 0.8, yaw: rnd() * Math.PI * 2 });

    const colors = [0x4fe3d0, 0xff6bb0, 0xffb347, 0x8f8bff];
    spots.forEach((s, i) => {
      if (i % 2) return;
      const cone = makeLightCone(colors[i % colors.length], 90, 1.1 * s.scale, 0.06);
      cone.rotation.x = Math.PI;
      cone.position.copy(s.pos);
      cone.name = `cl_uplink_${i}`;
      this.group.add(cone);
      this.uplinkCones.push(cone);
    });

    modelLoader.loadShared(CL.cloudIsland).then((isl) => {
      lightUp(isl);
      const far = instanceAll(isl, spots.map((s) => new THREE.Matrix4().compose(
        s.pos, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw), new THREE.Vector3(s.scale, s.scale, s.scale))));
      far.name = 'cl_far_islands';
      this.group.add(far);
    }).catch(() => undefined);

    modelLoader.loadShared(CL.serverRack).then((rack) => {
      lightUp(rack);
      const transforms: THREE.Matrix4[] = [];
      for (const s of spots) {
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw);
        const sc = RACK_SCALE * s.scale;
        for (let k = 0; k < 3; k++) {
          const local = new THREE.Vector3((k - 1) * 0.8 * sc, 0, -1.5 * s.scale).applyQuaternion(q);
          transforms.push(new THREE.Matrix4().compose(s.pos.clone().add(local), q, new THREE.Vector3(sc, sc, sc)));
        }
      }
      const racks = instanceAll(rack, transforms);
      racks.name = 'cl_far_racks';
      this.group.add(racks);
    }).catch(() => undefined);
  }

  // ---------------------------------------------------------------------------
  // Reactive targets
  // ---------------------------------------------------------------------------

  private hitRacks(): number {
    if (this.rackTimer > 0) return 0;
    this.rackTimer = 4.0;
    sound.playAppleErrorAlert();
    sound.playImpact(0.5);
    const top = this.rackRow.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 3.4, 0));
    // Sparks from the blades and a puff of hot smoke over the cabinets.
    this.burst.emit(top, { count: 34, color: 0xff6b5e, color2: 0xffd27a, speed: 7, spread: 0.8, gravity: 9, life: 0.9, size: 0.12 });
    this.burst.emit(top, { count: 18, color: 0x4a4466, color2: 0x8a84a8, speed: 2.5, spread: 0.5, gravity: -2, life: 1.6, size: 0.3 });
    return 450;
  }

  private hitCooling(): number {
    if (this.coolTimer > 0) return 0;
    this.coolTimer = 3.2;
    sound.playEspressoHiss();
    sound.playWhoosh(6);
    const top = this.coolPod.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 4.4, 0));
    // Frost blast out of the top fan.
    this.burst.emit(top, { count: 40, color: 0xd8fbff, color2: 0x6fe8ff, speed: 9, spread: 0.45, gravity: 4, life: 1.2, size: 0.16 });
    return 400;
  }

  private hitBot(): number {
    if (this.botTimer > 0) return 0;
    this.botTimer = 2.2;
    sound.playRobotBeep();
    setTimeout(() => sound.playRobotBeep(), 220);
    const pos = this.bot.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.4, 0));
    this.burst.emit(pos, { count: 22, color: 0x4fe3d0, color2: 0xffffff, speed: 5, spread: 1, gravity: 8, life: 0.7, size: 0.1 });
    return 350;
  }

  private hitCore(): number {
    if (this.coreTimer > 0) return 0;
    this.coreTimer = 4.5;
    this.coreAura.overload = 1;
    sound.playHoloGlitch();
    sound.playSatelliteHit();
    const c = this.core.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, this.coreCenterY, 0));
    this.burst.emit(c, { count: 60, color: 0x9ffcf0, color2: 0xff8a7a, speed: 10, spread: 1, gravity: 3, life: 1.3, size: 0.16 });
    return 1200;
  }

  // ---------------------------------------------------------------------------
  // Per frame
  // ---------------------------------------------------------------------------

  /** Overheat state of the rack row (tests, HUD gags). */
  public get racksOverheated(): boolean {
    return this.rackTimer > 0;
  }

  /** Current AGI overload level 0..1 (tests). */
  public get coreOverload(): number {
    return this.coreAura.overload;
  }

  public update(delta: number) {
    this.time += delta;
    this.burst.update(delta);
    this.mistSea.update(delta);
    this.pulses.update(delta);

    for (const isl of this.islands) isl.group.position.y = isl.baseY + Math.sin(this.time * 0.55 + isl.phase) * isl.amp;
    for (const m of this.homeLeds) m.emissiveIntensity = 1.4 + Math.sin(this.time * 1.6) * 0.6;
    this.uplinkCones.forEach((c, i) => { (c.material as THREE.MeshBasicMaterial).opacity = 0.05 + Math.sin(this.time * 0.9 + i) * 0.02; });

    this.updateRacks(delta);
    this.updateBot(delta);
    this.updateCooling(delta);
    this.updateCore(delta);
  }

  private updateRacks(delta: number) {
    const hot = this.rackTimer > 0;
    if (hot) this.rackTimer -= delta;
    const blink = (k: number, speed: number) => (Math.sin(this.time * speed + k) > 0 ? 1 : 0.15);
    const set = (key: LedKey, color: number, intensity: number) => {
      const m = this.rackLeds.get(`rack_leds_${key}`);
      if (!m) return;
      m.emissive.setHex(color);
      m.color.setHex(color);
      m.emissiveIntensity = intensity;
    };
    if (hot) {
      // Every LED goes coral and flashes in sync: alarm.
      const f = blink(0, 18);
      set('teal', LED_COLORS.coral, 3.2 * f);
      set('amber', LED_COLORS.coral, 3.2 * f);
      set('coral', LED_COLORS.coral, 3.2 * f);
      (this.rackAlarm.material as THREE.SpriteMaterial).opacity = f * 0.9;
      this.rackRow.position.x = Math.sin(this.time * 46) * 0.04;
    } else {
      set('teal', LED_COLORS.teal, 2.0 * (0.75 + 0.25 * blink(0, 3)));
      set('amber', LED_COLORS.amber, 2.0 * blink(1, 7));
      set('coral', LED_COLORS.coral, 2.0 * blink(2, 1.3));
      (this.rackAlarm.material as THREE.SpriteMaterial).opacity = 0;
      this.rackRow.position.x = 0;
    }
    // Doors slam shut while overheating, then swing back to their rest pose.
    for (const d of this.rackDoors) {
      const target = hot ? 0 : d.open;
      d.door.rotation.y += (target - d.door.rotation.y) * Math.min(1, delta * (hot ? 14 : 2.5));
    }
  }

  private updateBot(delta: number) {
    const spinning = this.botTimer > 0;
    this.botT += delta * (spinning ? 0.9 : 0.35);
    if (spinning) {
      this.botTimer -= delta;
      this.botSpin += delta * Math.PI * 6;
      if (this.botTimer <= 0) this.botSpin = 0;
    }
    this.placeBot();
    // Little hop while spinning.
    this.bot.position.y = spinning ? Math.abs(Math.sin(this.time * 12)) * 0.35 : 0;
  }

  private updateCooling(delta: number) {
    const turbo = this.coolTimer > 0;
    if (turbo) this.coolTimer -= delta;
    if (this.coolingFan) this.coolingFan.rotation.y += delta * (turbo ? 32 : 3.2);
    if (this.coolingGlow) {
      this.coolingGlow.emissive.setHex(turbo ? 0xc8fbff : LED_COLORS.teal);
      this.coolingGlow.emissiveIntensity = turbo ? 3.4 : 1.4 + Math.sin(this.time * 2) * 0.3;
    }
    this.coolPod.position.y = turbo ? Math.sin(this.time * 38) * 0.05 + 0.05 : 0;
  }

  private updateCore(delta: number) {
    if (this.coreTimer > 0) this.coreTimer -= delta;
    this.coreAura.update(delta);
    const o = this.coreAura.overload;
    this.core.rotation.y += delta * (0.15 + o * 2.5);
    this.core.position.x = o > 0 ? Math.sin(this.time * 52) * 0.06 * o : 0;
  }
}
