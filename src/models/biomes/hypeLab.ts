import * as THREE from 'three';
import { createStylizedMaterial } from '../../materials';
import { sound } from '../../sound';
import { glowTexture } from '../../textures';
import { ASSETS, boundsOf, instanceAll, modelLoader, prepareScreenUv } from '../../assetLoader';
import { buildHorizon } from '../horizon';
import { PropBurst } from './burst';
import { makeGlow } from './props';
import type { Biome, SpecialTarget } from './types';

/**
 * The bpy office shell is a real-size 16 x 11 x 4.2 m room. The diorama blows it up so the
 * folding table, the drones and the swarm fit inside: 40 x 27.5 x 10.5 m, front edge just
 * behind the aim camera (z = 3.8). Furniture gets a slightly smaller "giant office" scale so
 * desks stay a little taller than the folding table instead of towering over it.
 */
const ROOM_SCALE = 2.5;
const PROP_SCALE = 2.0;
/** Room centre along Z (front edge at +7.25, back wall at about -20). */
const ROOM_Z = -6.5;
/** The GLB floor top sits 0.2 m above its pivot. */
const FLOOR_TOP = 0.2 * ROOM_SCALE;
const ROOM_W = 16 * ROOM_SCALE;
const ROOM_D = 11 * ROOM_SCALE;
const ROOM_H = 4.2 * ROOM_SCALE;
const FRONT_Z = ROOM_Z + ROOM_D / 2;
const BACK_Z = ROOM_Z - ROOM_D / 2;

/** Robot vacuum loop on the free floor between the table, kitchen island and foosball table. */
const VACUUM_PATH = { x: -0.5, z: -4.6, rx: 3.6, rz: 2.0, speed: 0.32 };

/** Soft steam puffs: camera-facing sprites that rise, swell and fade (espresso machine). */
class SteamPuffs {
  public readonly group = new THREE.Group();
  private puffs: { sprite: THREE.Sprite; vel: THREE.Vector3; age: number; life: number; size: number }[] = [];
  private next = 0;

  constructor(capacity = 32) {
    this.group.name = 'espresso_steam';
    for (let i = 0; i < capacity; i++) {
      const mat = new THREE.SpriteMaterial({
        map: glowTexture(), color: 0xfff6ec, transparent: true, opacity: 0, depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 3;
      this.group.add(sprite);
      this.puffs.push({ sprite, vel: new THREE.Vector3(), age: 1, life: 0, size: 0 });
    }
  }

  /** Puffs at `at` (group space) blowing roughly along `dir`. */
  public emit(at: THREE.Vector3, count: number, dir: THREE.Vector3, speed: number, size: number) {
    for (let n = 0; n < count; n++) {
      const p = this.puffs[this.next];
      this.next = (this.next + 1) % this.puffs.length;
      p.sprite.position.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 0.15, Math.random() * 0.1, (Math.random() - 0.5) * 0.15));
      p.vel.copy(dir).normalize()
        .add(new THREE.Vector3((Math.random() - 0.5) * 0.7, Math.random() * 0.4, (Math.random() - 0.5) * 0.7))
        .multiplyScalar(speed * (0.6 + Math.random() * 0.8));
      p.age = 0;
      p.life = 1.1 + Math.random() * 0.9;
      p.size = size * (0.7 + Math.random() * 0.6);
      p.sprite.visible = true;
    }
  }

  public get activeCount(): number {
    return this.puffs.filter((p) => p.age < p.life).length;
  }

  public update(delta: number) {
    for (const p of this.puffs) {
      if (p.age >= p.life) continue;
      p.age += delta;
      if (p.age >= p.life) {
        p.sprite.visible = false;
        continue;
      }
      const k = p.age / p.life;
      // Steam slows down and drifts upwards as it cools.
      p.vel.multiplyScalar(1 - Math.min(1, delta * 1.6));
      p.vel.y += 1.4 * delta;
      p.sprite.position.addScaledVector(p.vel, delta);
      p.sprite.scale.setScalar(p.size * (0.35 + k * 1.4));
      (p.sprite.material as THREE.SpriteMaterial).opacity = 0.55 * Math.sin(Math.min(1, k * 1.15) * Math.PI);
    }
  }
}

/**
 * Hype Lab: an open-plan AI start-up office at neon evening, the second new main world
 * (GIMME-104). A closed interior diorama built from the GIMME-97 set pieces (office shell,
 * workstations, whiteboard, hologram projector) and fal.ai props (robot vacuum, espresso
 * machine, foosball table). Courier drones and the swarm fly under the ceiling.
 *
 * Bonus targets: the "AGI" hologram glitches, the espresso machine blows a steam burst, the
 * robot vacuum spins out and the foosball table shoots its ball.
 */
export class HypeLabBiome implements Biome {
  public group = new THREE.Group();
  public specialTargets: SpecialTarget[] = [];

  private time = 0;
  private burst = new PropBurst(120);
  private steam = new SteamPuffs();
  private idleSteam = 0;

  // Hologram over holo_anchor
  private holoBase!: THREE.Group;
  private hologram = new THREE.Group();
  private holoText!: THREE.Mesh;
  private holoCanvas!: HTMLCanvasElement;
  private holoTex!: THREE.CanvasTexture;
  private holoMats: THREE.MeshBasicMaterial[] = [];
  private holoRings: THREE.Mesh[] = [];
  private holoBrain!: THREE.Mesh;
  private holoHitTimer = 0;
  private holoBeam: THREE.Mesh | null = null;

  // Espresso machine on the kitchen island
  private espresso = new THREE.Group();
  private espressoTop = new THREE.Vector3(0, 1.1, 0);
  private espressoWand = new THREE.Vector3(0.4, 0.75, 0.1);
  private espressoHitTimer = 0;

  // Robot vacuum
  private vacuum = new THREE.Group();
  private vacuumBody = new THREE.Group();
  private vacuumLight!: THREE.Sprite;
  private vacuumAngle = 0.4;
  private vacuumHitTimer = 0;
  private vacuumSpin = 0;

  // Foosball table and its escaping ball
  private foosball = new THREE.Group();
  private foosballHitTimer = 0;
  private ball!: THREE.Mesh;
  private ballVel = new THREE.Vector3();
  private ballHome = new THREE.Vector3(0, 1.35, 0);
  private ballFlying = false;

  // Shell details
  private ceilingLights: THREE.MeshStandardMaterial | null = null;
  private ceilingBase = 1.4;
  private glassDoor: THREE.Object3D | null = null;
  private neonMats: THREE.MeshBasicMaterial[] = [];
  private screenCanvas!: HTMLCanvasElement;
  private screenTex!: THREE.CanvasTexture;

  constructor() {
    this.group.name = 'biome_hype_lab';
    this.group.add(this.burst.mesh, this.steam.group);
    this.buildOutside();
    this.buildShell();
    this.buildNeon();
    this.buildWorkstations();
    this.buildWhiteboard();
    this.buildKitchen();
    this.buildHoloProjector();
    this.buildVacuum();
    this.buildFoosball();

    // Order matters: the intro flyover visits the first four.
    this.specialTargets = [
      {
        id: 'special-agi-hologram', kind: 'hologram', name: '🧠 "AGI" Hologram', radius: 1.9,
        getPosition: () => this.hologram.getWorldPosition(new THREE.Vector3()),
        hit: () => {
          if (this.holoHitTimer > 0) return 0;
          this.holoHitTimer = 1.9;
          this.drawHoloText('404');
          sound.playHoloGlitch();
          this.burst.emit(this.hologram.position.clone(), {
            count: 26, color: 0x7fe6d6, color2: 0xff7a9a, speed: 5, spread: 1, gravity: 2, life: 0.9, size: 0.16
          });
          return 500;
        },
        bonusSheet: true,
        banner: { title: '🧠 AGI DELAYED!', sub: 'New ETA: two more weeks. Trust the roadmap.' }
      },
      {
        id: 'special-espresso', kind: 'espresso', name: '☕ Espresso Machine', radius: 1.4,
        getPosition: () => this.espresso.localToWorld(this.espressoTop.clone().multiplyScalar(0.6)),
        hit: () => {
          if (this.espressoHitTimer > 0) return 0;
          this.espressoHitTimer = 1.6;
          const wand = this.espresso.localToWorld(this.espressoWand.clone());
          const top = this.espresso.localToWorld(this.espressoTop.clone());
          this.steam.emit(wand, 14, new THREE.Vector3(0.8, 0.9, 0.5), 3.2, 1.3);
          this.steam.emit(top, 10, new THREE.Vector3(0, 1, 0.2), 2.6, 1.1);
          this.burst.emit(top, { count: 14, color: 0x5a3a24, color2: 0x8a5a36, speed: 4.5, spread: 0.8, gravity: 9.8, life: 1.1, size: 0.09 });
          sound.playEspressoHiss();
          return 350;
        },
        bonusSheet: true,
        banner: { title: '☕ ESPRESSO SHOT!', sub: '15 bar of pressure. The valuation is also inflated.' }
      },
      {
        id: 'special-robot-vacuum', kind: 'vacuum', name: '🤖 Robot Vacuum', radius: 1.3,
        getPosition: () => this.vacuum.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.3, 0)),
        hit: () => {
          if (this.vacuumHitTimer > 0) return 0;
          this.vacuumHitTimer = 2.4;
          this.vacuumSpin = 26;
          sound.playRobotBeep();
          this.burst.emit(this.vacuum.position.clone().add(new THREE.Vector3(0, 0.4, 0)), {
            count: 16, color: 0xd8cbb8, color2: 0xa89a88, speed: 3.5, spread: 1, gravity: 7, life: 0.8, size: 0.08
          });
          return 300;
        },
        bonusSheet: true,
        banner: { title: '🤖 ROOMBA RAGE!', sub: 'The autonomous cleaning agent went fully autonomous.' }
      },
      {
        id: 'special-foosball', kind: 'foosball', name: '⚽ Foosball Table', radius: 1.8,
        getPosition: () => this.foosball.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.0, 0)),
        hit: () => {
          if (this.foosballHitTimer > 0) return 0;
          this.foosballHitTimer = 1.4;
          this.ball.position.copy(this.ballHome);
          this.ballVel.set((Math.random() - 0.5) * 3, 7.5, 3.2);
          this.ballFlying = true;
          sound.playFoosballGoal();
          return 250;
        },
        bonusSheet: true,
        banner: { title: '⚽ GOAAAL!', sub: 'Team offsite: mandatory fun achieved.' }
      }
    ];
  }

  // ---------------------------------------------------------------------------
  // Build
  // ---------------------------------------------------------------------------

  /** Evening street and a city silhouette, only seen in the intro flyover over the roof. */
  private buildOutside() {
    const street = new THREE.Mesh(new THREE.CircleGeometry(220, 48), createStylizedMaterial({ color: 0x2a2236 }));
    street.rotation.x = -Math.PI / 2;
    street.position.y = -0.6;
    street.receiveShadow = false;
    this.group.add(street);
    this.group.add(buildHorizon({
      center: new THREE.Vector3(0, 0, ROOM_Z),
      style: 'city',
      mistColor: 0x3a2a52,
      mistHeight: 14,
      layers: [
        { radius: 90, height: 26, color: 0x3a2f5a, seed: 41 },
        { radius: 130, height: 40, color: 0x4a3566, seed: 53 }
      ]
    }));
  }

  private buildShell() {
    const root = new THREE.Group();
    root.name = 'hype_lab_shell';
    root.position.set(0, -FLOOR_TOP, ROOM_Z);
    this.group.add(root);

    // Procedural fallback floor, so the room never floats in the void while the GLB loads.
    const floor = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W, 0.2, ROOM_D), createStylizedMaterial({ color: 0xc89a6a }));
    floor.position.set(0, -0.1, ROOM_Z);
    floor.receiveShadow = true;
    this.group.add(floor);

    modelLoader.swapIn(root, ASSETS.worlds.hypeLab.officeShell, (shell) => {
      shell.scale.setScalar(ROOM_SCALE);
      shell.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        // A closed room under a front/top key light: ceiling and glass must not black out the floor.
        if (/ceiling|glass|door_leaf/.test(mesh.name)) mesh.castShadow = false;
        if (mesh.name === 'office_ceiling_lights') {
          // The middle strip runs right over the aim camera: at the authored 1.4 it bloomed
          // into a white pillar down the middle of the aim view.
          const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
          mat.emissiveIntensity = 0.45;
          this.ceilingBase = mat.emissiveIntensity;
          mesh.material = mat;
          this.ceilingLights = mat;
        }
        if (mesh.name === 'office_windows') {
          // Night outside: a soft violet glow instead of flat slate panes.
          const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
          mat.color.setHex(0x3a3f6a);
          mat.emissive.setHex(0x2c2f66);
          mat.emissiveIntensity = 0.7;
          mesh.material = mat;
        }
      });
      this.glassDoor = shell.getObjectByName('office_glass_door') ?? null;
      if (this.glassDoor) this.glassDoor.rotation.y = -0.55;
    }, [floor]);

    // The shell is a doll's house: open front, no right outer wall, ceiling beams only. Close it
    // with plaster planes that face inwards, so the intro flyover can still look in from outside.
    const plaster = createStylizedMaterial({ color: 0xf1e2cf, emissive: 0x3a2c3a, emissiveIntensity: 0.35 });
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_D), plaster);
    ceiling.rotation.x = Math.PI / 2; // faces down
    ceiling.position.set(0, ROOM_H, ROOM_Z);
    ceiling.name = 'hype_lab_ceiling';
    ceiling.receiveShadow = true;
    this.group.add(ceiling);

    const wallMat = createStylizedMaterial({ color: 0xe9c9bb });
    const right = new THREE.Mesh(new THREE.BoxGeometry(0.75, ROOM_H, ROOM_D), wallMat);
    right.position.set(ROOM_W / 2 - 0.375, ROOM_H / 2, ROOM_Z);
    right.receiveShadow = true;
    right.name = 'hype_lab_wall_right';
    this.group.add(right);

    const front = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_H), wallMat);
    front.rotation.y = Math.PI; // faces into the room
    front.position.set(0, ROOM_H / 2, FRONT_Z);
    front.name = 'hype_lab_wall_front';
    this.group.add(front);
  }

  /** Neon sign above the back windows and coral/teal tubes under the ceiling. */
  private buildNeon() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 1024, 256);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 150px "Avenir Next", Inter, Helvetica, Arial, sans-serif';
    ctx.shadowColor = '#ff7a9a';
    ctx.shadowBlur = 28;
    ctx.fillStyle = '#ffd6de';
    ctx.fillText('HYPE LAB', 512, 112);
    ctx.font = '600 44px "Avenir Next", Inter, Helvetica, Arial, sans-serif';
    ctx.shadowColor = '#7fe6d6';
    ctx.fillStyle = '#d9fff8';
    ctx.fillText('powered by vibes & venture capital', 512, 214);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const signMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthWrite: false });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.5), signMat);
    sign.position.set(0, 8.75, BACK_Z + 0.85);
    sign.name = 'hype_lab_neon_sign';
    this.group.add(sign);
    this.neonMats.push(signMat);

    const tube = (color: number, length: number, pos: THREE.Vector3, rotY = 0) => {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, toneMapped: false });
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, length, 8), mat);
      mesh.rotation.set(0, rotY, Math.PI / 2);
      mesh.position.copy(pos);
      this.group.add(mesh);
      this.neonMats.push(mat);
    };
    tube(0xff7a9a, ROOM_W - 2, new THREE.Vector3(0, ROOM_H - 1.25, BACK_Z + 0.9));
    tube(0x7fe6d6, ROOM_W - 2, new THREE.Vector3(0, ROOM_H - 1.5, BACK_Z + 0.9));
    tube(0x7fe6d6, ROOM_D - 4, new THREE.Vector3(-ROOM_W / 2 + 0.9, ROOM_H - 1.25, ROOM_Z), Math.PI / 2);
  }

  /** Shared monitor canvas: a loss curve on the left screen, the AGI countdown on the right. */
  private drawScreens() {
    const ctx = this.screenCanvas.getContext('2d')!;
    const w = this.screenCanvas.width;
    const h = this.screenCanvas.height;
    const half = w / 2;
    ctx.fillStyle = '#20304a';
    ctx.fillRect(0, 0, w, h);
    // Left: training loss going down (and the hype going up).
    ctx.strokeStyle = '#7fe6d6';
    ctx.lineWidth = 8;
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const x = 30 + (i / 40) * (half - 60);
      const y = 50 + (h - 110) * (1 - Math.exp(-i / 9)) + Math.sin(i * 1.7) * 6;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.fillStyle = '#ffd6de';
    ctx.font = 'bold 34px Inter, Helvetica, Arial, sans-serif';
    ctx.fillText('loss ↓  hype ↑', 34, h - 24);
    // Right: the countdown that never ends.
    ctx.fillStyle = '#2b2044';
    ctx.fillRect(half, 0, half, h);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff9aae';
    ctx.font = 'bold 40px Inter, Helvetica, Arial, sans-serif';
    ctx.fillText('AGI ETA', half + half / 2, h * 0.34);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 64px Inter, Helvetica, Arial, sans-serif';
    ctx.fillText('2 WEEKS', half + half / 2, h * 0.68);
    ctx.textAlign = 'left';
    this.screenTex.needsUpdate = true;
  }

  private buildWorkstations() {
    this.screenCanvas = document.createElement('canvas');
    this.screenCanvas.width = 1024;
    this.screenCanvas.height = 320;
    this.screenTex = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    this.drawScreens();
    const screenMat = new THREE.MeshBasicMaterial({ map: this.screenTex, color: 0xd8d8d8, toneMapped: false });

    // Two rows on the left, a back row right of the hologram and two hot desks in the meeting room.
    const spots: [number, number, number][] = [
      [-15.6, -7.6, 0.08], [-11.9, -7.6, 0], [-8.2, -7.6, -0.08],
      [-15.6, -12.8, 0.06], [-11.9, -12.8, 0], [-8.2, -12.8, -0.06],
      [3.9, -15.2, -0.05], [7.5, -15.2, -0.1],
      [13.6, -10.5, -0.2], [17.1, -10.5, -0.25]
    ];
    const transforms = spots.map(([x, z, ry]) => new THREE.Matrix4().compose(
      new THREE.Vector3(x, 0, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry),
      new THREE.Vector3().setScalar(PROP_SCALE)
    ));
    modelLoader.load(ASSETS.worlds.hypeLab.deskKit).then((kit) => {
      const station = kit.getObjectByName('workstation') ?? kit;
      for (const name of ['monitor_screen_0', 'monitor_screen_1']) {
        const screen = kit.getObjectByName(name) as THREE.Mesh | undefined;
        if (!screen?.isMesh) continue;
        prepareScreenUv(screen, name.endsWith('0') ? 0 : 0.5, name.endsWith('0') ? 0.5 : 1);
        screen.material = screenMat;
      }
      const desks = instanceAll(station, transforms);
      desks.name = 'hype_lab_workstations';
      this.group.add(desks);
    }).catch(() => undefined);
  }

  private buildWhiteboard() {
    const g = new THREE.Group();
    g.position.set(-3.6, 0, BACK_Z + 3.2);
    g.rotation.y = 0.12;
    g.name = 'hype_lab_whiteboard';
    this.group.add(g);

    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 600;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fbf8f1';
    ctx.fillRect(0, 0, 1024, 600);
    ctx.strokeStyle = '#3b5c74';
    ctx.fillStyle = '#3b5c74';
    ctx.lineWidth = 6;
    ctx.font = 'bold 56px "Marker Felt", "Comic Sans MS", cursive, sans-serif';
    ctx.fillText('ROADMAP', 60, 300);
    const steps = ['Q1  fold paper', 'Q2  ???', 'Q3  AGI', 'Q4  IPO 🚀'];
    ctx.font = '44px "Marker Felt", "Comic Sans MS", cursive, sans-serif';
    steps.forEach((s, i) => ctx.fillText(s, 90, 380 + i * 56));
    ctx.strokeStyle = '#e8735d';
    ctx.beginPath();
    ctx.moveTo(560, 560);
    ctx.bezierCurveTo(700, 540, 760, 420, 960, 300);
    ctx.stroke();
    ctx.fillStyle = '#e8735d';
    ctx.fillText('hype', 800, 560);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;

    modelLoader.swapIn(g, ASSETS.worlds.hypeLab.whiteboard, (board) => {
      board.scale.setScalar(PROP_SCALE);
      const surface = board.getObjectByName('whiteboard_surface') as THREE.Mesh | undefined;
      if (surface?.isMesh) {
        prepareScreenUv(surface);
        surface.material = createStylizedMaterial({ color: 0xffffff, map: tex, roughness: 0.6 });
      }
    });
  }

  /** Kitchen island with the espresso machine (steam burst gag) and a few mugs. */
  private buildKitchen() {
    const island = new THREE.Group();
    island.position.set(-7.2, 0, -3.4);
    island.rotation.y = 0.18;
    island.name = 'hype_lab_kitchen';
    const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.7, 1.7), createStylizedMaterial({ color: 0x5f8f8a }));
    body.position.y = 0.85;
    body.castShadow = true;
    body.receiveShadow = true;
    const top = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.12, 1.95), createStylizedMaterial({ color: 0xf3e9d8, roughness: 0.55 }));
    top.position.y = 1.76;
    top.castShadow = true;
    top.receiveShadow = true;
    island.add(body, top);
    const mugColors = [0xe8735d, 0xf5b73b, 0xfff1d6];
    mugColors.forEach((c, i) => {
      const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.26, 12), createStylizedMaterial({ color: c }));
      mug.position.set(-1.6 + i * 0.42, 1.95, 0.35 - (i % 2) * 0.3);
      mug.castShadow = true;
      island.add(mug);
    });
    this.group.add(island);

    this.espresso.position.set(0.9, 1.82, 0);
    this.espresso.rotation.y = -0.35;
    this.espresso.name = 'hype_lab_espresso';
    island.add(this.espresso);
    const placeholder = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.0, 0.9), createStylizedMaterial({ color: 0xe8735d }));
    placeholder.position.y = 0.5;
    this.espresso.add(placeholder);
    modelLoader.swapIn(this.espresso, ASSETS.props.espresso_machine, (m) => {
      m.scale.setScalar(2.6);
      const box = boundsOf(m);
      // Steam leaves the wand on the machine's side and the cup tray on top.
      this.espressoTop.set(0, box.max.y, 0);
      this.espressoWand.set(box.max.x * 0.9, box.max.y * 0.55, box.max.z * 0.4);
    }, [placeholder]);
  }

  private buildHoloProjector() {
    const base = new THREE.Group();
    base.position.set(0, 0, -11);
    base.name = 'hype_lab_holo';
    this.holoBase = base;
    this.group.add(base);

    // Hologram content: "AGI" letters, a wireframe brain and two scan rings, all additive.
    this.holoCanvas = document.createElement('canvas');
    this.holoCanvas.width = 512;
    this.holoCanvas.height = 256;
    this.holoTex = new THREE.CanvasTexture(this.holoCanvas);
    this.holoTex.colorSpace = THREE.SRGBColorSpace;
    this.drawHoloText('AGI');
    const additive = (color: number, opacity: number, map?: THREE.Texture) => {
      const mat = new THREE.MeshBasicMaterial({
        color, map: map ?? null, transparent: true, opacity, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide, toneMapped: false
      });
      this.holoMats.push(mat);
      return mat;
    };
    this.holoText = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.3), additive(0xd8fff8, 0.9, this.holoTex));
    this.holoText.position.y = 1.35;
    this.holoBrain = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 1), additive(0x7fe6d6, 0.55));
    (this.holoBrain.material as THREE.MeshBasicMaterial).wireframe = true;
    for (const [r, tilt] of [[1.05, 0.35], [1.3, -0.5]] as const) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.025, 6, 48), additive(0xff9aae, 0.6));
      ring.rotation.x = Math.PI / 2 + tilt;
      this.holoRings.push(ring);
      this.hologram.add(ring);
    }
    const halo = makeGlow(0x7fe6d6, 2.6, 0.16);
    this.hologram.add(this.holoText, this.holoBrain, halo);
    this.hologram.name = 'agi_hologram';
    // Default anchor: 1.9 m on the projector, before the GLB tells us exactly.
    this.hologram.position.set(0, 1.9 * PROP_SCALE + 0.9, -11);
    this.group.add(this.hologram);

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.4, 1.36, 24), createStylizedMaterial({ color: 0xf1e6d6 }));
    plinth.position.y = 0.68;
    base.add(plinth);
    modelLoader.swapIn(base, ASSETS.worlds.hypeLab.holoProjector, (proj) => {
      proj.scale.setScalar(PROP_SCALE);
      proj.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && o.name.includes('beam')) {
          o.castShadow = false;
          this.holoBeam = o as THREE.Mesh;
          // Authored at emissive 1.6 for a lone preview; under the office bloom it washed the
          // "AGI" letters out, so the cone stays a faint glow here.
          const mat = ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).clone();
          mat.emissiveIntensity = 0.35;
          mat.depthWrite = false;
          (o as THREE.Mesh).material = mat;
        }
      });
      const anchor = proj.getObjectByName('holo_anchor');
      if (anchor) {
        const at = anchor.getWorldPosition(new THREE.Vector3());
        // proj is not in the scene yet: its world position is in base space.
        this.hologram.position.set(base.position.x + at.x, at.y + 0.9, base.position.z + at.z);
      }
    }, [plinth]);
  }

  private drawHoloText(text: string) {
    const ctx = this.holoCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, 512, 256);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 170px "Avenir Next", Inter, Helvetica, Arial, sans-serif';
    ctx.shadowColor = text === 'AGI' ? '#7fe6d6' : '#ff5c7a';
    ctx.shadowBlur = 24;
    ctx.fillStyle = text === 'AGI' ? '#c9fff6' : '#ffc2cc';
    ctx.fillText(text, 256, 130);
    // Scanlines sell the projection.
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let y = 0; y < 256; y += 6) ctx.fillRect(0, y, 512, 2);
    ctx.globalCompositeOperation = 'source-over';
    this.holoTex.needsUpdate = true;
  }

  private buildVacuum() {
    this.vacuum.name = 'hype_lab_robot_vacuum';
    this.vacuum.add(this.vacuumBody);
    const placeholder = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.36, 24), createStylizedMaterial({ color: 0xfff1d6 }));
    placeholder.position.y = 0.18;
    this.vacuumBody.add(placeholder);
    this.vacuumLight = makeGlow(0x7fe6d6, 0.5, 0.9);
    this.vacuumLight.position.set(0, 0.48, 0.18);
    this.vacuumBody.add(this.vacuumLight);
    modelLoader.swapIn(this.vacuumBody, ASSETS.props.robot_vacuum, (m) => {
      m.scale.setScalar(3.0);
      this.vacuumLight.position.y = boundsOf(m).max.y + 0.06;
    }, [placeholder]);
    this.placeVacuum();
    this.group.add(this.vacuum);
  }

  private placeVacuum() {
    const p = VACUUM_PATH;
    const a = this.vacuumAngle;
    this.vacuum.position.set(p.x + Math.cos(a) * p.rx, 0, p.z + Math.sin(a) * p.rz);
    // Heading = tangent of the ellipse (model front faces +Z).
    const tx = -Math.sin(a) * p.rx;
    const tz = Math.cos(a) * p.rz;
    this.vacuum.rotation.y = Math.atan2(tx, tz);
  }

  private buildFoosball() {
    this.foosball.position.set(5.6, 0, -5.4);
    this.foosball.rotation.y = -0.2;
    this.foosball.name = 'hype_lab_foosball';
    const placeholder = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.3, 1.6), createStylizedMaterial({ color: 0xf1e2cf }));
    placeholder.position.y = 0.65;
    this.foosball.add(placeholder);
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), createStylizedMaterial({ color: 0xfff8e8, roughness: 0.5 }));
    this.ball.position.copy(this.ballHome);
    this.ball.visible = false;
    this.ball.castShadow = true;
    this.foosball.add(this.ball);
    modelLoader.swapIn(this.foosball, ASSETS.props.foosball_table, (m) => {
      m.scale.setScalar(PROP_SCALE);
      this.ballHome.set(0, boundsOf(m).max.y * 0.85, 0);
    }, [placeholder]);
    this.group.add(this.foosball);
  }

  // ---------------------------------------------------------------------------
  // Update
  // ---------------------------------------------------------------------------

  public update(delta: number) {
    this.time += delta;
    this.burst.update(delta);
    this.steam.update(delta);
    this.updateHologram(delta);
    this.updateEspresso(delta);
    this.updateVacuum(delta);
    this.updateFoosball(delta);

    // Neon hum: a slow breathing glow with the odd flicker.
    const flick = Math.sin(this.time * 31) > 0.985 ? 0.55 : 1;
    const breathe = 0.9 + Math.sin(this.time * 1.3) * 0.1;
    for (const m of this.neonMats) m.opacity = flick * breathe;
    if (this.ceilingLights) {
      const glitch = this.holoHitTimer > 0 && Math.random() > 0.6 ? 0.25 : 1;
      this.ceilingLights.emissiveIntensity = this.ceilingBase * glitch;
    }
  }

  private updateHologram(delta: number) {
    const h = this.hologram;
    this.holoBrain.rotation.y += delta * 0.6;
    this.holoBrain.rotation.x += delta * 0.25;
    this.holoRings[0].rotation.z += delta * 0.9;
    this.holoRings[1].rotation.z -= delta * 0.6;
    // Letters turn slowly but always mostly face the table.
    this.holoText.rotation.y = Math.sin(this.time * 0.5) * 0.35;
    const baseY = h.userData.baseY ?? (h.userData.baseY = h.position.y);
    if (this.holoHitTimer > 0) {
      this.holoHitTimer -= delta;
      // Glitch: jitter, stretch and a magenta/cyan colour split.
      const on = Math.random() > 0.35;
      h.position.x = this.holoBase.position.x + (Math.random() - 0.5) * 0.35;
      h.scale.set(1 + (Math.random() - 0.5) * 0.5, 1 + (Math.random() - 0.5) * 0.3, 1);
      for (const m of this.holoMats) {
        m.opacity = on ? 0.9 : 0.15;
        m.color.setHex(Math.random() > 0.5 ? 0xff5c7a : 0x7fe6d6);
      }
      if (this.holoHitTimer <= 0) {
        h.position.x = this.holoBase.position.x;
        h.scale.set(1, 1, 1);
        this.holoMats.forEach((m, i) => {
          m.color.setHex(i === 0 ? 0xd8fff8 : i === 1 ? 0x7fe6d6 : 0xff9aae);
          m.opacity = i === 0 ? 0.95 : i === 1 ? 0.55 : 0.6;
        });
        this.drawHoloText('AGI');
      }
    } else {
      // Idle shimmer.
      const shimmer = 0.85 + Math.sin(this.time * 9) * 0.06 + (Math.random() > 0.99 ? -0.4 : 0);
      this.holoMats[0].opacity = 0.9 * shimmer;
    }
    h.position.y = baseY + Math.sin(this.time * 1.4) * 0.08;
    if (this.holoBeam) {
      const m = this.holoBeam.material as THREE.MeshStandardMaterial;
      m.opacity = this.holoHitTimer > 0 ? Math.random() * 0.4 : 0.2;
    }
  }

  private updateEspresso(delta: number) {
    // A lazy wisp now and then, so the machine reads as "on".
    this.idleSteam -= delta;
    if (this.idleSteam <= 0) {
      this.idleSteam = 0.7 + Math.random() * 0.6;
      this.steam.emit(this.espresso.localToWorld(this.espressoTop.clone()), 1, new THREE.Vector3(0, 1, 0), 0.5, 0.45);
    }
    if (this.espressoHitTimer > 0) {
      this.espressoHitTimer -= delta;
      const k = Math.max(0, this.espressoHitTimer) / 1.6;
      this.espresso.rotation.z = Math.sin(this.time * 48) * 0.06 * k;
      this.espresso.position.y = 1.82 + Math.abs(Math.sin(this.time * 36)) * 0.08 * k;
      // Keep hissing for the first half of the shake.
      if (k > 0.5) this.steam.emit(this.espresso.localToWorld(this.espressoWand.clone()), 1, new THREE.Vector3(0.8, 0.9, 0.5), 2.4, 1.0);
      if (this.espressoHitTimer <= 0) {
        this.espresso.rotation.z = 0;
        this.espresso.position.y = 1.82;
      }
    }
  }

  private updateVacuum(delta: number) {
    const light = this.vacuumLight.material as THREE.SpriteMaterial;
    if (this.vacuumHitTimer > 0) {
      this.vacuumHitTimer -= delta;
      // Spins out on the spot, beeping red, then finds its route again.
      this.vacuumSpin *= 1 - Math.min(1, delta * 1.1);
      this.vacuumBody.rotation.y += this.vacuumSpin * delta;
      this.vacuumBody.position.y = Math.abs(Math.sin(this.time * 22)) * 0.06 * Math.min(1, this.vacuumHitTimer);
      light.color.setHex(Math.sin(this.time * 24) > 0 ? 0xff4d6d : 0x401018);
      if (this.vacuumHitTimer <= 0) {
        this.vacuumBody.rotation.y = 0;
        this.vacuumBody.position.y = 0;
        light.color.setHex(0x7fe6d6);
      }
      return;
    }
    this.vacuumAngle += VACUUM_PATH.speed * delta;
    this.placeVacuum();
    light.opacity = 0.65 + Math.sin(this.time * 3) * 0.3;
  }

  private updateFoosball(delta: number) {
    if (this.foosballHitTimer > 0) {
      this.foosballHitTimer -= delta;
      const k = Math.max(0, this.foosballHitTimer) / 1.4;
      this.foosball.position.y = Math.abs(Math.sin(this.time * 26)) * 0.12 * k;
      this.foosball.rotation.z = Math.sin(this.time * 34) * 0.03 * k;
      if (this.foosballHitTimer <= 0) {
        this.foosball.position.y = 0;
        this.foosball.rotation.z = 0;
      }
    }
    if (!this.ballFlying) return;
    // The ball escapes the table, bounces on the oak floor and rolls out.
    this.ball.visible = true;
    this.ballVel.y -= 9.8 * delta;
    this.ball.position.addScaledVector(this.ballVel, delta);
    if (this.ball.position.y < 0.13) {
      this.ball.position.y = 0.13;
      this.ballVel.y = Math.abs(this.ballVel.y) * 0.45;
      this.ballVel.x *= 0.7;
      this.ballVel.z *= 0.7;
      if (this.ballVel.lengthSq() < 0.3) {
        this.ballFlying = false;
        this.ball.visible = false;
        this.ball.position.copy(this.ballHome);
      }
    }
  }
}
