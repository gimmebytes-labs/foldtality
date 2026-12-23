import * as THREE from 'three';
import { sound } from '../../sound';
import { createStylizedMaterial, GOOSE_PALETTE } from '../../materials';
import { ASSETS, modelLoader } from '../../assetLoader';
import { grassTexture } from '../../textures';
import { buildHorizon } from '../horizon';
import { PropBurst } from './burst';
import { SuburbRing } from './suburb';
import type { Biome, SpecialTarget } from './types';

interface OrigamiSheep {
  /** Stands on the grass and carries the heading. */
  group: THREE.Group;
  /** Pivot at the sheep's belly centre: the faint rolls this onto its side. */
  body: THREE.Group;
  state: 'grazing' | 'fainting' | 'down' | 'recovering';
  timer: number;
  chewPhase: number;
}

/** sheep.glb: 0.69 × 0.90 × 0.79 m at scale 1. Game scale makes it a chunky toy sheep. */
const SHEEP_SCALE = 1.25;
const SHEEP_HEIGHT = 0.9 * SHEEP_SCALE;
const SHEEP_HALF_WIDTH = 0.344 * SHEEP_SCALE;
/** kettle_grill.glb is 1.0 m tall; at 1.3 the rim sits where the old procedural bowl was (0.92 m). */
const GRILL_SCALE = 1.3;
/**
 * Whole grill group (GLB, flame, smoke) is scaled up so it reads next to the 1.75× cottage
 * (GIMME-88 M6 check: at 1.0 it looked like a toy).
 */
const GRILL_GROUP_SCALE = 1.35;
/** ginger_cat.glb is 0.32 m long; 2.5 keeps it chunky on the fence next to the cottage. */
const CAT_SCALE = 2.5;
const GRILL_LID_OPEN = -1.05;

/** Level 1: English back garden with the neighbor's house, car, cat, grill and fainting sheep. */
export class GardenBiome implements Biome {
  public group = new THREE.Group();
  public specialTargets: SpecialTarget[] = [];

  // Sneaky Neighbor Cat (Level 1)
  private catGroup: THREE.Group | null = null;
  private catTail: THREE.Mesh | null = null;
  private catBody: THREE.Group | null = null;
  private catTime = 0;
  private catDirection: number = 1;
  private catState: 'stalking' | 'startled' = 'stalking';
  private catStartledTimer: number = 0;
  public catHitCount: number = 0;

  // Neighbor BBQ Grill (Level 1)
  private grillGroup: THREE.Group | null = null;
  /** Lid pivot (hinged at the back rim); rotation.x < 0 opens it. */
  private grillLid: THREE.Object3D | null = null;
  private grillLidTarget = 0;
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

  // Neighbourhood frame + hit debris (GIMME-90)
  private burst = new PropBurst();
  private suburb: SuburbRing;

  constructor() {
    this.group.add(this.burst.mesh);
    this.suburb = new SuburbRing(this.burst);
    this.group.add(this.suburb.group);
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

    // The lawn is seen at grazing angles from the table: rim light and IBL specular turn into a
    // milky grey-green veil there (GIMME-88 M6 check). No rim, full roughness, softer IBL.
    const grassMat = createStylizedMaterial({
      color: GOOSE_PALETTE.grass,
      map: grassTexture(),
      roughness: 1,
      rim: 0
    });
    grassMat.envMapIntensity = 0.55;
    const ground = new THREE.Mesh(groundGeo, grassMat);
    ground.receiveShadow = true;
    this.group.add(ground);

    // 2. Soft Tidepost horizon: three rolling hill layers fading into the haze hide the
    //    edge of the lawn plane (which rises to ~5 m at 150 m).
    this.group.add(buildHorizon({
      style: 'hills',
      mistColor: 0xb4daf3,
      mistHeight: 16,
      layers: [
        { radius: 140, height: 18, color: 0x6f9f5c, seed: 11 },
        // Lower than before so the pastel town silhouette (suburb.ts, 214–232 m) peeks over it.
        { radius: 195, height: 22, color: 0x7fa889, seed: 23 },
        { radius: 265, height: 46, color: 0x8db2ad, seed: 37 }
      ]
    }));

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

  // Neighbor cottage, gravel driveway and the neighbor's car with hazard blinkers
  private buildNeighborProperty() {
    const houseGroup = new THREE.Group();
    houseGroup.position.set(-25, 0, -28);

    // fal.ai cottage (6.7 × 7.5 × 4.6 m), scaled up to a proper two-storey house that
    // turns its front door towards the table.
    const houseBox = new THREE.Mesh(
      new THREE.BoxGeometry(16, 8, 12),
      createStylizedMaterial({ color: GOOSE_PALETTE.plasterWall })
    );
    houseBox.position.set(0, 4, 0);
    houseGroup.add(houseBox);
    modelLoader.swapIn(houseGroup, ASSETS.props.neighbor_cottage, (house) => {
      house.scale.setScalar(1.75);
      house.rotation.y = 0.55;
    }, [houseBox]);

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

    // fal.ai car: 2.0 × 1.9 × 3.8 m, nose +Z. 1.2 keeps the old sedan's 4.6 m length.
    modelLoader.swapIn(carGroup, ASSETS.props.neighbor_car, (car) => {
      car.scale.setScalar(1.2);
    });

    // Hazard Blinkers for car alarm
    const blinkerGeo = new THREE.BoxGeometry(0.35, 0.2, 0.15);
    const blinkerPositions = [
      [-1.0, 0.8, 2.25],
      [1.0, 0.8, 2.25],
      [-1.0, 0.8, -2.25],
      [1.0, 0.8, -2.25]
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

      // The faint rolls the body around its centre (not its feet), so the sheep lands
      // on its side instead of sinking into the grass.
      const body = new THREE.Group();
      body.position.y = SHEEP_HEIGHT / 2;
      sheepGroup.add(body);
      modelLoader.swapIn(body, ASSETS.props.sheep, (model) => {
        model.scale.setScalar(SHEEP_SCALE);
        model.position.y = -SHEEP_HEIGHT / 2;
      });

      pastureGroup.add(sheepGroup);

      return {
        group: sheepGroup,
        body,
        state: 'grazing',
        timer: 0,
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
    // Puff of ginger fur where the cat was.
    this.burst.emit(this.getCatWorldPosition().add(new THREE.Vector3(0, 0.3, 0)), {
      count: 18, color: 0xe08a3c, color2: 0xfff1de, speed: 3.2, spread: 1, gravity: 2.5, life: 1.1, size: 0.12
    });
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
    this.grillLidTarget = GRILL_LID_OPEN;
    // Embers fly out of the opened kettle.
    this.burst.emit(this.getGrillWorldPosition().add(new THREE.Vector3(0, 0.4, 0)), {
      count: 26, color: 0xffb340, color2: 0xff4a1c, speed: 5.5, spread: 0.45, gravity: 4, life: 1.3, size: 0.1
    });
    return true;
  }

  public getGrillWorldPosition(): THREE.Vector3 {
    if (!this.grillGroup) return new THREE.Vector3(0, -999, 0);
    return this.grillGroup.position.clone().add(new THREE.Vector3(0, 0.9 * GRILL_GROUP_SCALE, 0));
  }

  public getGrillBoundingRadius(): number {
    return 1.15 * GRILL_GROUP_SCALE;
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
      this.sheepFlock[index].body.getWorldPosition(wp);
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
    const placeholder: THREE.Object3D[] = [];
    const add = (...parts: THREE.Object3D[]) => {
      catGroup.add(...parts);
      placeholder.push(...parts);
    };

    const catMat = createStylizedMaterial({ color: 0xd35400 });
    const darkMat = createStylizedMaterial({ color: 0xa04000 });
    const whiteMat = createStylizedMaterial({ color: 0xfdfefe });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x2ecc71 });

    const bodyGeo = new THREE.BoxGeometry(0.36, 0.18, 0.18);
    const body = new THREE.Mesh(bodyGeo, catMat);
    body.position.set(0, 0.11, 0);
    body.castShadow = true;
    add(body);

    const chestGeo = new THREE.BoxGeometry(0.20, 0.13, 0.184);
    const chest = new THREE.Mesh(chestGeo, whiteMat);
    chest.position.set(0.06, 0.09, 0);
    add(chest);

    const headGeo = new THREE.BoxGeometry(0.18, 0.16, 0.16);
    const head = new THREE.Mesh(headGeo, catMat);
    head.position.set(0.24, 0.21, 0);
    head.castShadow = true;
    add(head);

    const earGeo = new THREE.ConeGeometry(0.045, 0.08, 4);
    earGeo.rotateY(Math.PI / 4);
    const earL = new THREE.Mesh(earGeo, darkMat);
    earL.position.set(0.24, 0.32, 0.055);
    const earR = new THREE.Mesh(earGeo, darkMat);
    earR.position.set(0.24, 0.32, -0.055);
    add(earL, earR);

    const eyeGeo = new THREE.BoxGeometry(0.02, 0.028, 0.028);
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(0.33, 0.23, 0.045);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.33, 0.23, -0.045);
    add(eyeL, eyeR);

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
      add(leg);
    });

    const tailGeo = new THREE.CylinderGeometry(0.022, 0.028, 0.24, 6);
    tailGeo.translate(0, 0.12, 0);
    tailGeo.rotateZ(Math.PI * 0.32);
    const tail = new THREE.Mesh(tailGeo, darkMat);
    tail.position.set(-0.18, 0.15, 0);
    add(tail);
    this.catTail = tail;

    // fal.ai ginger cat (0.32 m, faces +Z) turned to face +X like the walk cycle expects.
    const catBody = new THREE.Group();
    catGroup.add(catBody);
    this.catBody = catBody;
    modelLoader.swapIn(catBody, ASSETS.props.ginger_cat, (cat) => {
      cat.scale.setScalar(CAT_SCALE);
      cat.rotation.y = Math.PI / 2;
      this.catTail = null;
    }, placeholder);

    this.catGroup = catGroup;
    this.group.add(catGroup);
  }

  // Build Neighbor BBQ Grill with smoking lid and flare burst
  private buildNeighborGrill() {
    const grillGroup = new THREE.Group();
    grillGroup.position.set(-18.0, 0, -20.0);
    grillGroup.scale.setScalar(GRILL_GROUP_SCALE);
    const placeholder: THREE.Object3D[] = [];

    const metalMat = createStylizedMaterial({ color: 0x242424 });
    const legMat = createStylizedMaterial({ color: 0x7f8c8d });
    const coalMat = new THREE.MeshBasicMaterial({ color: 0xe67e22 });
    const wheelMat = createStylizedMaterial({ color: 0xc0392b });

    const bowlGeo = new THREE.SphereGeometry(0.52, 12, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
    const bowl = new THREE.Mesh(bowlGeo, metalMat);
    bowl.position.set(0, 0.9, 0);
    bowl.castShadow = true;
    grillGroup.add(bowl);
    placeholder.push(bowl);

    const coalGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.06, 12);
    const coals = new THREE.Mesh(coalGeo, coalMat);
    coals.position.set(0, 0.88, 0);
    grillGroup.add(coals);
    placeholder.push(coals);

    const grateGeo = new THREE.CylinderGeometry(0.50, 0.50, 0.02, 12);
    const grateMat = new THREE.MeshStandardMaterial({ color: 0xbdc3c7, metalness: 0.85, roughness: 0.3 });
    const grate = new THREE.Mesh(grateGeo, grateMat);
    grate.position.set(0, 0.92, 0);
    grillGroup.add(grate);
    placeholder.push(grate);

    const lidGeo = new THREE.SphereGeometry(0.53, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    const lid = new THREE.Mesh(lidGeo, metalMat);
    lid.position.set(0, 0.92, 0);
    lid.castShadow = true;

    const handleGeo = new THREE.BoxGeometry(0.06, 0.08, 0.22);
    const handle = new THREE.Mesh(handleGeo, legMat);
    handle.position.set(0, 0.54, 0);
    lid.add(handle);

    grillGroup.add(lid);
    placeholder.push(lid);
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
    placeholder.push(l1, l2, l3);

    const wheelGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.04, 10);
    wheelGeo.rotateZ(Math.PI / 2);
    const w1 = new THREE.Mesh(wheelGeo, wheelMat);
    w1.position.set(-0.38, 0.1, -0.32);
    const w2 = new THREE.Mesh(wheelGeo, wheelMat);
    w2.position.set(0.38, 0.1, -0.32);
    grillGroup.add(w1, w2);
    placeholder.push(w1, w2);

    this.grillSmokePuffs = [];
    const smokeMat = new THREE.MeshBasicMaterial({ color: 0xdddddd, transparent: true, opacity: 0.35 });
    for (let i = 0; i < 3; i++) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.14 + i * 0.06, 6, 6), smokeMat);
      puff.position.set(0, 1.45 + i * 0.4, 0);
      grillGroup.add(puff);
      this.grillSmokePuffs.push(puff);
    }

    // fal.ai kettle grill with a separate `kettle_grill_lid` node. The lid gets a pivot on
    // its back rim so a hit flips it open like a real hinge.
    modelLoader.swapIn(grillGroup, ASSETS.props.kettle_grill, (grill) => {
      grill.scale.setScalar(GRILL_SCALE);
      grill.rotation.y = 0.7;
      const lidNode = grill.getObjectByName('kettle_grill_lid');
      if (!lidNode) return;
      const depth = 0.42;
      const hinge = new THREE.Group();
      hinge.name = 'kettle_grill_lid_hinge';
      hinge.position.set(lidNode.position.x, lidNode.position.y, lidNode.position.z - depth);
      grill.add(hinge);
      hinge.add(lidNode);
      lidNode.position.set(0, 0, depth);
      this.grillLid = hinge;
    }, placeholder);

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

    // Tree kit: round, apple and poplar (4.5–8 m), slightly varied in size and heading.
    const kit = [ASSETS.props.tree_round, ASSETS.props.tree_apple, ASSETS.props.tree_poplar];
    const trunkGeo = new THREE.CylinderGeometry(0.3, 0.45, 2.5, 6);
    const trunk = new THREE.Mesh(trunkGeo, createStylizedMaterial({ color: GOOSE_PALETTE.woodBark }));
    trunk.position.y = 1.25;
    trunk.castShadow = true;
    treeGroup.add(trunk);
    modelLoader.swapIn(treeGroup, kit[variant % kit.length], (tree) => {
      tree.scale.setScalar(1.15 + (variant % 3) * 0.15);
      tree.rotation.y = variant * 1.6;
    }, [trunk]);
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
      },
      ...this.suburb.specialTargets
    ];
  }

  /** Cartoon squash & stretch while the startled cat leaps: tall on take-off, flat on landing. */
  private updateCatSquash() {
    if (!this.catBody) return;
    if (this.catState !== 'startled') {
      this.catBody.scale.set(1, 1, 1);
      return;
    }
    const p = Math.max(0, 1.0 - this.catStartledTimer / 1.6);
    const stretch = p < 0.2 ? Math.sin((p / 0.2) * Math.PI) * 0.45 : p > 0.82 ? -Math.sin(((p - 0.82) / 0.18) * Math.PI) * 0.35 : 0;
    this.catBody.scale.set(1 - stretch * 0.4, 1 + stretch, 1 - stretch * 0.4);
  }

  public update(delta: number) {
    this.burst.update(delta);
    this.suburb.update(delta);
    this.updateCatSquash();

    // Animate Neighbor's Car Alarm
    if (this.carAlarmActive) {
      this.carAlarmTimer -= delta;
      const flash = Math.floor(this.carAlarmTimer * 7.5) % 2 === 0;
      const colorHex = flash ? 0xff9f43 : 0x331100;
      this.carBlinkers.forEach((b) => {
        (b.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
      });

      if (this.neighborCarGroup) {
        this.neighborCarGroup.position.y = 0.05 + (flash ? 0.06 : 0);
      }

      if (this.carAlarmTimer <= 0) {
        this.carAlarmActive = false;
        this.carBlinkers.forEach((b) => {
          (b.material as THREE.MeshBasicMaterial).color.setHex(0x332200);
        });
        if (this.neighborCarGroup) this.neighborCarGroup.position.y = 0.05;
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
      const body = sheep.body;
      // Lying on its side the body centre sits half a body-width above the grass.
      const lie = (roll: number) => {
        body.rotation.z = roll;
        body.position.y = THREE.MathUtils.lerp(SHEEP_HEIGHT / 2, SHEEP_HALF_WIDTH, Math.sin(roll));
      };

      if (sheep.state === 'grazing') {
        // Gentle grazing nod of the whole toy sheep.
        body.rotation.x = Math.sin(sheep.chewPhase) * 0.04;
      } else if (sheep.state === 'fainting') {
        sheep.timer += delta * 4.5;
        body.rotation.x = 0;
        // Stiff-legged topple with a small overshoot bounce at the end.
        const t = Math.min(1, sheep.timer);
        const ease = t < 1 ? t * t : 1;
        lie(ease * (Math.PI / 2) + Math.sin(Math.min(1, t) * Math.PI) * 0.08);

        if (sheep.timer >= 1.0) {
          lie(Math.PI / 2);
          sheep.state = 'down';
          sheep.timer = 4.5;
          sound.playSheepBaa();
        }
      } else if (sheep.state === 'down') {
        sheep.timer -= delta;
        // Legs-up twitch while it plays dead.
        body.rotation.x = Math.sin(sheep.timer * 18) * 0.02;
        if (sheep.timer <= 0) {
          sheep.state = 'recovering';
          sheep.timer = 0;
        }
      } else if (sheep.state === 'recovering') {
        sheep.timer += delta * 2.5;
        const progress = Math.min(1.0, sheep.timer);
        lie((1.0 - progress) * (Math.PI / 2));

        if (progress >= 1.0) {
          sheep.state = 'grazing';
          lie(0);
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
        // Prowling waddle (the GLB cat is one mesh, so the whole body sways).
        this.catTime += delta;
        if (this.catBody) {
          this.catBody.position.y = Math.abs(Math.sin(this.catTime * 7)) * 0.025;
          this.catBody.rotation.x = Math.sin(this.catTime * 7) * 0.05;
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
          this.grillLidTarget = 0;
        }
      }
      if (this.grillLid) {
        // Snappy open, slow close.
        const rate = this.grillLidTarget < this.grillLid.rotation.x ? 14 : 3;
        this.grillLid.rotation.x = THREE.MathUtils.lerp(this.grillLid.rotation.x, this.grillLidTarget, Math.min(1, delta * rate));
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
