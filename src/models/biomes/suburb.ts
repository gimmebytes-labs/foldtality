import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { applyRim, createStylizedMaterial } from '../../materials';
import { ASSETS, instanceAll, mirroredX, modelLoader } from '../../assetLoader';
import { sound } from '../../sound';
import { buildHorizon } from '../horizon';
import type { PropBurst } from './burst';
import type { SpecialTarget } from './types';

/**
 * Level 1 neighbourhood frame (GIMME-90): a ring of neighbour houses behind the garden and on
 * its flanks, hedges and picket fences, a tree belt, telegraph poles with sagging wires, a
 * church spire and a pastel fake-town silhouette in the haze. Everything repeated is
 * instanced, so the whole ring costs roughly 20 draw calls.
 */

/** Lawn height of the garden plane (see GardenBiome.buildGround). */
export function lawnHeight(x: number, z: number): number {
  const d = Math.hypot(x, z);
  return Math.sin(x * 0.05) * Math.cos(z * 0.05) * 0.4 + (d > 45 ? (d - 45) * 0.05 : 0);
}

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

type HouseKind = 'cottage' | 'townhouse';

interface HouseSpot {
  kind: HouseKind;
  mirrored: boolean;
  x: number;
  z: number;
  yaw: number;
  scale: number;
  tint: THREE.Color;
}

/** Pastel wall tints (multiplied with the GLB texture, so they stay subtle). */
const TINTS = [0xffffff, 0xfff0dc, 0xe6eeff, 0xffe4e1, 0xe5f4e3, 0xf2e8ff, 0xfff8d6];

/** suburb_townhouse.glb: 9.6 × 9.0 × 7.7 m; neighbor_cottage.glb: 6.7 × 7.5 × 4.6 m (front +Z). */
const TOWNHOUSE_SIZE = { w: 9.6, h: 9.0, d: 7.7 };

/** View down -Z is a = -PI/2 (x = cos a, z = sin a). */
const RING_ARC: [number, number] = [-Math.PI + 0.32, -0.32];

/** The townhouse with the breakable window (nearest house, slightly right of the aim view). */
const WINDOW_HOUSE = { x: 9, z: -45 };

/**
 * Cheaper materials for far-LOD set dressing: MeshPhysical (fal GLB default) -> MeshStandard,
 * front faces only, no shadow casting. Far GLBs are only used by the ring, so the shared
 * model can be patched in place.
 */
const farReady = new WeakSet<THREE.Object3D>();
function prepareFar(model: THREE.Object3D): THREE.Object3D {
  if (farReady.has(model)) return model;
  farReady.add(model);
  const cache = new Map<THREE.Material, THREE.Material>();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = false;
    const swap = (mat: THREE.Material) => {
      const src = mat as THREE.MeshStandardMaterial;
      if (!src.isMeshStandardMaterial) return mat;
      let out = cache.get(mat);
      if (!out) {
        out = applyRim(new THREE.MeshStandardMaterial({
          color: src.color, map: src.map, normalMap: src.normalMap, roughness: src.roughness,
          roughnessMap: src.roughnessMap, metalness: src.metalness, metalnessMap: src.metalnessMap,
          vertexColors: src.vertexColors, side: THREE.FrontSide
        }));
        cache.set(mat, out);
      }
      return out;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
  return model;
}

export class SuburbRing {
  public readonly group = new THREE.Group();
  public readonly specialTargets: SpecialTarget[] = [];

  private rnd = rng(9011);
  private houses: HouseSpot[] = [];
  private windowHouse!: HouseSpot;
  private windowGlow!: THREE.Mesh;
  private windowTimer = 0;
  private windowHouseGroup = new THREE.Group();

  private burst: PropBurst;

  constructor(burst: PropBurst) {
    this.burst = burst;
    this.group.name = 'suburb_ring';
    this.planHouses();
    this.buildHouses();
    this.buildHedgesAndFences();
    this.buildTreeBelt();
    this.buildTelegraphLine();
    this.buildTownSilhouette();
    this.buildWindowTarget();
    // The ring sits outside the sun's ±40 m shadow frustum, so casting would only
    // burn shadow-pass triangles without visible shadows (async GLBs opt out on load).
    this.group.traverse((o) => { o.castShadow = false; });
  }

  private planHouses() {
    const r = this.rnd;
    const tint = () => new THREE.Color(TINTS[Math.floor(r() * TINTS.length)]);
    const face = (x: number, z: number) => Math.atan2(-x, -z) + (r() - 0.5) * 0.35;
    const add = (kind: HouseKind, x: number, z: number) => {
      this.houses.push({
        kind, x, z, mirrored: r() > 0.5, yaw: face(x, z), tint: tint(),
        scale: kind === 'townhouse' ? 1.05 + r() * 0.2 : 1.45 + r() * 0.3
      });
    };
    // Back row: a loose semicircle 48–68 m out, alternating house types.
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = THREE.MathUtils.lerp(RING_ARC[0], RING_ARC[1], (i + 0.5) / n) + (r() - 0.5) * 0.08;
      const rad = 50 + r() * 16;
      add(i % 2 === 0 ? 'townhouse' : 'cottage', Math.cos(a) * rad, Math.sin(a) * rad);
    }
    // Flanks left and right of the garden.
    for (const side of [-1, 1]) {
      add('cottage', side * (46 + r() * 4), -4 + r() * 4);
      add('townhouse', side * (47 + r() * 4), 18 + r() * 5);
    }
    // The window house replaces the nearest back-row slot.
    const spot: HouseSpot = {
      kind: 'townhouse', mirrored: false, x: WINDOW_HOUSE.x, z: WINDOW_HOUSE.z,
      yaw: Math.atan2(-WINDOW_HOUSE.x, -WINDOW_HOUSE.z), scale: 1.1, tint: new THREE.Color(0xffffff)
    };
    this.houses = this.houses.filter((h) => Math.hypot(h.x - spot.x, h.z - spot.z) > 14);
    this.windowHouse = spot;
  }

  private houseMatrix(h: HouseSpot) {
    return new THREE.Matrix4().compose(
      new THREE.Vector3(h.x, lawnHeight(h.x, h.z) - 0.25, h.z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), h.yaw),
      new THREE.Vector3().setScalar(h.scale)
    );
  }

  private buildHouses() {
    const sources: [HouseKind, string][] = [
      ['cottage', ASSETS.far.neighbor_cottage],
      ['townhouse', ASSETS.far.suburb_townhouse]
    ];
    for (const [kind, url] of sources) {
      modelLoader.loadShared(url).then((model) => {
        for (const mirrored of [false, true]) {
          const list = this.houses.filter((h) => h.kind === kind && h.mirrored === mirrored);
          if (!list.length) continue;
          const far = prepareFar(model);
          const src = mirrored ? mirroredX(far) : far;
          const inst = instanceAll(src, list.map((h) => this.houseMatrix(h)), list.map((h) => h.tint));
          inst.name = `suburb_${kind}${mirrored ? '_mirrored' : ''}`;
          inst.traverse((o) => { o.castShadow = false; }); // outside the ±40 m sun shadow frustum
          this.group.add(inst);
        }
      }).catch(() => undefined);
    }
  }

  private buildHedgesAndFences() {
    // Rounded hedge blocks along the back of the garden and down both flanks, with gaps.
    const hedgeMats = [0x4f7a41, 0x5d8a4b, 0x46703b].map((c) => createStylizedMaterial({ color: c }));
    const hedgeGeo = new RoundedBoxGeometry(3.2, 1.7, 1.5, 2, 0.6);
    hedgeGeo.translate(0, 0.85, 0);
    const hedges: THREE.Matrix4[][] = [[], [], []];
    const r = this.rnd;
    const q = new THREE.Quaternion();
    const put = (x: number, z: number, yaw: number) => {
      const s = 0.9 + r() * 0.25;
      hedges[Math.floor(r() * 3)].push(new THREE.Matrix4().compose(
        new THREE.Vector3(x, lawnHeight(x, z) - 0.1, z),
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).clone(),
        new THREE.Vector3(1, s, 1)
      ));
    };
    const rad = 41;
    const segLen = 3.1;
    const steps = Math.floor((rad * (RING_ARC[1] - RING_ARC[0])) / segLen);
    for (let i = 0; i < steps; i++) {
      if (i % 7 === 3) continue; // garden gates
      const a = THREE.MathUtils.lerp(RING_ARC[0], RING_ARC[1], (i + 0.5) / steps);
      put(Math.cos(a) * rad, Math.sin(a) * rad, -a - Math.PI / 2);
    }
    for (const side of [-1, 1]) {
      for (let z = -12; z <= 34; z += segLen) {
        if (Math.abs(z - 8) < 2) continue;
        put(side * 40.5, z, Math.PI / 2);
      }
    }
    hedges.forEach((list, i) => {
      const inst = new THREE.InstancedMesh(hedgeGeo, hedgeMats[i], list.length);
      list.forEach((m, k) => inst.setMatrixAt(k, m));
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.name = `suburb_hedge_${i}`;
      inst.computeBoundingSphere();
      this.group.add(inst);
    });

    // White picket fence in front of every neighbour house.
    const fenceMat = createStylizedMaterial({ color: 0xf4efe4 });
    const picketGeo = new THREE.BoxGeometry(0.14, 1.0, 0.08);
    picketGeo.translate(0, 0.5, 0);
    const railGeo = new THREE.BoxGeometry(1, 0.08, 0.06);
    const pickets: THREE.Matrix4[] = [];
    const rails: THREE.Matrix4[] = [];
    const all = [...this.houses, this.windowHouse];
    for (const h of all) {
      const yawQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), h.yaw);
      const front = new THREE.Vector3(0, 0, 1).applyQuaternion(yawQ);
      const along = new THREE.Vector3(1, 0, 0).applyQuaternion(yawQ);
      const depth = (h.kind === 'townhouse' ? TOWNHOUSE_SIZE.d : 4.6) * h.scale;
      const centre = new THREE.Vector3(h.x, 0, h.z).addScaledVector(front, depth / 2 + 3.5);
      const width = 12;
      for (let k = -width / 2; k <= width / 2; k += 0.45) {
        if (Math.abs(k) < 0.8) continue; // gate
        const p = centre.clone().addScaledVector(along, k);
        p.y = lawnHeight(p.x, p.z) - 0.05;
        pickets.push(new THREE.Matrix4().compose(p, yawQ, new THREE.Vector3(1, 1, 1)));
      }
      for (const side of [-1, 1]) {
        for (const y of [0.35, 0.75]) {
          const p = centre.clone().addScaledVector(along, side * (width / 4 + 0.4));
          p.y = lawnHeight(p.x, p.z) + y;
          rails.push(new THREE.Matrix4().compose(p, yawQ, new THREE.Vector3(width / 2 - 0.8, 1, 1)));
        }
      }
    }
    for (const [geo, list, name] of [[picketGeo, pickets, 'pickets'], [railGeo, rails, 'rails']] as const) {
      const inst = new THREE.InstancedMesh(geo, fenceMat, list.length);
      list.forEach((m, k) => inst.setMatrixAt(k, m));
      inst.castShadow = true;
      inst.name = `suburb_fence_${name}`;
      inst.computeBoundingSphere();
      this.group.add(inst);
    }
  }

  private buildTreeBelt() {
    const kit = [ASSETS.far.tree_round, ASSETS.far.tree_apple, ASSETS.far.tree_poplar];
    const r = this.rnd;
    const spots: THREE.Matrix4[][] = [[], [], []];
    const blockers = [...this.houses, this.windowHouse].map((h) => ({ x: h.x, z: h.z, r: 9 }));
    blockers.push({ x: -25, z: -28, r: 11 }, { x: 17, z: -23, r: 10 }, { x: -18, z: -20, r: 4 });
    let placed = 0;
    for (let tries = 0; tries < 600 && placed < 32; tries++) {
      // Behind and beside the garden: -200°…+20° around the view direction.
      const a = THREE.MathUtils.lerp(-Math.PI - 0.6, 0.6, r());
      const rad = 44 + Math.pow(r(), 0.8) * 80;
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      if (blockers.some((b) => Math.hypot(b.x - x, b.z - z) < b.r)) continue;
      if (Math.abs(rad - 41) < 3 || Math.abs(rad - 44) < 1.5) continue; // hedge + pole line
      blockers.push({ x, z, r: 4.5 });
      const kind = Math.floor(r() * 3);
      spots[kind].push(new THREE.Matrix4().compose(
        new THREE.Vector3(x, lawnHeight(x, z) - 0.15, z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * Math.PI * 2),
        new THREE.Vector3().setScalar(1.1 + r() * 0.6)
      ));
      placed++;
    }
    kit.forEach((url, i) => {
      if (!spots[i].length) return;
      modelLoader.loadShared(url).then((tree) => {
        const inst = instanceAll(prepareFar(tree), spots[i]);
        inst.name = `suburb_trees_${i}`;
        inst.traverse((o) => { o.castShadow = false; });
        this.group.add(inst);
      }).catch(() => undefined);
    });
  }

  private buildTelegraphLine() {
    const woodMat = createStylizedMaterial({ color: 0x7a5a44 });
    const poleGeo = new THREE.CylinderGeometry(0.12, 0.17, 8.5, 6);
    poleGeo.translate(0, 4.25, 0);
    const armGeo = new THREE.BoxGeometry(2.2, 0.14, 0.14);
    const rad = 44.5;
    const count = 9;
    const poles: THREE.Matrix4[] = [];
    const arms: THREE.Matrix4[] = [];
    const tips: THREE.Vector3[][] = [];
    for (let i = 0; i < count; i++) {
      const a = THREE.MathUtils.lerp(RING_ARC[0] - 0.05, RING_ARC[1] + 0.05, i / (count - 1));
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      const y = lawnHeight(x, z) - 0.2;
      const lean = (this.rnd() - 0.5) * 0.06;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, -a - Math.PI / 2, lean * 0.5));
      poles.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)));
      const armPos = new THREE.Vector3(0, 7.9, 0).applyQuaternion(q).add(new THREE.Vector3(x, y, z));
      arms.push(new THREE.Matrix4().compose(armPos, q, new THREE.Vector3(1, 1, 1)));
      tips.push([-0.95, 0, 0.95].map((o) => new THREE.Vector3(o, 0.1, 0).applyQuaternion(q).add(armPos)));
    }
    for (const [geo, list, name] of [[poleGeo, poles, 'poles'], [armGeo, arms, 'arms']] as const) {
      const inst = new THREE.InstancedMesh(geo, woodMat, list.length);
      list.forEach((m, k) => inst.setMatrixAt(k, m));
      inst.castShadow = true;
      inst.name = `suburb_telegraph_${name}`;
      inst.computeBoundingSphere();
      this.group.add(inst);
    }
    // Sagging wires (catenary approximated by a parabola), one LineSegments for all spans.
    const pts: number[] = [];
    const seg = 10;
    for (let i = 0; i < tips.length - 1; i++) {
      for (let w = 0; w < 3; w++) {
        const a = tips[i][w];
        const b = tips[i + 1][w];
        for (let k = 0; k < seg; k++) {
          for (const t of [k / seg, (k + 1) / seg]) {
            const p = a.clone().lerp(b, t);
            p.y -= Math.sin(t * Math.PI) * 0.9;
            pts.push(p.x, p.y, p.z);
          }
        }
      }
    }
    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const wires = new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: 0x3d3440 }));
    wires.name = 'suburb_telegraph_wires';
    this.group.add(wires);
  }

  private buildTownSilhouette() {
    // Pastel fake town in the haze between the 195 m and 265 m hill rings.
    const town = buildHorizon({
      style: 'city',
      arc: [-Math.PI + 0.2, -0.2],
      mistColor: 0xb4daf3,
      mistHeight: 18,
      layers: [
        { radius: 232, height: 46, color: 0xa98fb0, seed: 61 },
        { radius: 214, height: 30, color: 0xc79f98, seed: 67 }
      ]
    });
    town.name = 'suburb_town_silhouette';
    this.group.add(town);

    // Church spire as a landmark in front of the first hill ring.
    const church = new THREE.Group();
    const x = Math.cos(-1.15) * 118;
    const z = Math.sin(-1.15) * 118;
    church.position.set(x, lawnHeight(x, z) - 0.6, z);
    church.rotation.y = Math.atan2(-x, -z) + 0.5;
    church.name = 'suburb_church';
    this.group.add(church);
    modelLoader.swapIn(church, ASSETS.props.church_spire, (m) => {
      m.scale.setScalar(1.3);
      m.traverse((o) => { o.castShadow = false; });
    });
  }

  private buildWindowTarget() {
    const h = this.windowHouse;
    const g = this.windowHouseGroup;
    g.name = 'suburb_window_house';
    g.position.set(h.x, lawnHeight(h.x, h.z) - 0.25, h.z);
    g.rotation.y = h.yaw;
    g.scale.setScalar(h.scale);
    this.group.add(g);
    modelLoader.swapIn(g, ASSETS.props.suburb_townhouse, (m) => m.traverse((o) => { o.castShadow = false; }));

    // Warm window light that flares when the glass breaks (front face, upper floor).
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.3, 1.4),
      new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })
    );
    glow.position.set(-0.2, 6.0, TOWNHOUSE_SIZE.d / 2 + 0.08);
    g.add(glow);
    this.windowGlow = glow;

    this.specialTargets.push({
      id: 'special-window', kind: 'window', name: '🪟 Upstairs Window', radius: 2.6,
      getPosition: () => this.windowWorld(),
      hit: () => {
        if (this.windowTimer > 0) return 0;
        this.windowTimer = 2.2;
        sound.playCeramicShieldDeflect();
        sound.playImpact(0.3);
        const at = this.windowWorld();
        const out = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), h.yaw);
        this.burst.emit(at, { count: 40, color: 0xdff4ff, color2: 0x9fd3f0, speed: 7, direction: out.add(new THREE.Vector3(0, 0.6, 0)), spread: 0.7, life: 1.8, size: 0.4 });
        return 350;
      },
      bonusSheet: true,
      banner: { title: '🪟 WINDOW SMASH!', sub: 'Paper beats glass. The neighbours disagree.' }
    });
  }

  private windowWorld(): THREE.Vector3 {
    this.windowHouseGroup.updateMatrixWorld();
    return this.windowGlow ? this.windowGlow.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(WINDOW_HOUSE.x, 6, WINDOW_HOUSE.z);
  }

  public update(delta: number) {
    if (this.windowTimer > 0) {
      this.windowTimer -= delta;
      const t = Math.max(0, this.windowTimer) / 2.2;
      const m = this.windowGlow.material as THREE.MeshBasicMaterial;
      m.opacity = t > 0.85 ? 1 : t * 0.9 * (0.75 + Math.random() * 0.25);
      // Short shake of the whole house right after the hit.
      const shake = Math.max(0, t - 0.7) * 0.12;
      this.windowHouseGroup.rotation.z = Math.sin(this.windowTimer * 60) * shake;
      if (this.windowTimer <= 0) {
        m.opacity = 0;
        this.windowHouseGroup.rotation.z = 0;
      }
    }
  }
}
