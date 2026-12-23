import * as THREE from 'three';
import { createStylizedMaterial } from '../../materials';
import { sound } from '../../sound';
import { billboardTexture, facadeTexture, glowTexture } from '../../textures';
import { ASSETS, instanceAll, modelLoader, prepareScreenUv } from '../../assetLoader';
import { buildHorizon } from '../horizon';
import { PropBurst } from './burst';
import { makeGlow } from './props';
import type { Biome, SpecialTarget } from './types';

const T1 = ASSETS.worlds.terminal1;
/** Apron (tarmac) height below the observation deck the table stands on. */
const APRON_Y = -2;
/** Front edge of the observation deck (railing line). Close to the table so the aim view sees the apron. */
const DECK_EDGE_Z = -5;
/** Railing height scale: low enough that the apron vehicles stay visible over it. */
const RAIL_SCALE = 0.75;
/** Runway centre line (along X) and half width. */
const RUNWAY_Z = -112;
const RUNWAY_HALF = 17;

/** Closed loop on the apron (ellipse in XZ) that vehicles follow. */
interface Lane {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
}

function lanePoint(l: Lane, t: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(l.cx + Math.cos(t) * l.rx, APRON_Y, l.cz + Math.sin(t) * l.rz);
}

/** Yaw for a vehicle (front = +Z) driving along `l` in direction `dir` (+1 / -1). */
function laneYaw(l: Lane, t: number, dir: number): number {
  const dx = -Math.sin(t) * l.rx * dir;
  const dz = Math.cos(t) * l.rz * dir;
  return Math.atan2(dx, dz);
}

/** Clone a kit module by node name with its kit offset removed (kits lie side by side along X). */
function kitModule(kit: THREE.Object3D, name: string): THREE.Object3D {
  const m = kit.getObjectByName(name)!.clone();
  m.position.set(0, 0, 0);
  return m;
}

/** Make the lamp/glass materials of a cached GLB glow for the blue hour (shared by all its clones). */
function lightUp(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const m = mat as THREE.MeshStandardMaterial;
      if (!m.isMeshStandardMaterial || m.userData.t1Lit) continue;
      m.userData.t1Lit = true;
      if (m.name.startsWith('ft_light_')) {
        m.emissive.copy(m.color);
        m.emissiveIntensity = 2.2;
      } else if (m.name === 'ft_glass_terminal') {
        m.emissive.setHex(0xffc27a);
        m.emissiveIntensity = 0.55;
      }
    }
  });
}

/** A suitcase riding on a baggage cart that can be knocked off and flies on its own. */
interface Suitcase {
  obj: THREE.Object3D;
  cart: THREE.Object3D;
  dock: THREE.Vector3;
  dockYaw: number;
  flying: boolean;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  landed: boolean;
}

/**
 * Terminal 1 — the folding table stands on the airport observation deck at blue hour. Below
 * the railing the apron is busy: a baggage train with loose suitcases, a Follow-Me car that
 * panics when hit, a catering truck and a pushback tug. Gate, control tower (spinning radar)
 * and the runway lights frame the scene; FL-404 and the Foldtality blimp patrol the sky.
 */
export class Terminal1Biome implements Biome {
  public group = new THREE.Group();
  public specialTargets: SpecialTarget[] = [];

  private time = 0;
  private burst = new PropBurst();

  // Baggage train (tug + 2 carts with suitcase_0..3)
  private readonly baggageLane: Lane = { cx: 0, cz: -21, rx: 16, rz: 3.5 };
  private baggageT = Math.PI * 0.5;
  private baggageCars: THREE.Group[] = [];
  private suitcases: Suitcase[] = [];
  private baggageTimer = 0;

  // Follow-Me car
  private readonly followLane: Lane = { cx: 2, cz: -30, rx: 21, rz: 3.2 };
  private followT = Math.PI * 1.2;
  private followMe!: THREE.Group;
  private followLights: THREE.Sprite[] = [];
  private followTimer = 0;

  // Catering truck
  private catering!: THREE.Group;
  private cateringTimer = 0;

  // Pushback tug
  private pushback!: THREE.Group;
  private pushbackSpin = 0;
  private pushbackTimer = 0;
  private pushbackWheels: THREE.Object3D[] = [];
  private pushbackBeacon: THREE.MeshStandardMaterial | null = null;

  // Blimp
  private blimp!: THREE.Group;
  private blimpDir = 1;
  private blimpTimer = 0;

  // Set pieces
  private radar: THREE.Object3D | null = null;
  private towerBeacon: THREE.MeshStandardMaterial | null = null;
  private jetBridge: THREE.Object3D | null = null;
  private deckViewerHead: THREE.Object3D | null = null;
  private beacons: THREE.Sprite[] = [];
  private runwayGlow: THREE.Points | null = null;

  constructor() {
    this.group.name = 'terminal1_biome';
    this.group.add(this.burst.mesh);
    this.buildDeck();
    this.buildApron();
    this.buildRunway();
    this.buildGate();
    this.buildTower();
    this.buildBaggageTrain();
    this.buildFollowMe();
    this.buildCatering();
    this.buildPushback();
    this.buildBlimp();

    // Order matters: the intro flyover visits the first four (ground gags first, blimp last).
    this.specialTargets = [
      {
        id: 'special-baggage-train', kind: 'baggage_train', name: '🧳 Baggage Train', radius: 2.6,
        getPosition: () => this.baggageCars[1].getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.6, 0)),
        hit: () => this.hitBaggage(),
        bonusSheet: true,
        banner: { title: '🧳 BAGGAGE CLAIM!', sub: 'Your suitcase is now on a different flight.' }
      },
      {
        id: 'special-follow-me', kind: 'follow_me', name: '🚨 Follow-Me Car', radius: 2.4,
        getPosition: () => this.followMe.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.3, 0)),
        hit: () => this.hitFollowMe(),
        bonusSheet: true,
        banner: { title: '🚨 FOLLOW ME… WHERE?', sub: 'The Follow-Me car is now following you.' }
      },
      {
        id: 'special-catering', kind: 'catering_truck', name: '🥐 Catering Truck', radius: 3.4,
        getPosition: () => this.catering.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 2.4, 0)),
        hit: () => this.hitCatering(),
        bonusSheet: true,
        banner: { title: '🥐 CROISSANT DELIVERY!', sub: 'Chicken or pasta? Neither. Croissants. Everywhere.' }
      },
      {
        id: 'special-pushback', kind: 'pushback_tug', name: '🚜 Pushback Tug', radius: 2.6,
        getPosition: () => this.pushback.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.1, 0)),
        hit: () => this.hitPushback(),
        bonusSheet: true,
        banner: { title: '🚜 PUSHBACK APPROVED!', sub: 'Tower, we have a 360° pushback. Again.' }
      },
      {
        id: 'special-t1-blimp', kind: 'blimp', name: '🎈 Foldtality Air Blimp', radius: 7.5,
        getPosition: () => this.blimp.position.clone(),
        hit: () => {
          if (this.blimpTimer > 0) return 0;
          this.blimpTimer = 3.0;
          sound.playPlaneCrash();
          return 800;
        },
        bonusSheet: true,
        banner: { title: '🎈 BLIMP POPPED!', sub: 'Airspace violation. Tower is not amused.' }
      }
    ];
  }

  // ---------------------------------------------------------------------------
  // Set pieces
  // ---------------------------------------------------------------------------

  /** Observation deck on the terminal roof: slab, railing kit, coin binoculars, floodlit edge. */
  private buildDeck() {
    const deckMat = createStylizedMaterial({ color: 0xcdbfae });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(34, 0.3, 15), deckMat);
    deck.position.set(0, -0.15, DECK_EDGE_Z + 7.5);
    deck.receiveShadow = true;
    deck.name = 't1_deck_floor';
    this.group.add(deck);

    // Terminal building under the deck: lit window band facing the apron.
    const facade = facadeTexture(11, 0.6).clone();
    facade.repeat.set(14, 1);
    facade.wrapS = THREE.RepeatWrapping;
    facade.needsUpdate = true;
    const termMat = createStylizedMaterial({ color: 0xffffff, map: facade, emissive: 0xffffff, emissiveMap: facade, emissiveIntensity: 0.6 });
    const roofMat = createStylizedMaterial({ color: 0x8c90a8 });
    const terminal = new THREE.Mesh(new THREE.BoxGeometry(90, -APRON_Y, 19), [termMat, termMat, roofMat, roofMat, termMat, termMat]);
    terminal.position.set(0, APRON_Y / 2 - 0.3, DECK_EDGE_Z + 9.5);
    terminal.receiveShadow = true;
    terminal.name = 't1_terminal_block';
    this.group.add(terminal);

    // Procedural railing until the kit arrives.
    const railMat = createStylizedMaterial({ color: 0x3f7f86 });
    const placeholder = new THREE.Mesh(new THREE.BoxGeometry(32, 1.1 * RAIL_SCALE, 0.1), railMat);
    placeholder.position.set(0, 0.55 * RAIL_SCALE, DECK_EDGE_Z);
    this.group.add(placeholder);

    modelLoader.loadShared(T1.deckRailing).then((kit) => {
      const frame = kitModule(kit, 'railing_segment');
      const post = kitModule(kit, 'railing_end_post');
      const segs: THREE.Matrix4[] = [];
      const posts: THREE.Matrix4[] = [];
      const one = new THREE.Vector3(1, RAIL_SCALE, 1);
      // See-through glass panes (the shared terminal glass is lit and nearly opaque).
      frame.traverse((o) => {
        const mesh = o as THREE.Mesh;
        const m = mesh.material as THREE.MeshStandardMaterial | undefined;
        if (!mesh.isMesh || !m || m.name !== 'ft_glass_terminal') return;
        const glass = m.clone();
        glass.transparent = true;
        glass.opacity = 0.22;
        glass.depthWrite = false;
        glass.emissiveIntensity = 0;
        mesh.material = glass;
      });
      const yaw = (a: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a);
      for (let x = -14; x <= 14; x += 4) segs.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, DECK_EDGE_Z), yaw(0), one));
      for (const side of [-1, 1]) {
        for (let z = DECK_EDGE_Z + 2; z <= DECK_EDGE_Z + 14; z += 4) segs.push(new THREE.Matrix4().compose(new THREE.Vector3(side * 16, 0, z), yaw(Math.PI / 2), one));
        for (const z of [DECK_EDGE_Z, DECK_EDGE_Z + 16]) posts.push(new THREE.Matrix4().compose(new THREE.Vector3(side * 16, 0, z), yaw(0), one));
      }
      const rail = instanceAll(frame, segs);
      rail.name = 't1_deck_railing';
      const ends = instanceAll(post, posts);
      ends.name = 't1_deck_posts';
      placeholder.removeFromParent();
      this.group.add(rail, ends);

      // Coin-operated binoculars looking out over the apron (front faces +Z, so turn around).
      const viewer = kitModule(kit, 'deck_viewer');
      viewer.position.set(5, 0, DECK_EDGE_Z + 0.8);
      viewer.rotation.y = Math.PI;
      this.deckViewerHead = viewer.getObjectByName('deck_viewer_head') ?? null;
      this.group.add(viewer);
    }).catch(() => undefined);

    // Floodlight masts at the deck corners: warm pools of light for the blue hour.
    const poleMat = createStylizedMaterial({ color: 0x3a3e52 });
    for (const x of [-15.5, 15.5]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 5, 6), poleMat);
      pole.position.set(x, 2.5, DECK_EDGE_Z + 0.5);
      const lamp = makeGlow(0xffd9a0, 2.2, 0.9);
      lamp.position.set(x, 5.1, DECK_EDGE_Z + 0.5);
      this.group.add(pole, lamp);
    }
  }

  /** Tarmac, painted taxi lines, apron floodlight masts and a distant city skyline. */
  private buildApron() {
    const tarmac = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), createStylizedMaterial({ color: 0x4a5272 }));
    tarmac.rotation.x = -Math.PI / 2;
    tarmac.position.y = APRON_Y;
    tarmac.receiveShadow = true;
    tarmac.name = 't1_apron';
    this.group.add(tarmac);

    // Yellow lead-in lines and the stand box under the gate.
    const lineMat = createStylizedMaterial({ color: 0xf5c84a, emissive: 0xf5c84a, emissiveIntensity: 0.18 });
    const lines: [number, number, number, number][] = [
      [0, -40, 140, 0.25], [-20, -32, 0.25, 16], [6, -46, 0.25, 12], [0, -12.5, 46, 0.2]
    ];
    for (const [x, z, w, d] of lines) {
      const l = new THREE.Mesh(new THREE.PlaneGeometry(w, d), lineMat);
      l.rotation.x = -Math.PI / 2;
      l.position.set(x, APRON_Y + 0.02, z);
      this.group.add(l);
    }

    const poleMat = createStylizedMaterial({ color: 0x3a3e52 });
    for (const [x, z] of [[-34, -36], [30, -40], [-70, -60], [72, -58]]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 20, 6), poleMat);
      pole.position.set(x, APRON_Y + 10, z);
      const head = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.7, 0.6), poleMat);
      head.position.set(x, APRON_Y + 20.2, z);
      const glow = makeGlow(0xffe2b0, 6, 0.85);
      glow.position.set(x, APRON_Y + 20, z + 0.6);
      this.group.add(pole, head, glow);
    }

    this.group.add(buildHorizon({
      style: 'city',
      baseY: APRON_Y,
      mistColor: 0x6e7cb4,
      mistHeight: 34,
      layers: [
        { radius: 290, height: 22, color: 0x4c5590, seed: 3 },
        { radius: 350, height: 40, color: 0x6a72a8, seed: 11 }
      ]
    }));
  }

  /** Runway with edge lights, PAPI and a sign, plus a taxiway lit in teal. One glow cloud for all lamps. */
  private buildRunway() {
    const runway = new THREE.Mesh(new THREE.PlaneGeometry(760, RUNWAY_HALF * 2), createStylizedMaterial({ color: 0x353a56 }));
    runway.rotation.x = -Math.PI / 2;
    runway.position.set(0, APRON_Y + 0.03, RUNWAY_Z);
    runway.name = 't1_runway';
    this.group.add(runway);

    const dashes: THREE.Matrix4[] = [];
    for (let x = -360; x <= 360; x += 24) dashes.push(new THREE.Matrix4().makeTranslation(x, APRON_Y + 0.05, RUNWAY_Z));
    const dashMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(12, 0.02, 0.9), createStylizedMaterial({ color: 0xf4f1ea }), dashes.length);
    dashes.forEach((m, i) => dashMesh.setMatrixAt(i, m));
    dashMesh.computeBoundingSphere();
    dashMesh.name = 't1_runway_centerline';
    this.group.add(dashMesh);

    const edge: THREE.Matrix4[] = [];
    const taxi: THREE.Matrix4[] = [];
    const glowPos: number[] = [];
    const glowCol: number[] = [];
    const warm = new THREE.Color(0xfff0d0);
    const amber = new THREE.Color(0xffb347);
    const teal = new THREE.Color(0x5fd4e6);
    const pushGlow = (x: number, y: number, z: number, c: THREE.Color) => {
      glowPos.push(x, y, z);
      glowCol.push(c.r, c.g, c.b);
    };
    for (let x = -300; x <= 300; x += 15) {
      for (const side of [-1, 1]) {
        const z = RUNWAY_Z + side * (RUNWAY_HALF + 1);
        edge.push(new THREE.Matrix4().makeTranslation(x, APRON_Y, z));
        pushGlow(x, APRON_Y + 0.45, z, Math.abs(x) > 240 ? amber : warm);
      }
    }
    for (let x = -150; x <= 150; x += 10) {
      taxi.push(new THREE.Matrix4().makeTranslation(x, APRON_Y, -52));
      pushGlow(x, APRON_Y + 0.12, -52, teal);
    }

    const glowGeo = new THREE.BufferGeometry();
    glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(glowPos, 3));
    glowGeo.setAttribute('color', new THREE.Float32BufferAttribute(glowCol, 3));
    this.runwayGlow = new THREE.Points(glowGeo, new THREE.PointsMaterial({
      map: glowTexture(), size: 2.6, sizeAttenuation: true, vertexColors: true,
      transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    this.runwayGlow.name = 't1_runway_glow';
    this.group.add(this.runwayGlow);

    modelLoader.loadShared(T1.runwayLights).then((kit) => {
      lightUp(kit);
      const edgeKit = instanceAll(kitModule(kit, 'edge_light'), edge);
      edgeKit.name = 't1_edge_lights';
      const taxiKit = instanceAll(kitModule(kit, 'taxi_light'), taxi);
      taxiKit.name = 't1_taxi_lights';
      const papi = instanceAll(kitModule(kit, 'papi_unit'), [-62, -59, -56, -53].map((x) =>
        new THREE.Matrix4().compose(new THREE.Vector3(x, APRON_Y, RUNWAY_Z + RUNWAY_HALF + 4), new THREE.Quaternion(), new THREE.Vector3(1.4, 1.4, 1.4))));
      papi.name = 't1_papi';
      this.group.add(edgeKit, taxiKit, papi);

      const sign = kitModule(kit, 'runway_sign');
      sign.scale.setScalar(1.8);
      sign.position.set(9, APRON_Y, -49);
      sign.rotation.y = -0.15;
      const face = sign.getObjectByName('runway_sign_face') as THREE.Mesh | undefined;
      if (face) {
        prepareScreenUv(face);
        const tex = billboardTexture(['F4 ←  → 27L', 'FL-404 · HOLD SHORT', ''], '#1d1f2b', '#f5c84a', '#f4f1ea');
        face.material = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.7, roughness: 0.6 });
      }
      this.group.add(sign);
    }).catch(() => undefined);
  }

  /** Gate facade with warm glass, a swinging jet bridge and a departure board sign. */
  private buildGate() {
    const g = new THREE.Group();
    g.name = 't1_gate';
    g.position.set(-25, APRON_Y, -46);
    g.rotation.y = 0.42;
    const placeholder = new THREE.Mesh(new THREE.BoxGeometry(24, 9, 8), createStylizedMaterial({ color: 0x4e8c8f }));
    placeholder.position.y = 4.5;
    g.add(placeholder);
    this.group.add(g);
    modelLoader.swapIn(g, T1.gateFacade, (gate) => {
      lightUp(gate);
      this.jetBridge = gate.getObjectByName('jet_bridge') ?? null;
      const sign = gate.getObjectByName('gate_sign') as THREE.Mesh | undefined;
      if (sign) {
        prepareScreenUv(sign);
        const tex = billboardTexture(['GATE F4', 'FL-404 → CUPERTINO', 'BOARDING · DELAYED'], '#16182a', '#f5c84a', '#ff7a6b');
        sign.material = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.9, roughness: 0.5 });
      }
    }, [placeholder]);
  }

  /** Control tower with the spinning `tower_radar` and a blinking `tower_beacon`. */
  private buildTower() {
    const g = new THREE.Group();
    g.name = 't1_tower';
    g.position.set(38, APRON_Y, -74);
    g.rotation.y = -0.5;
    const placeholder = new THREE.Mesh(new THREE.CylinderGeometry(4, 4.8, 28, 10), createStylizedMaterial({ color: 0xa8b89a }));
    placeholder.position.y = 14;
    g.add(placeholder);
    this.group.add(g);
    modelLoader.swapIn(g, T1.controlTower, (tower) => {
      lightUp(tower);
      this.radar = tower.getObjectByName('tower_radar') ?? null;
      const beacon = tower.getObjectByName('tower_beacon') as THREE.Mesh | undefined;
      if (beacon) {
        const mat = (beacon.material as THREE.MeshStandardMaterial).clone();
        mat.emissive.setHex(0xff5a4a);
        beacon.material = mat;
        this.towerBeacon = mat;
      }
    }, [placeholder]);
    const glow = makeGlow(0xff4a3a, 3);
    glow.position.set(38 + Math.cos(0.5) * 1.8, APRON_Y + 28.1, -74 + Math.sin(0.5) * 1.8);
    this.group.add(glow);
    this.beacons.push(glow);
  }

  // ---------------------------------------------------------------------------
  // Reactive targets
  // ---------------------------------------------------------------------------

  /** Vehicle group with a procedural box until its GLB has loaded (front = +Z). */
  private vehicle(name: string, url: string, size: [number, number, number], color: number, setup?: (m: THREE.Group) => void): THREE.Group {
    const g = new THREE.Group();
    g.name = name;
    const box = new THREE.Mesh(new THREE.BoxGeometry(...size), createStylizedMaterial({ color }));
    box.position.y = size[1] / 2;
    box.castShadow = true;
    g.add(box);
    modelLoader.swapIn(g, url, (m) => setup?.(m), [box]);
    return g;
  }

  private buildBaggageTrain() {
    const tug = this.vehicle('t1_baggage_tug', ASSETS.props.baggage_tug, [1.6, 1.6, 2.6], 0xf5b73b);
    const carts = [0, 1].map((i) => this.vehicle(`t1_baggage_cart_${i}`, ASSETS.props.baggage_cart, [1.3, 1.4, 2.8], 0x3f7f86));
    this.baggageCars = [tug, ...carts];
    this.baggageCars.forEach((c) => this.group.add(c));
    this.placeBaggage();

    modelLoader.loadShared(T1.suitcaseKit).then((kit) => {
      // Two suitcases per cart, lying on the cart bed (z along the cart).
      const layout: [number, number, number, number][] = [
        [0, -0.18, -0.6, 0.15], [0, 0.2, 0.55, -0.2], [1, -0.15, -0.55, 1.4], [1, 0.18, 0.6, -0.1]
      ];
      for (let i = 0; i < 4; i++) {
        const [cartIdx, x, z, yaw] = layout[i];
        const obj = kitModule(kit, `suitcase_${i}`);
        obj.name = `suitcase_${i}`;
        obj.scale.setScalar(1.25);
        const cart = carts[cartIdx];
        const dock = new THREE.Vector3(x, 0.72, z);
        obj.position.copy(dock);
        obj.rotation.set(0, yaw, 0);
        cart.add(obj);
        this.suitcases.push({ obj, cart, dock, dockYaw: yaw, flying: false, vel: new THREE.Vector3(), spin: new THREE.Vector3(), landed: false });
      }
    }).catch(() => undefined);
  }

  /** Tug leads, carts follow on the same loop at a fixed distance. */
  private placeBaggage() {
    const lane = this.baggageLane;
    const spacing = [0, 0.19, 0.36];
    this.baggageCars.forEach((car, i) => {
      const t = this.baggageT - spacing[i];
      lanePoint(lane, t, car.position);
      car.rotation.y = laneYaw(lane, t, 1);
    });
  }

  private hitBaggage(): number {
    if (this.baggageTimer > 0) return 0;
    this.baggageTimer = 5.5;
    sound.playImpact(0.6);
    sound.playGroundImpact();
    for (const s of this.suitcases) {
      this.group.attach(s.obj);
      s.flying = true;
      s.landed = false;
      s.vel.set((Math.random() - 0.5) * 7, 7 + Math.random() * 4, (Math.random() - 0.5) * 7 + 2);
      s.spin.set((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 10);
    }
    const pos = this.baggageCars[1].getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.4, 0));
    this.burst.emit(pos, { count: 26, color: 0xf5c84a, color2: 0xff7a6b, speed: 6, spread: 0.9, gravity: 9, life: 0.9, size: 0.12 });
    return 350;
  }

  private buildFollowMe() {
    this.followMe = this.vehicle('t1_follow_me', ASSETS.props.follow_me_car, [1.9, 1.5, 4.2], 0xf5c84a);
    // Amber light bar on the roof (sprites: cheap, bloom-friendly).
    for (const x of [-0.45, 0.45]) {
      const s = makeGlow(0xffa733, 1.1, 0.9);
      s.position.set(x, 2.55, -0.1);
      this.followMe.add(s);
      this.followLights.push(s);
    }
    this.group.add(this.followMe);
  }

  private hitFollowMe(): number {
    if (this.followTimer > 0) return 0;
    this.followTimer = 2.4;
    sound.playHonk(0.75);
    setTimeout(() => sound.playHonk(0.9), 260);
    return 300;
  }

  private buildCatering() {
    this.catering = this.vehicle('t1_catering_truck', ASSETS.props.catering_truck, [3.8, 4.4, 7.2], 0xf4f1ea);
    this.catering.position.set(15, APRON_Y, -24);
    this.catering.rotation.y = -0.75;
    this.group.add(this.catering);
  }

  private hitCatering(): number {
    if (this.cateringTimer > 0) return 0;
    this.cateringTimer = 1.6;
    sound.playImpact(0.8);
    sound.playGroundImpact();
    const top = this.catering.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 4.2, 0));
    // Croissants and paper cups.
    this.burst.emit(top, { count: 40, color: 0xe8a854, color2: 0xfff1d6, speed: 8, spread: 0.7, gravity: 10, life: 1.3, size: 0.2 });
    return 400;
  }

  private buildPushback() {
    this.pushback = this.vehicle('t1_pushback', T1.pushbackTug, [2.7, 1.4, 5.5], 0xf5c84a, (tug) => {
      this.pushbackWheels = [0, 1, 2, 3].map((i) => tug.getObjectByName(`tug_wheel_${i}`)).filter((w): w is THREE.Object3D => !!w);
      const beacon = tug.getObjectByName('tug_beacon') as THREE.Mesh | undefined;
      if (beacon) {
        const mat = (beacon.material as THREE.MeshStandardMaterial).clone();
        mat.emissive.setHex(0xffa733);
        mat.emissiveIntensity = 0.8;
        beacon.material = mat;
        this.pushbackBeacon = mat;
      }
    });
    this.pushback.position.set(-12, APRON_Y, -38);
    this.pushback.rotation.y = 0.55;
    this.group.add(this.pushback);
  }

  private hitPushback(): number {
    if (this.pushbackTimer > 0) return 0;
    this.pushbackTimer = 1.6;
    sound.playHingeMechanical();
    sound.playImpact(0.5);
    return 300;
  }

  private buildBlimp() {
    const g = new THREE.Group();
    g.name = 't1_blimp';
    const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), createStylizedMaterial({ color: 0xe8e4f0 }));
    hull.scale.set(7.5, 2.6, 2.6);
    g.add(hull);
    g.position.set(30, 30, -95);
    this.blimp = g;
    this.group.add(g);
    // Same fal.ai blimp as the rooftop: nose turned along +X, centred on the hull.
    modelLoader.swapIn(g, ASSETS.props.blimp, (blimp) => {
      const s = 0.45;
      blimp.scale.setScalar(s);
      blimp.rotation.y = Math.PI / 2;
      blimp.position.y = -14.7 * s * 0.55;
    }, [hull]);
  }

  // ---------------------------------------------------------------------------
  // Per frame
  // ---------------------------------------------------------------------------

  public update(delta: number) {
    this.time += delta;
    this.burst.update(delta);

    if (this.radar) this.radar.rotation.y += delta * 1.4;
    if (this.towerBeacon) this.towerBeacon.emissiveIntensity = Math.sin(this.time * 3.2) > 0.4 ? 2.6 : 0.2;
    if (this.jetBridge) this.jetBridge.rotation.y = -0.18 + Math.sin(this.time * 0.18) * 0.2;
    if (this.deckViewerHead) this.deckViewerHead.rotation.y = Math.sin(this.time * 0.35) * 0.5;
    const blink = Math.sin(this.time * 4) > 0.2;
    this.beacons.forEach((b) => { (b.material as THREE.SpriteMaterial).opacity = blink ? 1 : 0.15; });
    if (this.runwayGlow) (this.runwayGlow.material as THREE.PointsMaterial).opacity = 0.8 + Math.sin(this.time * 1.7) * 0.1;

    this.updateBaggage(delta);
    this.updateFollowMe(delta);
    this.updateCatering(delta);
    this.updatePushback(delta);
    this.updateBlimp(delta);
  }

  private updateBaggage(delta: number) {
    // The train stops while its luggage is in the air (the driver is having a moment).
    const moving = this.baggageTimer <= 0;
    if (moving) this.baggageT += delta * 0.16;
    this.placeBaggage();

    if (this.baggageTimer > 0) {
      this.baggageTimer -= delta;
      for (const s of this.suitcases) {
        if (!s.flying || s.landed) continue;
        s.vel.y -= 14 * delta;
        s.obj.position.addScaledVector(s.vel, delta);
        s.obj.rotation.x += s.spin.x * delta;
        s.obj.rotation.y += s.spin.y * delta;
        s.obj.rotation.z += s.spin.z * delta;
        if (s.obj.position.y <= APRON_Y) {
          s.obj.position.y = APRON_Y;
          // Land flat on a random side.
          s.obj.rotation.set(Math.random() > 0.5 ? Math.PI / 2 : 0, s.obj.rotation.y, 0);
          s.landed = true;
        }
      }
      if (this.baggageTimer <= 0) {
        // Ground crew reloads the carts.
        for (const s of this.suitcases) {
          s.cart.add(s.obj);
          s.obj.position.copy(s.dock);
          s.obj.rotation.set(0, s.dockYaw, 0);
          s.flying = false;
          s.landed = false;
        }
      }
    }
  }

  private updateFollowMe(delta: number) {
    const lane = this.followLane;
    const panic = this.followTimer > 0;
    this.followT -= delta * (panic ? 0.32 : 0.12);
    lanePoint(lane, this.followT, this.followMe.position);
    this.followMe.rotation.y = laneYaw(lane, this.followT, -1);
    const fast = Math.sin(this.time * (panic ? 26 : 5)) > 0;
    this.followLights.forEach((s, i) => {
      (s.material as THREE.SpriteMaterial).opacity = fast === (i === 0) ? 1 : 0.12;
      s.scale.setScalar(panic ? 1.7 : 1.1);
    });
    if (panic) {
      this.followTimer -= delta;
      this.followMe.rotation.y += Math.sin(this.time * 18) * 0.25;
      this.followMe.rotation.z = Math.sin(this.time * 22) * 0.05;
      if (this.followTimer <= 0) this.followMe.rotation.z = 0;
    }
  }

  private updateCatering(delta: number) {
    if (this.cateringTimer <= 0) return;
    this.cateringTimer -= delta;
    const p = 1 - Math.max(0, this.cateringTimer) / 1.6;
    // Two hops, the second one smaller.
    const hop = p < 0.5 ? Math.sin((p / 0.5) * Math.PI) * 1.2 : Math.sin(((p - 0.5) / 0.5) * Math.PI) * 0.4;
    this.catering.position.y = APRON_Y + hop;
    this.catering.rotation.z = Math.sin(this.time * 24) * 0.04 * (1 - p);
    if (this.cateringTimer <= 0) {
      this.catering.position.y = APRON_Y;
      this.catering.rotation.z = 0;
    }
  }

  private updatePushback(delta: number) {
    const active = this.pushbackTimer > 0;
    if (this.pushbackBeacon) this.pushbackBeacon.emissiveIntensity = Math.sin(this.time * (active ? 20 : 3)) > 0 ? 2.4 : 0.3;
    if (!active) return;
    this.pushbackTimer -= delta;
    const step = delta * (Math.PI * 2) / 1.6;
    this.pushbackSpin += step;
    this.pushback.rotation.y += step;
    for (const w of this.pushbackWheels) w.rotation.x += delta * 14;
    if (this.pushbackTimer <= 0) {
      this.pushback.rotation.y -= this.pushbackSpin - Math.PI * 2;
      this.pushbackSpin = 0;
    }
  }

  private updateBlimp(delta: number) {
    this.blimp.position.x += this.blimpDir * 3 * delta;
    if (this.blimp.position.x > 60) this.blimpDir = -1;
    if (this.blimp.position.x < -60) this.blimpDir = 1;
    this.blimp.rotation.y = this.blimpDir > 0 ? 0 : Math.PI;
    if (this.blimpTimer > 0) {
      this.blimpTimer -= delta;
      this.blimp.rotation.z = Math.sin(this.time * 30) * 0.12 * this.blimpTimer;
      this.blimp.position.y = 30 - (3.0 - this.blimpTimer) * 0.8;
      if (this.blimpTimer <= 0) {
        this.blimp.rotation.z = 0;
        this.blimp.position.y = 30;
      }
    } else {
      this.blimp.position.y = 30 + Math.sin(this.time * 0.6) * 0.8;
    }
  }
}
