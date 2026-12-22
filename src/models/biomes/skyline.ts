import * as THREE from 'three';
import { createStylizedMaterial } from '../../materials';
import { sound } from '../../sound';
import { billboardTexture, facadeTexture, gravelTexture } from '../../textures';
import { buildInstancedCity, buildMistSea, type CityBlock, type MistSea } from './cityscape';
import { PropBurst } from './burst';
import { makeGlow } from './props';
import { ASSETS, instanceAll, modelLoader } from '../../assetLoader';
import { buildHorizon } from '../horizon';
import type { Biome, SpecialTarget } from './types';

interface KitTower {
  x: number;
  z: number;
  s: number;
  floors: number;
  crown: boolean;
  /** World Y of the kit stack's roof and of its foot (where the plain shaft ends). */
  top: number;
  base: number;
  /** Mid-band row index, -1 for the towers beside our roof. */
  row: number;
}

/**
 * Level 2 — Skyline Express. The folding table stands on a downtown rooftop at
 * golden hour. Towers glow, the wind is strong and gusty, and a parody blimp and
 * billboard double as bonus targets.
 */
export class SkylineBiome implements Biome {
  public group = new THREE.Group();
  public specialTargets: SpecialTarget[] = [];

  private beacons: THREE.Sprite[] = [];
  private blimp!: THREE.Group;
  private blimpDir = 1;
  private blimpHitTimer = 0;
  private billboard!: THREE.Group;
  private billboardScreen!: THREE.MeshStandardMaterial;
  private billboardHitTimer = 0;
  private flamingo!: THREE.Group;
  private flamingoHitTimer = 0;
  private time = 0;

  // GIMME-90: cloud sea, hit debris and reactive rooftop props.
  private mistSea!: MistSea;
  private burst = new PropBurst();
  private waterTank!: THREE.Group;
  private waterTankTimer = 0;
  /** Billboard tip-over spring (rotation.x around its feet). */
  private billboardTip = 0;
  private billboardTipVel = 0;

  constructor() {
    this.group.add(this.burst.mesh);
    this.buildRooftop();
    this.buildCity();
    this.buildBillboard();
    this.buildBlimp();
    this.buildFlamingoPool();

    this.specialTargets = [
      {
        id: 'special-billboard', kind: 'billboard', name: '📺 iFold Billboard', radius: 3.4,
        getPosition: () => this.billboard.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 2.2, 0)),
        hit: () => {
          if (this.billboardHitTimer > 0) return 0;
          this.billboardHitTimer = 2.4;
          // Kick it backwards; the spring in update() rocks it back upright.
          this.billboardTipVel = -3.4;
          sound.playAppleErrorAlert();
          sound.playImpact(0.5);
          this.burst.emit(this.billboard.localToWorld(new THREE.Vector3(0, 6.2, 0.6)), {
            count: 32, color: 0xfff3b0, color2: 0xffa040, speed: 7, spread: 0.8, gravity: 9, life: 0.9, size: 0.14
          });
          return 400;
        },
        bonusSheet: true,
        banner: { title: '📺 AD BLOCKED!', sub: 'You folded right through the marketing.' }
      },
      {
        id: 'special-blimp', kind: 'blimp', name: '🎈 Foldtality Blimp', radius: 7.5,
        getPosition: () => this.blimp.position.clone(),
        hit: () => {
          if (this.blimpHitTimer > 0) return 0;
          this.blimpHitTimer = 3.0;
          sound.playPlaneCrash();
          return 800;
        },
        bonusSheet: true,
        banner: { title: '🎈 BLIMP POPPED!', sub: 'Goodyear is not going to like this.' }
      },
      {
        id: 'special-flamingo', kind: 'flamingo', name: '🦩 Pool Flamingo', radius: 1.6,
        getPosition: () => this.flamingo.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.8, 0)),
        hit: () => {
          if (this.flamingoHitTimer > 0) return 0;
          this.flamingoHitTimer = 1.6;
          sound.playHonk(1.6);
          return 300;
        },
        bonusSheet: true,
        banner: { title: '🦩 FLAMIN-GO!', sub: 'Pool party crashed. Literally.' }
      },
      {
        id: 'special-water-tank', kind: 'water_tank', name: '💧 Rooftop Water Tower', radius: 3.2,
        getPosition: () => this.waterTank.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 5, 0)),
        hit: () => {
          if (this.waterTankTimer > 0) return 0;
          this.waterTankTimer = 1.8;
          sound.playImpact(0.7);
          sound.playGroundImpact();
          return 350;
        },
        bonusSheet: true,
        banner: { title: '💧 TANK BUSTER!', sub: 'Free rooftop shower. Bring a towel.' }
      }
    ];
  }

  private buildRooftop() {
    const gravel = gravelTexture();
    const roofMat = createStylizedMaterial({ color: 0x8c8794, map: gravel });
    const roof = new THREE.Mesh(new THREE.BoxGeometry(36, 0.4, 32), roofMat);
    roof.position.set(0, -0.2, -4);
    roof.receiveShadow = true;
    this.group.add(roof);

    // Concrete parapet around the roof edge.
    const parapetMat = createStylizedMaterial({ color: 0xc9b9a8 });
    const walls: [number, number, number, number][] = [
      [0, -20, 36, 0.5],
      [0, 12, 36, 0.5],
      [-18, -4, 0.5, 32],
      [18, -4, 0.5, 32]
    ];
    const wallMeshes: THREE.Object3D[] = [];
    for (const [x, z, w, d] of walls) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, d), parapetMat);
      wall.position.set(x, 0.55, z);
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.group.add(wall);
      wallMeshes.push(wall);
    }
    // fal.ai parapet segment (4.0 × 2.2 × 1.25 m) instanced around the roof edge at 55 %,
    // so the wall stays about 1.2 m high and the view over the city stays open.
    modelLoader.loadShared(ASSETS.props.rooftop_parapet).then((seg) => {
      const scale = 0.55;
      const len = 3.98 * scale;
      const transforms: THREE.Matrix4[] = [];
      const side = (x0: number, z0: number, x1: number, z1: number) => {
        const dx = x1 - x0;
        const dz = z1 - z0;
        const total = Math.hypot(dx, dz);
        const n = Math.ceil(total / len);
        const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(dz, dx));
        const sx = total / (n * len);
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) / n;
          transforms.push(new THREE.Matrix4().compose(
            new THREE.Vector3(x0 + dx * t, 0, z0 + dz * t), rot, new THREE.Vector3(scale * sx, scale, scale)
          ));
        }
      };
      side(-18, -20, 18, -20);
      side(18, 12, -18, 12);
      side(-18, 12, -18, -20);
      side(18, -20, 18, 12);
      const parapet = instanceAll(seg, transforms);
      parapet.name = 'rooftop_parapet_ring';
      wallMeshes.forEach((w) => w.removeFromParent());
      this.group.add(parapet);
    }).catch(() => undefined);

    // The building we stand on, dropping to the street far below.
    const facade = facadeTexture(3, 0.35).clone();
    facade.repeat.set(5, 14);
    facade.needsUpdate = true;
    const towerMat = createStylizedMaterial({ color: 0xffffff, map: facade, emissive: 0xffffff, emissiveMap: facade, emissiveIntensity: 0.55 });
    const ourTower = new THREE.Mesh(new THREE.BoxGeometry(36, 90, 32), towerMat);
    ourTower.position.set(0, -45.4, -4);
    this.group.add(ourTower);

    // Water tower (classic NYC rooftop silhouette).
    const wt = new THREE.Group();
    const woodMat = createStylizedMaterial({ color: 0x8a5a3c });
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 3.2, 14), woodMat);
    tank.position.y = 4.6;
    tank.castShadow = true;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.0, 1.4, 14), createStylizedMaterial({ color: 0x4a3a34 }));
    cap.position.y = 6.9;
    wt.add(tank, cap);
    const legMat = createStylizedMaterial({ color: 0x2d2a33 });
    for (const [lx, lz] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3, 0.18), legMat);
      leg.position.set(lx, 1.5, lz);
      wt.add(leg);
    }
    for (let i = 0; i < 3; i++) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(1.82, 0.05, 4, 20), legMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = 3.4 + i * 1.1;
      wt.add(band);
    }
    wt.position.set(-11, 0, -13);
    this.group.add(wt);
    this.waterTank = wt;
    modelLoader.swapIn(wt, ASSETS.props.rooftop_water_tank, (tank) => {
      tank.scale.setScalar(1.5);
    }, [...wt.children]);

    // AC units and vents.
    const acMat = createStylizedMaterial({ color: 0xb8bcc8 });
    const fanMat = createStylizedMaterial({ color: 0x3a3e4a });
    [[6, -6], [8.5, -6], [-4, 6], [12, 4]].forEach(([x, z], i) => {
      const unit = new THREE.Group();
      unit.position.set(x, 0, z);
      const ac = new THREE.Mesh(new THREE.BoxGeometry(2, 1.2, 1.6), acMat);
      ac.position.y = 0.6;
      ac.castShadow = true;
      const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.05, 12), fanMat);
      fan.position.y = 1.23;
      unit.add(ac, fan);
      this.group.add(unit);
      modelLoader.swapIn(unit, ASSETS.props.rooftop_ac_unit, (m) => {
        m.scale.setScalar(1.25);
        m.rotation.y = i * 1.3;
      }, [ac, fan]);
    });

    // Radio mast with blinking aviation beacons.
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.18, 12, 6), legMat);
    mast.position.set(14, 6, -16);
    this.group.add(mast);
    for (const y of [6, 12]) {
      const b = makeGlow(0xff3030, 1.6);
      b.position.set(14, y, -16);
      this.group.add(b);
      this.beacons.push(b);
    }

    // String lights over the terrace (warm bulbs that bloom).
    const bulbGeo = new THREE.SphereGeometry(0.045, 6, 4);
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const x = -7 + t * 14;
      const y = 3.4 - Math.sin(t * Math.PI) * 0.7;
      const bulb = new THREE.Mesh(bulbGeo, bulbMat);
      bulb.position.set(x, y, -2.2);
      this.group.add(bulb);
    }
    for (const x of [-7, 7]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.5, 6), legMat);
      pole.position.set(x, 1.75, -2.2);
      this.group.add(pole);
    }
  }

  private buildCity() {
    let seed = 42;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const blocks: CityBlock[] = [];
    const spires: THREE.Matrix4[] = [];
    const place = (x: number, z: number, w: number, d: number, top: number) => {
      blocks.push({ x, z, w, d, bottom: -90, top });
      if (rnd() > 0.55) {
        const h = 8 + rnd() * 10;
        spires.push(new THREE.Matrix4().compose(new THREE.Vector3(x, top + h / 2, z), new THREE.Quaternion(), new THREE.Vector3(1, h, 1)));
        const glow = makeGlow(0xff4040, 2.2);
        glow.position.set(x, top + h, z);
        this.group.add(glow);
        this.beacons.push(glow);
      }
    };

    // Far skyline wall in front of the player (keeps the sky lane above clear). Widths start at
    // the 17 m spacing, so neighbouring towers overlap instead of leaving slits of sky.
    for (let i = 0; i < 26; i++) {
      const x = -220 + i * 17 + rnd() * 6;
      const z = -120 - rnd() * 120;
      place(x, z, 17 + rnd() * 9, 12 + rnd() * 12, -10 + rnd() * 70);
    }
    // Flanking towers left and right of the roof.
    for (let i = 0; i < 18; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (36 + rnd() * 80);
      const z = 30 - rnd() * 120;
      place(x, z, 10 + rnd() * 12, 10 + rnd() * 12, -20 + rnd() * 50);
    }

    // Kit towers next to the roof and in the mid band; their plain shafts join the city blocks.
    const kit = this.planKitTowers(rnd);
    for (const t of kit) {
      blocks.push({ x: t.x, z: t.z, w: 6 * t.s, d: 6 * t.s, bottom: -90, top: t.base });
    }
    this.group.add(buildInstancedCity(blocks, rnd));

    const spireMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.15, 0.4, 1, 6),
      createStylizedMaterial({ color: 0x3a3448 }),
      spires.length
    );
    spires.forEach((m, i) => spireMesh.setMatrixAt(i, m));
    spireMesh.name = 'city_spires';
    spireMesh.computeBoundingSphere();
    this.group.add(spireMesh);

    this.buildKitTowers(kit, rnd);
    this.buildSkywalks(kit);

    // Cloud sea between the towers hides the 90 m drop to the street.
    this.mistSea = buildMistSea(-35, 0xe9967a);
    this.group.add(this.mistSea.group);

    // Distant city silhouettes dissolving into the golden-hour haze hide the street's edge.
    this.group.add(buildHorizon({
      style: 'city',
      baseY: -90,
      mistColor: 0xe9967a,
      mistHeight: 70,
      layers: [
        { radius: 270, height: 140, color: 0x8a5a78, seed: 5 },
        { radius: 330, height: 175, color: 0xb07888, seed: 8 }
      ]
    }));

    // Street grid far below.
    const street = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), createStylizedMaterial({ color: 0x2a2433 }));
    street.rotation.x = -Math.PI / 2;
    street.position.y = -90;
    this.group.add(street);
  }

  /**
   * Kit tower layout: 8 mid-rise towers beside our roof plus a staggered mid band
   * (z -45…-110) that closes the canyon in front of the player. Roof heights run from
   * 15 m below to 10 m above our roof; towers in the central sky lane stay low.
   */
  private planKitTowers(rnd: () => number): KitTower[] {
    const towers: KitTower[] = [];
    const heights = { base: 4.2, floor: 3.2, roof: 1 };
    const add = (x: number, z: number, s: number, top: number, row: number) => {
      const floors = 1 + Math.floor(rnd() * 3);
      const kitHeight = (heights.base + floors * heights.floor + heights.roof) * s;
      towers.push({ x, z, s, floors, crown: rnd() > 0.6, top, base: top - kitHeight, row });
    };
    for (let i = 0; i < 8; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      add(side * (30 + (i >> 1) * 13 + rnd() * 3), -6 - rnd() * 34, 1.6 + rnd() * 0.5, -2 - rnd() * 6, -1);
    }
    const rows = [-50, -64, -78, -92, -106];
    rows.forEach((z0, row) => {
      for (let x0 = -70; x0 <= 70; x0 += 14) {
        if (rnd() < 0.36) continue;
        const x = x0 + (row % 2) * 7 + (rnd() - 0.5) * 3;
        const lane = Math.abs(x) < 24;
        // Rear rows may rise higher; the central lane stays below the throw line.
        const top = lane ? -11 + rnd() * 8 : -9 + rnd() * (14 + row * 1.5);
        add(x, z0 + (rnd() - 0.5) * 4, 1.6 + rnd() * 0.4, Math.min(10, top), row);
      }
    });
    return towers;
  }

  /**
   * Kit towers stacked from the bpy skyline kit (base → floors → roof → optional crown), one
   * InstancedMesh per kit mesh, plus instanced rooftop props, antennas and string lights.
   */
  private buildKitTowers(spots: KitTower[], rnd: () => number) {
    const heights = { base: 4.2, floor: 3.2, roof: 1 };
    const up = new THREE.Vector3(0, 1, 0);
    const tanks: THREE.Matrix4[] = [];
    const acs: THREE.Matrix4[] = [];
    const masts: THREE.Matrix4[] = [];
    const bulbs: THREE.Matrix4[] = [];
    for (const t of spots) {
      if (t.row < 0 || t.crown) continue;
      const r = 2 * t.s;
      const yaw = new THREE.Quaternion().setFromAxisAngle(up, rnd() * Math.PI * 2);
      const roll = rnd();
      if (roll < 0.4) {
        tanks.push(new THREE.Matrix4().compose(new THREE.Vector3(t.x + (rnd() - 0.5) * r, t.top, t.z + (rnd() - 0.5) * r), yaw, new THREE.Vector3().setScalar(0.65 + rnd() * 0.2)));
      }
      for (let k = 0; k < 2; k++) {
        if (rnd() < 0.4) continue;
        acs.push(new THREE.Matrix4().compose(new THREE.Vector3(t.x + (rnd() - 0.5) * r * 1.6, t.top, t.z + (rnd() - 0.5) * r * 1.6), yaw, new THREE.Vector3().setScalar(1.2)));
      }
      if (roll > 0.62) {
        // Antenna with a blinking beacon.
        const h = 5 + rnd() * 6;
        const p = new THREE.Vector3(t.x + r * 0.6, t.top + h / 2, t.z - r * 0.6);
        masts.push(new THREE.Matrix4().compose(p, new THREE.Quaternion(), new THREE.Vector3(1, h, 1)));
        const glow = makeGlow(0xff3030, 1.8);
        glow.position.set(p.x, t.top + h, p.z);
        this.group.add(glow);
        this.beacons.push(glow);
      } else if (roll > 0.42) {
        // String lights across the roof terrace.
        const a = new THREE.Vector3(t.x - r, t.top + 2.4, t.z + (rnd() - 0.5) * r);
        const b = new THREE.Vector3(t.x + r, t.top + 2.4, t.z + (rnd() - 0.5) * r);
        for (let k = 0; k <= 10; k++) {
          const q = a.clone().lerp(b, k / 10);
          q.y -= Math.sin((k / 10) * Math.PI) * 0.6;
          bulbs.push(new THREE.Matrix4().makeTranslation(q.x, q.y, q.z));
        }
      }
    }
    const mastMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.16, 1, 5), createStylizedMaterial({ color: 0x2d2a33 }), Math.max(1, masts.length));
    masts.forEach((m, i) => mastMesh.setMatrixAt(i, m));
    mastMesh.count = masts.length;
    mastMesh.name = 'kit_tower_antennas';
    mastMesh.computeBoundingSphere();
    this.group.add(mastMesh);
    const bulbMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }), Math.max(1, bulbs.length));
    bulbs.forEach((m, i) => bulbMesh.setMatrixAt(i, m));
    bulbMesh.count = bulbs.length;
    bulbMesh.name = 'kit_tower_string_lights';
    bulbMesh.computeBoundingSphere();
    this.group.add(bulbMesh);

    const props: [string, THREE.Matrix4[]][] = [[ASSETS.props.rooftop_water_tank, tanks], [ASSETS.props.rooftop_ac_unit, acs]];
    for (const [url, list] of props) {
      if (!list.length) continue;
      modelLoader.loadShared(url).then((m) => {
        const inst = instanceAll(m, list);
        inst.name = `kit_tower_${url.split('/').pop()!.replace('.glb', '')}`;
        this.group.add(inst);
      }).catch(() => undefined);
    }

    modelLoader.loadShared(ASSETS.skylineKit).then((kit) => {
      const mod = (name: string) => {
        const m = kit.getObjectByName(name)!.clone();
        m.position.set(0, 0, 0);
        return m;
      };
      const place: Record<string, THREE.Matrix4[]> = { facade_base: [], facade_floor: [], facade_roof: [], facade_crown: [] };
      const q = new THREE.Quaternion();
      for (const t of spots) {
        let y = t.base;
        const scale = new THREE.Vector3(t.s, t.s, t.s);
        // Windows face the roof we stand on.
        q.setFromAxisAngle(up, t.row >= 0 ? 0 : t.x < 0 ? Math.PI / 2 : -Math.PI / 2);
        const at = (name: string, h: number) => {
          place[name].push(new THREE.Matrix4().compose(new THREE.Vector3(t.x, y, t.z), q, scale));
          y += h * t.s;
        };
        at('facade_base', heights.base);
        for (let f = 0; f < t.floors; f++) at('facade_floor', heights.floor);
        at('facade_roof', heights.roof);
        if (t.crown) at('facade_crown', 0);
      }
      for (const [name, list] of Object.entries(place)) {
        if (list.length) this.group.add(instanceAll(mod(name), list));
      }
    }).catch(() => undefined);
  }

  /** Glass skywalks between a few neighbouring mid-band towers. */
  private buildSkywalks(spots: KitTower[]) {
    const mat = createStylizedMaterial({ color: 0xd8c3cf, emissive: 0xffc890, emissiveIntensity: 0.35 });
    const railMat = createStylizedMaterial({ color: 0x3a3448 });
    const band = spots.filter((t) => t.row >= 0 && Math.abs(t.x) > 22);
    let built = 0;
    for (let i = 0; i < band.length && built < 3; i++) {
      const a = band[i];
      const b = band.find((o) => o !== a && o.row === a.row && o.x > a.x && o.x - a.x < 18);
      if (!b || Math.sign(a.x) !== Math.sign(b.x)) continue;
      const y = Math.min(a.top, b.top) - 6;
      const len = b.x - a.x;
      const walk = new THREE.Group();
      walk.position.set((a.x + b.x) / 2, y, (a.z + b.z) / 2);
      walk.rotation.y = -Math.atan2(b.z - a.z, len);
      const tube = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(len, b.z - a.z), 2.4, 3.2), mat);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(len, b.z - a.z), 0.3, 3.6), railMat);
      roof.position.y = 1.35;
      walk.add(tube, roof);
      walk.name = `skywalk_${built}`;
      this.group.add(walk);
      built++;
    }
  }

  private buildBillboard() {
    const g = new THREE.Group();
    const frameMat = createStylizedMaterial({ color: 0x24222c });
    for (const x of [-2.6, 2.6]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.4, 0.2), frameMat);
      post.position.set(x, 1.2, 0);
      g.add(post);
    }
    const tex = billboardTexture(['iFold', 'Thin. Different. Folded.', 'NOW 0.1 mm × 2ⁿ'], '#f5f5f7', '#111111', '#ff2d55');
    this.billboardScreen = createStylizedMaterial({ color: 0xffffff, map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.22 });
    const screen = new THREE.Mesh(new THREE.BoxGeometry(6.4, 3.4, 0.25), [frameMat, frameMat, frameMat, frameMat, this.billboardScreen, frameMat]);
    screen.position.y = 4.1;
    screen.castShadow = true;
    g.add(screen);
    g.position.set(9.5, 0, -15);
    // Yaw first, then tip around its own feet (rotation.x) when hit.
    g.rotation.order = 'YXZ';
    g.rotation.y = -0.35;
    this.billboard = g;
    this.group.add(g);
    // fal.ai billboard (8 × 7.6 m) carries the structure; the iFold ad stays a canvas
    // panel mounted on its face so the hit flicker still works.
    const placeholder = g.children.filter((c) => c !== screen);
    modelLoader.swapIn(g, ASSETS.props.billboard, (board) => {
      board.scale.setScalar(0.85);
      screen.position.set(0, 4.45, 0.75);
      screen.scale.set(0.95, 1.0, 0.4);
    }, placeholder);
  }

  private buildBlimp() {
    const g = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), createStylizedMaterial({ color: 0xe8e4f0 }));
    hull.scale.set(7.5, 2.6, 2.6);
    g.add(hull);
    const stripe = new THREE.Mesh(new THREE.SphereGeometry(1.01, 24, 16, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.1), createStylizedMaterial({ color: 0xff2d55 }));
    stripe.scale.set(7.5, 2.6, 2.6);
    g.add(stripe);
    const finMat = createStylizedMaterial({ color: 0x2b3f86 });
    for (const r of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.1, 1.6), finMat);
      fin.position.set(-6.6, 0, 0);
      fin.rotation.x = r;
      fin.translateZ(1.2);
      g.add(fin);
    }
    const gondola = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.8, 0.9), finMat);
    gondola.position.set(0.5, -2.8, 0);
    g.add(gondola);
    const label = billboardTexture(['FOLDTALITY', 'AIR', ''], '#e8e4f0', '#2b3f86', '#e8e4f0');
    const side = new THREE.Mesh(new THREE.PlaneGeometry(7, 2.2), new THREE.MeshBasicMaterial({ map: label, transparent: true }));
    side.position.set(0, 0.2, 2.62);
    g.add(side);
    g.position.set(-40, 32, -78);
    this.blimp = g;
    this.group.add(g);
    // fal.ai blimp (40 m long, nose +Z): turned so the nose leads along +X, centred on the hull.
    modelLoader.swapIn(g, ASSETS.props.blimp, (blimp) => {
      const s = 0.45;
      blimp.scale.setScalar(s);
      blimp.rotation.y = Math.PI / 2;
      blimp.position.y = -14.7 * s * 0.55;
    }, [...g.children]);
  }

  private buildFlamingoPool() {
    const pool = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 0.6, 24), createStylizedMaterial({ color: 0xf4f0e8 }));
    rim.position.y = 0.3;
    const water = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.35, 0.05, 24), createStylizedMaterial({ color: 0x3ad1e8, emissive: 0x0a5a6a, emissiveIntensity: 0.6 }));
    water.position.y = 0.6;
    pool.add(rim, water);

    const fl = new THREE.Group();
    const pink = createStylizedMaterial({ color: 0xff7ab8 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.28, 8, 16), pink);
    ring.rotation.x = Math.PI / 2;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 1.2, 6), pink);
    neck.position.set(0.6, 0.6, 0);
    neck.rotation.z = -0.3;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), pink);
    head.position.set(0.78, 1.22, 0);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.3, 6), createStylizedMaterial({ color: 0x222222 }));
    beak.position.set(0.98, 1.16, 0);
    beak.rotation.z = -Math.PI / 2;
    fl.add(ring, neck, head, beak);
    fl.position.y = 0.72;
    pool.add(fl);
    this.flamingo = fl;

    pool.position.set(-7, 0, -8);
    this.group.add(pool);
  }

  public update(delta: number) {
    this.time += delta;
    this.burst.update(delta);
    this.mistSea?.update(delta);

    // Water tower: wobble on its legs and spray from a burst seam.
    if (this.waterTankTimer > 0) {
      this.waterTankTimer -= delta;
      const t = Math.max(0, this.waterTankTimer) / 1.8;
      this.waterTank.rotation.z = Math.sin(this.time * 26) * 0.07 * t;
      this.waterTank.rotation.x = Math.cos(this.time * 21) * 0.04 * t;
      if (t > 0.15) {
        const seam = this.waterTank.position.clone().add(new THREE.Vector3(1.9, 5.2, 1.2));
        this.burst.emit(seam, { count: 4, color: 0x8fd6ff, color2: 0xeaf8ff, speed: 7, direction: new THREE.Vector3(1, 0.5, 0.7), spread: 0.22, gravity: 11, life: 1.1, size: 0.22 });
      }
      if (this.waterTankTimer <= 0) this.waterTank.rotation.set(0, 0, 0);
    }

    // Billboard tip-over: damped spring back to upright.
    if (this.billboardTip !== 0 || this.billboardTipVel !== 0) {
      this.billboardTipVel += (-38 * this.billboardTip - 3.2 * this.billboardTipVel) * delta;
      this.billboardTip = Math.max(-0.6, this.billboardTip + this.billboardTipVel * delta);
      if (Math.abs(this.billboardTip) < 0.002 && Math.abs(this.billboardTipVel) < 0.01) {
        this.billboardTip = 0;
        this.billboardTipVel = 0;
      }
      this.billboard.rotation.x = this.billboardTip;
    }
    const blink = Math.sin(this.time * 4) > 0.2;
    this.beacons.forEach((b, i) => {
      (b.material as THREE.SpriteMaterial).opacity = blink !== (i % 2 === 0) ? 1 : 0.15;
    });

    // Blimp patrol.
    this.blimp.position.x += this.blimpDir * 3.2 * delta;
    if (this.blimp.position.x > 55) this.blimpDir = -1;
    if (this.blimp.position.x < -55) this.blimpDir = 1;
    this.blimp.rotation.y = this.blimpDir > 0 ? 0 : Math.PI;
    if (this.blimpHitTimer > 0) {
      this.blimpHitTimer -= delta;
      this.blimp.rotation.z = Math.sin(this.time * 30) * 0.12 * this.blimpHitTimer;
      this.blimp.position.y = 32 - (3.0 - this.blimpHitTimer) * 0.8 + Math.sin(this.time * 14) * 0.3;
      if (this.blimpHitTimer <= 0) {
        this.blimp.rotation.z = 0;
        this.blimp.position.y = 32;
      }
    } else {
      this.blimp.position.y = 32 + Math.sin(this.time * 0.6) * 0.8;
    }

    // Billboard short-circuit flicker.
    if (this.billboardHitTimer > 0) {
      this.billboardHitTimer -= delta;
      this.billboardScreen.emissiveIntensity = Math.random() > 0.5 ? 1.6 : 0.05;
      this.billboard.rotation.z = Math.sin(this.time * 40) * 0.03 * this.billboardHitTimer;
      if (this.billboardHitTimer <= 0) {
        this.billboardScreen.emissiveIntensity = 0.22;
        this.billboard.rotation.z = 0;
      }
    }

    // Flamingo bobbing / launch.
    if (this.flamingoHitTimer > 0) {
      this.flamingoHitTimer -= delta;
      const p = 1 - this.flamingoHitTimer / 1.6;
      this.flamingo.position.y = 0.72 + Math.sin(p * Math.PI) * 3.2;
      this.flamingo.rotation.y += delta * 14;
      if (this.flamingoHitTimer <= 0) this.flamingo.position.y = 0.72;
    } else {
      this.flamingo.position.y = 0.72 + Math.sin(this.time * 1.8) * 0.05;
      this.flamingo.rotation.y += delta * 0.2;
    }
  }
}
