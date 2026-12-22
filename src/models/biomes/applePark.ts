import * as THREE from 'three';
import { createStylizedMaterial } from '../../materials';
import { sound } from '../../sound';
import { grassTexture } from '../../textures';
import { makeGlow, makeLightCone, makeToonTree } from './props';
import type { Biome, SpecialTarget } from './types';
import { ASSETS, prepareScreenUv, instanceAll, modelLoader } from '../../assetLoader';
import { buildHorizon } from '../horizon';

/**
 * Level 3 — Apple Park HQ ("The Spaceship"). The table sits on the courtyard lawn
 * inside the glass ring at keynote twilight. A stage with a giant screen frames the
 * iPhone Duo boss arena; sweeping spotlights sell the "One more thing" drama.
 */
export class AppleParkBiome implements Biome {
  public group = new THREE.Group();
  public specialTargets: SpecialTarget[] = [];

  /** Ring center and radius in world space (exposed for camera framing). */
  public readonly ringCenter = new THREE.Vector3(0, 0, -34);
  public readonly ringRadius = 72;

  private spotlights: { cone: THREE.Mesh; phase: number; speed: number }[] = [];
  private stageScreenMat!: THREE.MeshBasicMaterial;
  private screenCanvas!: HTMLCanvasElement;
  private screenTex!: THREE.CanvasTexture;
  private apple!: THREE.Group;
  private appleHitTimer = 0;
  private podium!: THREE.Group;
  private podiumHitTimer = 0;
  private time = 0;
  private alertLevel = 0;

  constructor() {
    this.buildGround();
    this.buildRing();
    this.buildOrchard();
    this.buildStage();
    this.buildAppleSculpture();

    this.specialTargets = [
      {
        id: 'special-apple', kind: 'apple', name: '🍎 Giant Apple Sculpture', radius: 2.6,
        getPosition: () => this.apple.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 2.2, 0)),
        hit: () => {
          if (this.appleHitTimer > 0) return 0;
          this.appleHitTimer = 1.8;
          sound.playFoilClang();
          return 300;
        },
        bonusSheet: true,
        banner: { title: '🍎 TAKE A BITE!', sub: 'Another bite out of the apple. Legal is typing...' }
      },
      {
        id: 'special-podium', kind: 'podium', name: '🎤 Keynote Podium', radius: 1.8,
        getPosition: () => this.podium.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.4, 0)),
        hit: () => {
          if (this.podiumHitTimer > 0) return 0;
          this.podiumHitTimer = 1.6;
          sound.playMacStartupChime();
          return 250;
        },
        bonusSheet: true,
        banner: { title: '🎤 MIC DROP!', sub: '"We think you are going to love it."' }
      }
    ];
  }

  private buildGround() {
    const lawn = new THREE.Mesh(
      new THREE.CircleGeometry(260, 64),
      createStylizedMaterial({ color: 0x3f7a4a, map: grassTexture() })
    );
    lawn.rotation.x = -Math.PI / 2;
    lawn.receiveShadow = true;
    this.group.add(lawn);

    // Curved stone path from the table to the stage.
    const pathMat = createStylizedMaterial({ color: 0xd8cfc0 });
    for (let i = 0; i < 14; i++) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.05, 1.1), pathMat);
      slab.position.set(Math.sin(i * 0.35) * 1.5, 0.03, -3 - i * 1.8);
      slab.rotation.y = Math.sin(i * 0.35) * 0.3;
      slab.receiveShadow = true;
      this.group.add(slab);
    }

    // Reflecting pond.
    const pond = new THREE.Mesh(
      new THREE.CircleGeometry(7, 40),
      new THREE.MeshStandardMaterial({ color: 0x1a2a5a, roughness: 0.05, metalness: 0.6, emissive: 0x1b1040 })
    );
    pond.rotation.x = -Math.PI / 2;
    pond.position.set(-16, 0.04, -14);
    this.group.add(pond);

    // Twilight hills of Cupertino behind the ring, melting into the indigo haze, so the
    // lawn disc never shows its edge.
    this.group.add(buildHorizon({
      center: new THREE.Vector3(this.ringCenter.x, 0, this.ringCenter.z),
      style: 'hills',
      mistColor: 0x4a2a66,
      mistHeight: 22,
      layers: [
        { radius: 150, height: 22, color: 0x2e3a5c, seed: 3 },
        { radius: 200, height: 36, color: 0x3c3466, seed: 17 },
        { radius: 245, height: 52, color: 0x55356e, seed: 29 }
      ]
    }));
  }

  private buildRing() {
    const c = this.ringCenter;
    const R = this.ringRadius;
    const height = 15;

    // Warm lit interior band, visible through the glass.
    const interior = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R, height - 1, 128, 1, true),
      createStylizedMaterial({ color: 0xffe2b8, emissive: 0xffc890, emissiveIntensity: 0.9, side: THREE.DoubleSide })
    );
    interior.position.set(c.x, height / 2, c.z);
    this.group.add(interior);

    // Inner and outer curved glass curtain walls.
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x9ad6ff,
      roughness: 0.05,
      metalness: 0.9,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      emissive: 0x2a4a8a,
      emissiveIntensity: 0.25
    });
    const placeholder: THREE.Object3D[] = [];
    for (const r of [R - 6, R + 6]) {
      const glass = new THREE.Mesh(new THREE.CylinderGeometry(r, r, height, 128, 1, true), glassMat);
      glass.position.set(c.x, height / 2, c.z);
      this.group.add(glass);
      placeholder.push(glass);
    }

    // White floor slabs and the signature overhanging roof canopy.
    const slabMat = createStylizedMaterial({ color: 0xf6f4ef });
    for (const y of [0.3, 4.8, 9.6]) {
      const slab = new THREE.Mesh(new THREE.RingGeometry(R - 7, R + 7, 128, 1), slabMat);
      slab.rotation.x = -Math.PI / 2;
      slab.position.set(c.x, y, c.z);
      this.group.add(slab);
      placeholder.push(slab);
    }
    // Roof canopy: a flat ring with inner and outer lips.
    const canopyHole = new THREE.Mesh(new THREE.RingGeometry(R - 9, R + 9, 128, 1), slabMat);
    canopyHole.rotation.x = -Math.PI / 2;
    canopyHole.position.set(c.x, height + 0.92, c.z);
    this.group.add(canopyHole);
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(R - 9, R - 9, 0.9, 128, 1, true), slabMat);
    lip.position.set(c.x, height + 0.45, c.z);
    const outerLip = new THREE.Mesh(new THREE.CylinderGeometry(R + 9, R + 9, 0.9, 128, 1, true), slabMat);
    outerLip.position.set(c.x, height + 0.45, c.z);
    this.group.add(lip, outerLip);
    placeholder.push(canopyHole, lip, outerLip);

    // Solar panel shimmer strip on the roof.
    const solar = new THREE.Mesh(
      new THREE.RingGeometry(R - 5, R + 5, 128, 1),
      createStylizedMaterial({ color: 0x2a3150, emissive: 0x1a2a70, emissiveIntensity: 0.4 })
    );
    solar.rotation.x = -Math.PI / 2;
    solar.position.set(c.x, height + 0.95, c.z);
    this.group.add(solar);
    placeholder.push(solar);

    // Vertical mullions for scale.
    const mullionMat = createStylizedMaterial({ color: 0xdedbd2 });
    const mullionGeo = new THREE.BoxGeometry(0.25, height, 0.25);
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      const m = new THREE.Mesh(mullionGeo, mullionMat);
      m.position.set(c.x + Math.cos(a) * (R - 6), height / 2, c.z + Math.sin(a) * (R - 6));
      this.group.add(m);
      placeholder.push(m);
    }

    // bpy Apple Park ring (radius 72 m, 15 m high) replaces glass, slabs, canopy, solar and
    // mullions. The warm interior band stays: it glows through the GLB's glass.
    const ringRoot = new THREE.Group();
    ringRoot.position.set(c.x, 0, c.z);
    this.group.add(ringRoot);
    modelLoader.swapIn(ringRoot, ASSETS.appleParkRing, () => undefined, placeholder);
  }

  private buildOrchard() {
    let seed = 9;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const greens = [0x3e8a4c, 0x4f9a56, 0x2f7240];
    const placeholder: THREE.Object3D[] = [];
    const transforms: THREE.Matrix4[] = [];
    for (let i = 0; i < 46; i++) {
      const a = rnd() * Math.PI * 2;
      const d = 18 + rnd() * 40;
      const x = this.ringCenter.x + Math.cos(a) * d;
      const z = this.ringCenter.z + Math.sin(a) * d;
      // Keep the lane in front of the table clear for aiming and the stage.
      if (Math.abs(x) < 12 && z > -46) continue;
      const h = 4 + rnd() * 2.5;
      const tree = makeToonTree(h, greens[i % greens.length]);
      tree.position.set(x, 0, z);
      tree.rotation.y = rnd() * Math.PI;
      this.group.add(tree);
      placeholder.push(tree);
      transforms.push(new THREE.Matrix4().compose(tree.position, tree.quaternion, new THREE.Vector3().setScalar(h / 4.5)));
      // Fruit dots
      if (rnd() > 0.4) {
        for (let k = 0; k < 4; k++) {
          const fruit = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 4), createStylizedMaterial({ color: 0xe8453c }));
          fruit.position.set(x + (rnd() - 0.5) * 2.4, 3 + rnd() * 1.6, z + (rnd() - 0.5) * 2.4);
          this.group.add(fruit);
          placeholder.push(fruit);
        }
      }
    }
    // The campus orchard becomes the fal.ai apple tree (it brings its own fruit), instanced.
    modelLoader.loadShared(ASSETS.props.tree_apple).then((tree) => {
      placeholder.forEach((p) => p.removeFromParent());
      const orchard = instanceAll(tree, transforms);
      orchard.name = 'orchard_tree_apple';
      this.group.add(orchard);
    }).catch(() => undefined);
  }

  private buildStage() {
    const stage = new THREE.Group();
    const placeholder: THREE.Object3D[] = [];
    const deck = new THREE.Mesh(new THREE.BoxGeometry(26, 1.2, 9), createStylizedMaterial({ color: 0x15131c }));
    deck.position.y = 0.6;
    deck.receiveShadow = true;
    stage.add(deck);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(26.2, 0.12, 0.12), new THREE.MeshBasicMaterial({ color: 0xff3fa4 }));
    edge.position.set(0, 1.2, 4.5);
    stage.add(edge);
    placeholder.push(deck, edge);

    // Giant keynote screen (canvas-driven, blooms in the dark).
    this.screenCanvas = document.createElement('canvas');
    this.screenCanvas.width = 1024;
    this.screenCanvas.height = 512;
    this.screenTex = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    this.stageScreenMat = new THREE.MeshBasicMaterial({ map: this.screenTex, color: 0xb0b0b0, side: THREE.DoubleSide });
    this.drawScreen();
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(22, 11), this.stageScreenMat);
    screen.position.set(0, 7.8, -3.6);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(23, 12, 0.4), createStylizedMaterial({ color: 0x0b0a10 }));
    frame.position.set(0, 7.8, -3.85);
    stage.add(frame, screen);
    placeholder.push(frame, screen);

    // Speaker towers.
    const spkMat = createStylizedMaterial({ color: 0x1d1b24 });
    for (const x of [-14.5, 14.5]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(2, 10, 2), spkMat);
      tower.position.set(x, 5, -2);
      stage.add(tower);
      placeholder.push(tower);
    }

    // Podium.
    const podium = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.6, 0.9), createStylizedMaterial({ color: 0xf2f2f4 }));
    body.position.y = 0.8;
    const logo = makeGlow(0xffffff, 0.7);
    logo.position.set(0, 1.0, 0.5);
    podium.add(body, logo);
    placeholder.push(body);
    podium.position.set(6.5, 1.2, 1.5);
    stage.add(podium);
    this.podium = podium;

    // Sweeping stage spotlights.
    const colors = [0xff3fa4, 0x40c8ff, 0xffffff, 0xa060ff, 0x40c8ff, 0xff3fa4];
    colors.forEach((col, i) => {
      const cone = makeLightCone(col, 46, 4.2, 0.06);
      const x = -12 + i * 4.8;
      cone.position.set(x, 1.2, 3.8);
      cone.rotation.x = Math.PI; // point upward
      stage.add(cone);
      const lamp = makeGlow(col, 1.8);
      lamp.position.set(x, 1.4, 3.8);
      stage.add(lamp);
      this.spotlights.push({ cone, phase: i * 0.9, speed: 0.5 + (i % 3) * 0.18 });
    });

    stage.position.set(0, 0, -44);
    this.group.add(stage);

    // bpy keynote stage: same footprint as the procedural one. The canvas keynote screen is
    // put onto `stage_screen` and the `podium` mesh moves into the podium group, so the
    // screen story and the mic-drop target keep working.
    modelLoader.swapIn(stage, ASSETS.keynoteStage, (glb) => {
      const screenMesh = glb.getObjectByName('stage_screen') as THREE.Mesh | undefined;
      if (screenMesh) {
        prepareScreenUv(screenMesh);
        screenMesh.material = this.stageScreenMat;
      }
      const podiumMesh = glb.getObjectByName('podium');
      if (podiumMesh) {
        glb.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(podiumMesh);
        podium.position.set((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
        // GLB space equals stage space here (the GLB sits at the stage origin, unrotated).
        const at = podiumMesh.getWorldPosition(new THREE.Vector3()).sub(podium.position);
        podium.add(podiumMesh);
        podiumMesh.position.copy(at);
        logo.position.set(0, 1.0, box.max.z - podium.position.z + 0.02);
      }
    }, placeholder);

    // Lamp posts along the path.
    for (let i = 0; i < 5; i++) {
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3, 6), createStylizedMaterial({ color: 0x2a2833 }));
        post.position.set(side * 4.2, 1.5, -6 - i * 6);
        const bulb = makeGlow(0xffe0b0, 1.3);
        bulb.position.set(side * 4.2, 3.1, -6 - i * 6);
        this.group.add(post, bulb);
      }
    }
  }

  private buildAppleSculpture() {
    const g = new THREE.Group();
    const mat = createStylizedMaterial({ color: 0xd8dbe2, emissive: 0x30324a, emissiveIntensity: 0.4 });
    const left = new THREE.Mesh(new THREE.SphereGeometry(1.4, 20, 14), mat);
    left.position.set(-0.55, 2.2, 0);
    const right = new THREE.Mesh(new THREE.SphereGeometry(1.4, 20, 14), mat);
    right.position.set(0.55, 2.2, 0);
    const bite = new THREE.Mesh(new THREE.SphereGeometry(0.75, 14, 10), createStylizedMaterial({ color: 0x1a1430 }));
    bite.position.set(1.85, 2.5, 0.2);
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.2, 6), createStylizedMaterial({ color: 0x4fbf5a }));
    leaf.position.set(0.3, 4.0, 0);
    leaf.rotation.z = -0.6;
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.5, 0.8, 16), createStylizedMaterial({ color: 0x2a2833 }));
    plinth.position.y = 0.4;
    g.add(plinth, left, right, bite, leaf);
    g.position.set(-11, 0, -20);
    this.apple = g;
    this.group.add(g);
  }

  /** Lets the boss fight drive the stage screen ("One more thing" → red alert). */
  public setAlertLevel(level: number) {
    if (this.alertLevel === level) return;
    this.alertLevel = level;
    this.drawScreen();
  }

  private drawScreen() {
    const ctx = this.screenCanvas.getContext('2d')!;
    const w = 1024;
    const h = 512;
    const alert = this.alertLevel;
    const grad = ctx.createLinearGradient(0, 0, w, h);
    if (alert >= 2) {
      grad.addColorStop(0, '#3a0010');
      grad.addColorStop(1, '#120008');
    } else {
      grad.addColorStop(0, '#0c0b20');
      grad.addColorStop(0.5, '#2a1a5e');
      grad.addColorStop(1, '#0c0b20');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.fillStyle = alert >= 2 ? '#ff4d6d' : '#ffffff';
    ctx.font = 'bold 110px Inter, Helvetica, Arial, sans-serif';
    const lines = alert === 0
      ? ['One more fold.', 'iPhone Duo — Titanium Hinge']
      : alert === 1
        ? ['It just unfolds.', 'Unfold Ray™ online']
        : ['Kernel panic.', 'Please stop folding the phone'];
    ctx.fillText(lines[0], w / 2, 250);
    ctx.font = '600 46px Inter, Helvetica, Arial, sans-serif';
    ctx.fillStyle = alert >= 2 ? '#ffb3c1' : '#b9a8ff';
    ctx.fillText(lines[1], w / 2, 340);
    this.screenTex.needsUpdate = true;
  }

  public update(delta: number) {
    this.time += delta;
    for (const s of this.spotlights) {
      const t = this.time * s.speed + s.phase;
      s.cone.rotation.z = Math.sin(t) * 0.45;
      s.cone.rotation.x = Math.PI + Math.cos(t * 0.7) * 0.25;
    }
    if (this.appleHitTimer > 0) {
      this.appleHitTimer -= delta;
      this.apple.rotation.y += delta * 12;
      this.apple.position.y = Math.abs(Math.sin(this.appleHitTimer * 9)) * 0.8 * this.appleHitTimer;
      if (this.appleHitTimer <= 0) this.apple.position.y = 0;
    }
    if (this.podiumHitTimer > 0) {
      this.podiumHitTimer -= delta;
      this.podium.rotation.z = Math.sin(this.podiumHitTimer * 30) * 0.2 * this.podiumHitTimer;
      if (this.podiumHitTimer <= 0) this.podium.rotation.z = 0;
    }
  }
}
