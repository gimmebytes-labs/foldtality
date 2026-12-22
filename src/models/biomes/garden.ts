import * as THREE from 'three';
import { sound } from '../../sound';
import { createStylizedMaterial, GOOSE_PALETTE } from '../../materials';
import { modelLoader } from '../../assetLoader';
import { grassTexture } from '../../textures';
import type { Biome, SpecialTarget } from './types';

interface OrigamiSheep {
  group: THREE.Group;
  headGroup?: THREE.Group;
  legs?: THREE.Mesh[];
  state: 'grazing' | 'fainting' | 'down' | 'recovering';
  timer: number;
  baseY: number;
  baseRotY: number;
  chewPhase: number;
}

/** Level 1: English back garden with the neighbor's house, car, cat, grill and fainting sheep. */
export class GardenBiome implements Biome {
  public group = new THREE.Group();
  public specialTargets: SpecialTarget[] = [];

  // Sneaky Neighbor Cat (Level 1)
  private catGroup: THREE.Group | null = null;
  private catTail: THREE.Mesh | null = null;
  private catDirection: number = 1;
  private catState: 'stalking' | 'startled' = 'stalking';
  private catStartledTimer: number = 0;
  public catHitCount: number = 0;

  // Neighbor BBQ Grill (Level 1)
  private grillGroup: THREE.Group | null = null;
  private grillLid: THREE.Mesh | null = null;
  private grillFlame: THREE.Mesh | null = null;
  private grillSmokePuffs: THREE.Mesh[] = [];
  private grillHitTimer: number = 0;
  public grillHitCount: number = 0;

  // Neighbor House & Car (Level 1)
  private neighborCarGroup: THREE.Group | null = null;
  private carBlinkers: THREE.Mesh[] = [];
  public carAlarmActive: boolean = false;
  private carAlarmTimer: number = 0;
  private damagedFencePosts: THREE.Mesh[] = [];

  // Fainting Sheep flock (Level 1)
  private sheepFlock: OrigamiSheep[] = [];
  private sheepBaaTimer: number = 4.0;

  constructor() {
    this.buildGround();
    this.buildNeighborProperty();
    this.buildSheepPasture();
    this.buildSneakyCat();
    this.buildNeighborGrill();
    this.buildGardenTargets();
  }

  private buildGround() {
    // 1. Soft rolling green grass terrain in warm Goose Game lawn green
    const groundGeo = new THREE.PlaneGeometry(300, 300, 24, 24);
    groundGeo.rotateX(-Math.PI / 2);
    const pos = groundGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const distFromCenter = Math.sqrt(x * x + z * z);
      const y = Math.sin(x * 0.05) * Math.cos(z * 0.05) * 0.4 + (distFromCenter > 45 ? (distFromCenter - 45) * 0.05 : 0);
      pos.setY(i, y);
    }
    groundGeo.computeVertexNormals();

    const grassMat = createStylizedMaterial({
      color: GOOSE_PALETTE.grass,
      map: grassTexture()
    });
    const ground = new THREE.Mesh(groundGeo, grassMat);
    ground.receiveShadow = true;
    this.group.add(ground);

    // 3. Low-Poly Trees in the background
    const treePositions = [
      [-36, 0, -26],
      [28, 0, -28],
      [-28, 0, 15],
      [32, 0, 18],
      [-36, 0, -10],
      [38, 0, -5],
      [-10, 0, 35],
      [12, 0, 32]
    ];
    treePositions.forEach(([tx, ty, tz], idx) => {
      this.createTree(tx, ty, tz, idx);
    });

    // 4. White Picket Fence in distance separating gardens
    this.createFence(-18, -12, 36);

    // 5. Flowers & Daisies scattered around lawn
    this.createDaisies();
  }

  // Neighbor house, garage driveway, red car with blinkers and wobbly fence
    // Neighbor house, garage driveway, stylized sedan with blinkers
  private buildNeighborProperty() {
    const houseGroup = new THREE.Group();
    houseGroup.position.set(-25, 0, -28);

    // High-Quality Stylized Suburban Cottage
    modelLoader.load('/models/building-type-a.glb').then((house) => {
      house.scale.set(14.0, 14.0, 14.0);
      house.position.set(0, 0, 0);
      house.rotation.y = Math.PI * 0.5;
      houseGroup.add(house);
    }).catch(() => {
      const houseGeo = new THREE.BoxGeometry(16, 8, 12);
      const houseMat = createStylizedMaterial({ color: GOOSE_PALETTE.plasterWall });
      const house = new THREE.Mesh(houseGeo, houseMat);
      house.position.set(0, 4, 0);
      houseGroup.add(house);
    });

    // Driveway gravel patch
    const driveGeo = new THREE.PlaneGeometry(10, 16);
    driveGeo.rotateX(-Math.PI / 2);
    const driveMat = createStylizedMaterial({ color: 0xb4c2c9 });
    const driveway = new THREE.Mesh(driveGeo, driveMat);
    driveway.position.set(13, 0.05, 4);
    driveway.receiveShadow = true;
    houseGroup.add(driveway);

    // Neighbor's Prized Stylized Low-Poly Car
    const carGroup = new THREE.Group();
    carGroup.position.set(13, 0.05, 4);
    carGroup.rotateY(-Math.PI * 0.15);

    modelLoader.load('/models/sedan.glb').then((car) => {
      car.scale.set(2.3, 2.3, 2.3);
      car.rotation.y = Math.PI;
      carGroup.add(car);
    });

    // Hazard Blinkers for car alarm
    const blinkerGeo = new THREE.BoxGeometry(0.35, 0.2, 0.15);
    const blinkerPositions = [
      [-1.1, 0.75, 2.2],
      [1.1, 0.75, 2.2],
      [-1.1, 0.75, -2.2],
      [1.1, 0.75, -2.2]
    ];
    this.carBlinkers = [];
    blinkerPositions.forEach(([bx, by, bz]) => {
      const blinkerMat = new THREE.MeshBasicMaterial({ color: 0x332200 });
      const blinker = new THREE.Mesh(blinkerGeo, blinkerMat);
      blinker.position.set(bx, by, bz);
      carGroup.add(blinker);
      this.carBlinkers.push(blinker);
    });

    houseGroup.add(carGroup);
    this.neighborCarGroup = carGroup;
    this.group.add(houseGroup);
  }

  // Neighboring sheep pasture with fainting origami sheep
  private buildSheepPasture() {
    const pastureGroup = new THREE.Group();
    pastureGroup.position.set(17, 0, -23);

    const fenceMat = createStylizedMaterial({ color: GOOSE_PALETTE.woodFence });
    for (let i = -7.5; i <= 7.5; i += 3.0) {
      const postGeo = new THREE.BoxGeometry(0.2, 1.3, 0.2);
      const post = new THREE.Mesh(postGeo, fenceMat);
      post.position.set(i, 0.65, -6.5);
      pastureGroup.add(post);

      const postFront = new THREE.Mesh(postGeo, fenceMat);
      postFront.position.set(i, 0.65, 6.5);
      pastureGroup.add(postFront);
    }
    const railGeo = new THREE.BoxGeometry(15.5, 0.12, 0.08);
    const rail1 = new THREE.Mesh(railGeo, fenceMat);
    rail1.position.set(0, 0.9, -6.5);
    const rail2 = new THREE.Mesh(railGeo, fenceMat);
    rail2.position.set(0, 0.5, -6.5);
    pastureGroup.add(rail1, rail2);

    const sheepConfigs = [
      { x: -3.5, z: -1, rotY: 0.4 },
      { x: 0.5, z: 2.2, rotY: -1.2 },
      { x: 4.0, z: -1.5, rotY: 2.1 }
    ];

    this.sheepFlock = sheepConfigs.map((cfg) => {
      const sheepGroup = new THREE.Group();
      sheepGroup.position.set(cfg.x, 0.05, cfg.z);
      sheepGroup.rotateY(cfg.rotY);

      modelLoader.load('/models/sheep.glb').then((model) => {
        model.scale.set(0.42, 0.42, 0.42);
        model.rotation.y = Math.PI;
        model.position.y = -0.4;
        sheepGroup.add(model);
      });

      pastureGroup.add(sheepGroup);

      return {
        group: sheepGroup,
        state: 'grazing',
        timer: 0,
        baseY: 0.05,
        baseRotY: cfg.rotY,
        chewPhase: Math.random() * Math.PI * 2
      };
    });

    this.group.add(pastureGroup);
  }

  // Sneaky Cat collision & triggers
  public hitCat(): boolean {
    if (this.catState === 'startled') return false;
    this.catState = 'startled';
    this.catStartledTimer = 1.6;
    this.catHitCount++;
    sound.playCatMeow();
    return true;
  }

  public getCatWorldPosition(): THREE.Vector3 {
    if (!this.catGroup) return new THREE.Vector3(0, -999, 0);
    return this.catGroup.position.clone().add(new THREE.Vector3(0, 0.15, 0));
  }

  public getCatBoundingRadius(): number {
    return 0.85;
  }

  // Neighbor BBQ Grill collision & triggers
  public hitGrill(): boolean {
    this.grillHitTimer = 3.5;
    this.grillHitCount++;
    sound.playGrillSizzle();
    if (this.grillFlame) this.grillFlame.visible = true;
    if (this.grillLid) this.grillLid.rotation.x = -0.85;
    return true;
  }

  public getGrillWorldPosition(): THREE.Vector3 {
    if (!this.grillGroup) return new THREE.Vector3(0, -999, 0);
    return this.grillGroup.position.clone().add(new THREE.Vector3(0, 0.9, 0));
  }

  public getGrillBoundingRadius(): number {
    return 1.15;
  }

  // Neighbor Car collision accessors
  public getCarWorldPosition(): THREE.Vector3 {
    return new THREE.Vector3(-12.0, 0.85, -24.0);
  }

  public getCarBoundingRadius(): number {
    return 2.5;
  }

  // Neighbor Sheep flock collision & accessors
  public getSheepWorldPosition(index: number = 0): THREE.Vector3 {
    if (this.sheepFlock && this.sheepFlock[index]) {
      const wp = new THREE.Vector3();
      this.sheepFlock[index].group.getWorldPosition(wp);
      wp.y += 0.45;
      return wp;
    }
    return new THREE.Vector3(13.5, 0.45, -24.0);
  }

  public getSheepBoundingRadius(): number {
    return 1.4;
  }

  public hitSheep(_index: number = 0): boolean {
    this.triggerFaintingSheep();
    sound.playSheepBaa(true);
    return true;
  }

  // Build Sneaky Neighbor Cat stalking the garden fence
  private buildSneakyCat() {
    const catGroup = new THREE.Group();
    catGroup.position.set(-3.5, 0.89, -12.0);

    const catMat = createStylizedMaterial({ color: 0xd35400 });
    const darkMat = createStylizedMaterial({ color: 0xa04000 });
    const whiteMat = createStylizedMaterial({ color: 0xfdfefe });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x2ecc71 });

    const bodyGeo = new THREE.BoxGeometry(0.36, 0.18, 0.18);
    const body = new THREE.Mesh(bodyGeo, catMat);
    body.position.set(0, 0.11, 0);
    body.castShadow = true;
    catGroup.add(body);

    const chestGeo = new THREE.BoxGeometry(0.20, 0.13, 0.184);
    const chest = new THREE.Mesh(chestGeo, whiteMat);
    chest.position.set(0.06, 0.09, 0);
    catGroup.add(chest);

    const headGeo = new THREE.BoxGeometry(0.18, 0.16, 0.16);
    const head = new THREE.Mesh(headGeo, catMat);
    head.position.set(0.24, 0.21, 0);
    head.castShadow = true;
    catGroup.add(head);

    const earGeo = new THREE.ConeGeometry(0.045, 0.08, 4);
    earGeo.rotateY(Math.PI / 4);
    const earL = new THREE.Mesh(earGeo, darkMat);
    earL.position.set(0.24, 0.32, 0.055);
    const earR = new THREE.Mesh(earGeo, darkMat);
    earR.position.set(0.24, 0.32, -0.055);
    catGroup.add(earL, earR);

    const eyeGeo = new THREE.BoxGeometry(0.02, 0.028, 0.028);
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(0.33, 0.23, 0.045);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.33, 0.23, -0.045);
    catGroup.add(eyeL, eyeR);

    const legGeo = new THREE.BoxGeometry(0.06, 0.12, 0.06);
    const legCoords = [
      [-0.12, 0.04, 0.06],
      [-0.12, 0.04, -0.06],
      [0.12, 0.04, 0.06],
      [0.12, 0.04, -0.06]
    ];
    legCoords.forEach(([lx, ly, lz]) => {
      const leg = new THREE.Mesh(legGeo, whiteMat);
      leg.position.set(lx, ly, lz);
      catGroup.add(leg);
    });

    const tailGeo = new THREE.CylinderGeometry(0.022, 0.028, 0.24, 6);
    tailGeo.translate(0, 0.12, 0);
    tailGeo.rotateZ(Math.PI * 0.32);
    const tail = new THREE.Mesh(tailGeo, darkMat);
    tail.position.set(-0.18, 0.15, 0);
    catGroup.add(tail);
    this.catTail = tail;

    this.catGroup = catGroup;
    this.group.add(catGroup);
  }

  // Build Neighbor BBQ Grill with smoking lid and flare burst
  private buildNeighborGrill() {
    const grillGroup = new THREE.Group();
    grillGroup.position.set(-18.0, 0, -20.0);

    const metalMat = createStylizedMaterial({ color: 0x242424 });
    const legMat = createStylizedMaterial({ color: 0x7f8c8d });
    const coalMat = new THREE.MeshBasicMaterial({ color: 0xe67e22 });
    const wheelMat = createStylizedMaterial({ color: 0xc0392b });

    const bowlGeo = new THREE.SphereGeometry(0.52, 12, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
    const bowl = new THREE.Mesh(bowlGeo, metalMat);
    bowl.position.set(0, 0.9, 0);
    bowl.castShadow = true;
    grillGroup.add(bowl);

    const coalGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.06, 12);
    const coals = new THREE.Mesh(coalGeo, coalMat);
    coals.position.set(0, 0.88, 0);
    grillGroup.add(coals);

    const grateGeo = new THREE.CylinderGeometry(0.50, 0.50, 0.02, 12);
    const grateMat = new THREE.MeshStandardMaterial({ color: 0xbdc3c7, metalness: 0.85, roughness: 0.3 });
    const grate = new THREE.Mesh(grateGeo, grateMat);
    grate.position.set(0, 0.92, 0);
    grillGroup.add(grate);

    const lidGeo = new THREE.SphereGeometry(0.53, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    const lid = new THREE.Mesh(lidGeo, metalMat);
    lid.position.set(0, 0.92, 0);
    lid.castShadow = true;

    const handleGeo = new THREE.BoxGeometry(0.06, 0.08, 0.22);
    const handle = new THREE.Mesh(handleGeo, legMat);
    handle.position.set(0, 0.54, 0);
    lid.add(handle);

    grillGroup.add(lid);
    this.grillLid = lid;

    const flameGeo = new THREE.ConeGeometry(0.62, 1.35, 7);
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xff4500 });
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(0, 1.55, 0);
    flame.visible = false;
    grillGroup.add(flame);
    this.grillFlame = flame;

    const legGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.95, 6);
    const l1 = new THREE.Mesh(legGeo, legMat);
    l1.position.set(0, 0.45, 0.35);
    l1.rotation.x = -0.22;
    const l2 = new THREE.Mesh(legGeo, legMat);
    l2.position.set(-0.3, 0.45, -0.25);
    l2.rotation.z = 0.22;
    l2.rotation.x = 0.15;
    const l3 = new THREE.Mesh(legGeo, legMat);
    l3.position.set(0.3, 0.45, -0.25);
    l3.rotation.z = -0.22;
    l3.rotation.x = 0.15;
    grillGroup.add(l1, l2, l3);

    const wheelGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.04, 10);
    wheelGeo.rotateZ(Math.PI / 2);
    const w1 = new THREE.Mesh(wheelGeo, wheelMat);
    w1.position.set(-0.38, 0.1, -0.32);
    const w2 = new THREE.Mesh(wheelGeo, wheelMat);
    w2.position.set(0.38, 0.1, -0.32);
    grillGroup.add(w1, w2);

    this.grillSmokePuffs = [];
    const smokeMat = new THREE.MeshBasicMaterial({ color: 0xdddddd, transparent: true, opacity: 0.35 });
    for (let i = 0; i < 3; i++) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.14 + i * 0.06, 6, 6), smokeMat);
      puff.position.set(0, 1.45 + i * 0.4, 0);
      grillGroup.add(puff);
      this.grillSmokePuffs.push(puff);
    }

    this.grillGroup = grillGroup;
    this.group.add(grillGroup);
  }

  // Trigger neighbor chaos: Car alarm wails, blinkers flash, fence rattles!
  public triggerNeighborCarAlarm() {
    this.carAlarmActive = true;
    this.carAlarmTimer = 8.5;
    sound.playCarAlarm();

    this.damagedFencePosts.forEach((post) => {
      post.rotation.z += (Math.random() - 0.5) * 0.4;
      post.rotation.x += (Math.random() - 0.5) * 0.4;
    });
  }

  public triggerCarAlarm() {
    this.triggerNeighborCarAlarm();
  }

  public triggerSheepFaint() {
    this.sheepFlock.forEach((sheep) => {
      if (sheep.state !== 'fainting' && sheep.state !== 'down') {
        sheep.state = 'fainting';
        sheep.timer = 0;
      }
    });
  }

  public triggerFaintingSheep() {
    this.triggerSheepFaint();
  }

  private createTree(x: number, y: number, z: number, variant: number = 0) {
    const treeGroup = new THREE.Group();
    treeGroup.position.set(x, y, z);
    this.group.add(treeGroup);

    const modelUrl = variant % 2 === 0 ? '/models/tree_oak.glb' : '/models/tree_detailed.glb';
    modelLoader.load(modelUrl).then((tree) => {
      const scale = 5.8 + (variant % 3) * 0.7;
      tree.scale.set(scale, scale, scale);
      tree.rotation.y = variant * 1.6;
      treeGroup.add(tree);
    }).catch(() => {
      const trunkGeo = new THREE.CylinderGeometry(0.3, 0.45, 2.5, 6);
      const trunkMat = createStylizedMaterial({ color: GOOSE_PALETTE.woodBark });
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 1.25;
      trunk.castShadow = true;
      treeGroup.add(trunk);
    });
  }

  private createFence(startX: number, z: number, length: number) {
    const fenceGroup = new THREE.Group();
    const fenceMat = createStylizedMaterial({ color: GOOSE_PALETTE.woodFence });
    this.damagedFencePosts = [];

    const postSpacing = 2.0;
    const count = Math.floor(length / postSpacing);

    for (let i = 0; i <= count; i++) {
      const postGeo = new THREE.BoxGeometry(0.12, 1.1, 0.12);
      const post = new THREE.Mesh(postGeo, fenceMat);
      post.position.set(startX + i * postSpacing, 0.55, z);
      post.castShadow = true;
      fenceGroup.add(post);
      this.damagedFencePosts.push(post);
    }

    const railGeo = new THREE.BoxGeometry(length, 0.08, 0.04);
    const topRail = new THREE.Mesh(railGeo, fenceMat);
    topRail.position.set(startX + length / 2, 0.85, z);
    const midRail = new THREE.Mesh(railGeo, fenceMat);
    midRail.position.set(startX + length / 2, 0.45, z);
    fenceGroup.add(topRail, midRail);

    this.group.add(fenceGroup);
  }

  private createDaisies() {
    const flowerGroup = new THREE.Group();
    const stemMat = createStylizedMaterial({ color: GOOSE_PALETTE.foliageSecondary });
    const petalMat = createStylizedMaterial({ color: 0xffffff });
    const centerMat = createStylizedMaterial({ color: 0xf1c40f });

    for (let i = 0; i < 45; i++) {
      const x = (Math.random() - 0.5) * 50;
      const z = (Math.random() - 0.5) * 50;
      if (Math.sqrt(x * x + z * z) < 3.5) continue;

      const flower = new THREE.Group();
      flower.position.set(x, 0.08, z);

      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.25, 4), stemMat);
      stem.position.y = 0.125;
      flower.add(stem);

      const center = new THREE.Mesh(new THREE.SphereGeometry(0.06, 5, 4), centerMat);
      center.position.y = 0.26;
      flower.add(center);

      for (let p = 0; p < 5; p++) {
        const petal = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 0.05), petalMat);
        petal.position.set(Math.cos((p * Math.PI * 2) / 5) * 0.09, 0.26, Math.sin((p * Math.PI * 2) / 5) * 0.09);
        petal.rotation.y = (p * Math.PI * 2) / 5;
        flower.add(petal);
      }
      flowerGroup.add(flower);
    }
    this.group.add(flowerGroup);
  }

  // Interactive garden gags exposed through the generic special-target interface.
  private buildGardenTargets() {
    this.specialTargets = [
      {
        id: 'special-cat', kind: 'cat', name: "🐱 Neighbor's Cat", radius: this.getCatBoundingRadius(),
        getPosition: () => this.getCatWorldPosition(),
        hit: () => (this.hitCat() ? 500 : 0), bonusSheet: true,
        banner: { title: '🐱 SNEAKY CAT BONUS!', sub: "Startled the neighbor's cat. It's fine. It's judging you." }
      },
      {
        id: 'special-car', kind: 'car', name: "🚗 Neighbor's Sedan", radius: this.getCarBoundingRadius(),
        getPosition: () => this.getCarWorldPosition(),
        hit: () => { this.triggerCarAlarm(); this.triggerFaintingSheep(); return 250; }, bonusSheet: true,
        banner: { title: '🚗 CAR ALARM!', sub: 'WEE-OO WEE-OO. The whole street is awake now.' }
      },
      {
        id: 'special-sheep', kind: 'sheep', name: '🐑 Fainting Sheep', radius: this.getSheepBoundingRadius(),
        getPosition: () => this.getSheepWorldPosition(0),
        hit: () => (this.hitSheep(0) ? 200 : 0), bonusSheet: true,
        banner: { title: '🐑 BAA-LISTIC!', sub: 'The sheep fainted. Dramatically.' }
      },
      {
        id: 'special-grill', kind: 'grill', name: '🔥 BBQ Kettle Grill', radius: this.getGrillBoundingRadius(),
        getPosition: () => this.getGrillWorldPosition(),
        hit: () => (this.hitGrill() ? 300 : 0), bonusSheet: true,
        banner: { title: '🔥 GRILL VOLLEY!', sub: 'Steak is now medium-rare. You are welcome.' }
      }
    ];
  }

  public update(delta: number) {
    // Animate Neighbor's Car Alarm
    if (this.carAlarmActive) {
      this.carAlarmTimer -= delta;
      const flash = Math.floor(this.carAlarmTimer * 7.5) % 2 === 0;
      const colorHex = flash ? 0xff9f43 : 0x331100;
      this.carBlinkers.forEach((b) => {
        (b.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
      });

      if (this.neighborCarGroup) {
        this.neighborCarGroup.position.y = 0.65 + (flash ? 0.05 : 0);
      }

      if (this.carAlarmTimer <= 0) {
        this.carAlarmActive = false;
        this.carBlinkers.forEach((b) => {
          (b.material as THREE.MeshBasicMaterial).color.setHex(0x332200);
        });
        if (this.neighborCarGroup) this.neighborCarGroup.position.y = 0.65;
      }
    }

    // Animate Fainting Origami Sheep
    this.sheepBaaTimer -= delta;
    if (this.sheepBaaTimer <= 0) {
      this.sheepBaaTimer = 8 + Math.random() * 8;
      sound.playSheepBaa();
    }

    this.sheepFlock.forEach((sheep) => {
      sheep.chewPhase += delta * 4;

      if (sheep.state === 'grazing') {
        if (sheep.headGroup) sheep.headGroup.rotation.x = 0.2 + Math.sin(sheep.chewPhase) * 0.12;
      } else if (sheep.state === 'fainting') {
        sheep.timer += delta * 4.5;
        const roll = Math.min(Math.PI / 2, sheep.timer * (Math.PI / 2));
        sheep.group.rotation.z = roll;
        sheep.group.position.y = sheep.baseY - Math.sin(roll) * 0.35;

        sheep.legs?.forEach((leg) => {
          leg.rotation.z = -0.4;
        });

        if (sheep.timer >= 1.0) {
          sheep.state = 'down';
          sheep.timer = 4.5;
          sound.playSheepBaa();
        }
      } else if (sheep.state === 'down') {
        sheep.timer -= delta;
        if (sheep.timer <= 0) {
          sheep.state = 'recovering';
          sheep.timer = 0;
        }
      } else if (sheep.state === 'recovering') {
        sheep.timer += delta * 2.5;
        const progress = Math.min(1.0, sheep.timer);
        const roll = (1.0 - progress) * (Math.PI / 2);
        sheep.group.rotation.z = roll;
        sheep.group.position.y = sheep.baseY - Math.sin(roll) * 0.35;

        if (progress >= 1.0) {
          sheep.state = 'grazing';
          sheep.group.rotation.z = 0;
          sheep.group.position.y = sheep.baseY;
          sheep.legs?.forEach((leg) => {
            leg.rotation.z = 0;
          });
        }
      }
    });

    // Animate Sneaky Cat Stalking
    if (this.catGroup) {
      if (this.catState === 'stalking') {
        const catSpeed = 1.2 * delta;
        this.catGroup.position.x += this.catDirection * catSpeed;

        if (this.catTail) {
          this.catTail.rotation.z = Math.PI * 0.32 + Math.sin(performance.now() * 0.005) * 0.25;
        }

        if (this.catGroup.position.x > 9.5 && this.catDirection > 0) {
          this.catDirection = -1;
          this.catGroup.rotation.y = Math.PI;
        } else if (this.catGroup.position.x < -9.5 && this.catDirection < 0) {
          this.catDirection = 1;
          this.catGroup.rotation.y = 0;
        }
      } else if (this.catState === 'startled') {
        this.catStartledTimer -= delta;
        const progress = Math.max(0, 1.0 - this.catStartledTimer / 1.6);
        const jumpY = Math.sin(progress * Math.PI) * 1.35;
        this.catGroup.position.y = 0.89 + jumpY;
        this.catGroup.rotation.x = progress * Math.PI * 2;

        if (this.catStartledTimer <= 0) {
          this.catState = 'stalking';
          this.catGroup.position.y = 0.89;
          this.catGroup.rotation.x = 0;
          this.catGroup.rotation.y = this.catDirection > 0 ? 0 : Math.PI;
        }
      }
    }

    // Animate Neighbor BBQ Grill Smoke & Flare
    if (this.grillGroup) {
      if (this.grillHitTimer > 0) {
        this.grillHitTimer -= delta;
        if (this.grillFlame) {
          const flameScale = 1.0 + Math.sin(this.grillHitTimer * 28) * 0.3;
          this.grillFlame.scale.set(flameScale, flameScale * 1.2, flameScale);
        }
        if (this.grillHitTimer <= 0) {
          if (this.grillFlame) this.grillFlame.visible = false;
          if (this.grillLid) this.grillLid.rotation.x = 0;
        }
      }

      this.grillSmokePuffs.forEach((puff, idx) => {
        puff.position.y += (0.6 + idx * 0.25) * delta;
        puff.scale.addScalar(0.12 * delta);
        if (puff.position.y > 2.6) {
          puff.position.y = 1.45;
          puff.scale.set(1, 1, 1);
        }
      });
    }
  }
}
