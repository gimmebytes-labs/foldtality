import * as THREE from 'three';
import { createStylizedMaterial } from '../../materials';
import { sound } from '../../sound';
import { billboardTexture, facadeTexture, gravelTexture } from '../../textures';
import { makeGlow } from './props';
import type { Biome, SpecialTarget } from './types';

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

  constructor() {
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
          sound.playAppleErrorAlert();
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
    for (const [x, z, w, d] of walls) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, d), parapetMat);
      wall.position.set(x, 0.55, z);
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.group.add(wall);
    }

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

    // AC units and vents.
    const acMat = createStylizedMaterial({ color: 0xb8bcc8 });
    const fanMat = createStylizedMaterial({ color: 0x3a3e4a });
    for (const [x, z] of [[6, -6], [8.5, -6], [-4, 6], [12, 4]]) {
      const ac = new THREE.Mesh(new THREE.BoxGeometry(2, 1.2, 1.6), acMat);
      ac.position.set(x, 0.6, z);
      ac.castShadow = true;
      const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.05, 12), fanMat);
      fan.position.set(x, 1.23, z);
      this.group.add(ac, fan);
    }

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
    const variants = [0, 1, 2, 3].map((i) => facadeTexture(10 + i, 0.25 + i * 0.12));
    const roofMat = createStylizedMaterial({ color: 0x3a3448 });

    const place = (x: number, z: number, w: number, d: number, top: number) => {
      const h = top + 90;
      const tex = variants[Math.floor(rnd() * variants.length)].clone();
      tex.repeat.set(Math.max(1, Math.round(w / 6)), Math.max(2, Math.round(h / 8)));
      tex.needsUpdate = true;
      const mat = createStylizedMaterial({ color: 0xffffff, map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.85 });
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      b.position.set(x, -90 + h / 2, z);
      this.group.add(b);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(w * 1.02, 0.8, d * 1.02), roofMat);
      cap.position.set(x, top + 0.4, z);
      this.group.add(cap);
      if (rnd() > 0.55) {
        const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.4, 8 + rnd() * 10, 6), roofMat);
        spire.position.set(x, top + 5, z);
        this.group.add(spire);
        const glow = makeGlow(0xff4040, 2.2);
        glow.position.set(x, top + 10, z);
        this.group.add(glow);
        this.beacons.push(glow);
      }
    };

    // Far skyline wall in front of the player (keeps the sky lane above clear).
    for (let i = 0; i < 26; i++) {
      const x = -220 + i * 17 + rnd() * 6;
      const z = -120 - rnd() * 120;
      place(x, z, 10 + rnd() * 14, 10 + rnd() * 14, -10 + rnd() * 70);
    }
    // Flanking towers left and right of the roof.
    for (let i = 0; i < 18; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (36 + rnd() * 80);
      const z = 30 - rnd() * 120;
      place(x, z, 10 + rnd() * 12, 10 + rnd() * 12, -20 + rnd() * 50);
    }

    // Street grid far below.
    const street = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), createStylizedMaterial({ color: 0x2a2433 }));
    street.rotation.x = -Math.PI / 2;
    street.position.y = -90;
    this.group.add(street);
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
    g.rotation.y = -0.35;
    this.billboard = g;
    this.group.add(g);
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
