import * as THREE from 'three';
import { createStylizedMaterial, GOOSE_PALETTE } from '../materials';
import { woodTexture } from '../textures';
import { ASSETS, boundsOf, modelLoader } from '../assetLoader';
import { SkylineBiome } from './biomes/skyline';
import { AppleParkBiome } from './biomes/applePark';
import { GardenBiome } from './biomes/garden';
import { HypeLabBiome } from './biomes/hypeLab';
import { Terminal1Biome } from './biomes/terminal1';
import { TheCloudBiome } from './biomes/theCloud';
import type { Biome, SpecialTarget } from './biomes/types';
import type { BiomeKey } from '../levels';

/** Biome classes per key. Instances are built on first entry, not at app start. */
const BIOME_FACTORIES = {
  garden: () => new GardenBiome(),
  terminal1: () => new Terminal1Biome(),
  skyline: () => new SkylineBiome(),
  applePark: () => new AppleParkBiome(),
  hypeLab: () => new HypeLabBiome(),
  theCloud: () => new TheCloudBiome()
} satisfies Record<BiomeKey, () => Biome>;

type BiomeOf<K extends BiomeKey> = ReturnType<(typeof BIOME_FACTORIES)[K]>;


// High-Resolution Procedural Canvas Texture for O'Reilly Parody Book 1 (Level 1: Garden)
function createOReillyBookTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1400;
  const ctx = canvas.getContext('2d')!;

  // Background - Classic O'Reilly eggshell white
  ctx.fillStyle = '#fcfcfa';
  ctx.fillRect(0, 0, 1024, 1400);

  // Top header banner (classic deep maroon / crimson bar)
  ctx.fillStyle = '#800020';
  ctx.fillRect(0, 0, 1024, 170);

  // White O'REILLY text in header bar
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 56px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText("O'REILLY®", 968, 108);

  // Sub-banner category line
  ctx.fillStyle = '#111111';
  ctx.font = '700 26px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('THE DEFINITIVE GUIDE', 64, 236);

  // Main Title (bold serif)
  ctx.font = 'bold 72px Georgia, serif';
  ctx.fillStyle = '#1c1c1e';
  ctx.fillText('Deploying Origami', 64, 324);
  ctx.fillText('to Production', 64, 408);

  // Subtitle
  ctx.font = 'italic 32px Georgia, serif';
  ctx.fillStyle = '#555555';
  ctx.fillText('Bending Spacetime, Quantum Creases', 64, 476);
  ctx.fillText('& Non-Euclidean Cellulose', 64, 520);

  // Center woodcut-style illustration frame
  ctx.strokeStyle = '#2c3e50';
  ctx.lineWidth = 6;
  ctx.strokeRect(120, 580, 784, 600);

  // Background inside animal frame
  ctx.fillStyle = '#f8f9fa';
  ctx.fillRect(126, 586, 772, 588);

  // Draw stylized origami crane line-art
  ctx.save();
  ctx.translate(512, 880);
  ctx.strokeStyle = '#1a1a1a';
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 7;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Body triangle
  ctx.beginPath();
  ctx.moveTo(0, 70);
  ctx.lineTo(-150, -60);
  ctx.lineTo(0, -140);
  ctx.lineTo(150, -60);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Left wing fold
  ctx.beginPath();
  ctx.moveTo(0, -140);
  ctx.lineTo(-250, -230);
  ctx.lineTo(-100, -40);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Right wing fold
  ctx.beginPath();
  ctx.moveTo(0, -140);
  ctx.lineTo(250, -230);
  ctx.lineTo(100, -40);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Head & Neck
  ctx.beginPath();
  ctx.moveTo(0, 70);
  ctx.lineTo(-76, 190);
  ctx.lineTo(-104, 176);
  ctx.stroke();

  // Tail
  ctx.beginPath();
  ctx.moveTo(0, 70);
  ctx.lineTo(76, 190);
  ctx.stroke();

  // Fine woodcut hatch marks
  ctx.lineWidth = 3;
  for (let i = -110; i <= 110; i += 24) {
    ctx.beginPath();
    ctx.moveTo(i, -20);
    ctx.lineTo(i + 16, 30);
    ctx.stroke();
  }
  ctx.restore();

  // Animal caption under frame
  ctx.fillStyle = '#444444';
  ctx.font = 'italic 30px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('Grus Grus Origamiensis (Production Crane)', 512, 1232);

  // Bottom footer: Author & Note
  ctx.font = '600 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#1c1c1e';
  ctx.fillText('Tim C. & The Foldtality Foundation', 64, 1316);

  ctx.font = '22px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = '#8e8e93';
  ctx.fillText('Zero Runtime Errors Guaranteed • 100% Titanium Compatible', 64, 1360);

  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 16;
  texture.needsUpdate = true;
  return texture;
}

// Procedural Canvas Texture for Yellow 3M Post-It Pad
function createPostItTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // 3M Canary Yellow
  ctx.fillStyle = '#fff44f';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle top glue band
  ctx.fillStyle = '#f5e838';
  ctx.fillRect(0, 0, 512, 64);

  // Handwritten scribble notes
  ctx.fillStyle = '#1c1c1e';
  ctx.font = 'bold 44px -apple-system, "Comic Sans MS", cursive, sans-serif';
  ctx.fillText('TODO (URGENT):', 40, 60);

  ctx.font = '30px -apple-system, "Comic Sans MS", cursive, sans-serif';
  ctx.fillStyle = '#2c3e50';
  ctx.fillText('1. Fold past 7 (!?)', 40, 150);
  ctx.fillText('2. Ask Tim Cook about', 40, 230);
  ctx.fillText('   Titanium grade 5', 40, 280);
  ctx.fillText('3. Refill coffee mug ☕', 40, 370);
  ctx.fillText('4. Pet neighbor cat 🐱', 40, 450);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

export class Environment {
  public scene: THREE.Scene;
  public tablePosition: THREE.Vector3 = new THREE.Vector3(0, 1.2, 0);
  /** Biome currently shown (null before the first `setBiome`). */
  public currentBiome: BiomeKey | null = null;

  // Root Environment Groups for Seamless Biome Switching
  public commonTableGroup: THREE.Group = new THREE.Group();
  private biomes: { [K in BiomeKey]?: BiomeOf<K> } = {};

  // Table Props Level 1 (Garden)
  private mugGroup: THREE.Group | null = null;
  private mugWobbleTimer: number = 0;
  private mugWobbleIntensity: number = 1.0;
  private steamPuffs: THREE.Mesh[] = [];

  // Kitchen Aluminium Foil Roll Box on table (unlocked at score threshold)
  private foilBox: THREE.Object3D | null = null;
  private foilLip: THREE.Mesh | null = null;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    this.scene.add(this.commonTableGroup);

    this.buildTableBase();
    this.buildTableProps();
  }

  /** The biome for `key`, built (and added to the scene, hidden) on first use. */
  public biome<K extends BiomeKey>(key: K): BiomeOf<K> {
    const built = this.biomes as Partial<Record<BiomeKey, Biome>>;
    let b = built[key];
    if (!b) {
      b = BIOME_FACTORIES[key]();
      b.group.visible = false;
      this.scene.add(b.group);
      built[key] = b;
    }
    return b as BiomeOf<K>;
  }

  /** The biome for `key` if it has been built already (never builds). */
  public peekBiome<K extends BiomeKey>(key: K): BiomeOf<K> | undefined {
    return (this.biomes as Partial<Record<BiomeKey, Biome>>)[key] as BiomeOf<K> | undefined;
  }

  /** Keys of the biomes built so far (lazy-build bookkeeping, tests). */
  public get builtBiomes(): BiomeKey[] {
    return (Object.keys(this.biomes) as BiomeKey[]);
  }

  private get active(): Biome | undefined {
    return this.currentBiome ? this.peekBiome(this.currentBiome) : undefined;
  }

  /** Named accessors (tests, biome-specific gags). Building on access keeps them always valid. */
  get garden(): GardenBiome { return this.biome('garden'); }
  get terminal1(): Terminal1Biome { return this.biome('terminal1'); }
  get skyline(): SkylineBiome { return this.biome('skyline'); }
  get applePark(): AppleParkBiome { return this.biome('applePark'); }
  get hypeLab(): HypeLabBiome { return this.biome('hypeLab'); }
  get theCloud(): TheCloudBiome { return this.biome('theCloud'); }

  // Universal Table Base shared across biomes
  private buildTableBase() {
    const woodMat = createStylizedMaterial({ color: GOOSE_PALETTE.tableWood, map: woodTexture() });
    const darkWoodMat = createStylizedMaterial({ color: GOOSE_PALETTE.tableLegs });
    const placeholder: THREE.Object3D[] = [];

    // Tabletop planks
    const plankWidth = 0.45;
    const plankLength = 2.4;
    const plankThickness = 0.08;
    for (let i = -2; i <= 2; i++) {
      const plankGeo = new THREE.BoxGeometry(plankLength, plankThickness, plankWidth - 0.03);
      const plank = new THREE.Mesh(plankGeo, woodMat);
      plank.position.set(0, 1.16, i * plankWidth);
      plank.castShadow = true;
      plank.receiveShadow = true;
      this.commonTableGroup.add(plank);
      placeholder.push(plank);
    }

    // Table legs
    const legGeo = new THREE.BoxGeometry(0.12, 1.2, 0.12);
    const legCoords = [
      [-0.95, 0.6, -0.9],
      [0.95, 0.6, -0.9],
      [-0.95, 0.6, 0.9],
      [0.95, 0.6, 0.9]
    ];
    legCoords.forEach(([lx, ly, lz]) => {
      const leg = new THREE.Mesh(legGeo, darkWoodMat);
      leg.position.set(lx, ly, lz);
      leg.castShadow = true;
      this.commonTableGroup.add(leg);
      placeholder.push(leg);
    });

    // Cross braces
    const braceGeo = new THREE.BoxGeometry(0.08, 0.08, 1.8);
    const braceL = new THREE.Mesh(braceGeo, darkWoodMat);
    braceL.position.set(-0.95, 0.3, 0);
    const braceR = new THREE.Mesh(braceGeo, darkWoodMat);
    braceR.position.set(0.95, 0.3, 0);
    this.commonTableGroup.add(braceL, braceR);
    placeholder.push(braceL, braceR);

    // bpy folding table (top exactly at 1.20 m, same footprint as the planks) replaces the
    // procedural planks once it has loaded.
    modelLoader.swapIn(this.commonTableGroup, ASSETS.foldingTable, (table) => {
      table.name = 'folding_table';
    }, placeholder);

    // Origami dark green cutting mat on table for contrast with bright white paper
    const matGeo = new THREE.BoxGeometry(1.1, 0.006, 0.85);
    const matMat = createStylizedMaterial({ color: GOOSE_PALETTE.cuttingMat });
    const cuttingMat = new THREE.Mesh(matGeo, matMat);
    cuttingMat.position.set(0, 1.203, 0);
    cuttingMat.receiveShadow = true;
    this.commonTableGroup.add(cuttingMat);
  }

  /** Mug, book, post-its, apple and foil box: visible in every level. */
  private buildTableProps() {

    // --- LEVEL 1 TABLE PROPS ---
    // 1. Cozy rustic red enamel mug with handle, coffee and rising steam
    const mugGroup = new THREE.Group();
    mugGroup.position.set(0.72, 1.205, -0.55);

    const mugBodyGeo = new THREE.CylinderGeometry(0.1, 0.088, 0.22, 12);
    const mugMat = createStylizedMaterial({ color: GOOSE_PALETTE.mugEnamel });
    const mugMesh = new THREE.Mesh(mugBodyGeo, mugMat);
    mugMesh.position.y = 0.11;
    mugMesh.castShadow = true;
    mugGroup.add(mugMesh);

    // Mug handle
    const handleGeo = new THREE.TorusGeometry(0.065, 0.016, 6, 12, Math.PI);
    const handle = new THREE.Mesh(handleGeo, mugMat);
    handle.position.set(0.10, 0.11, 0);
    handle.rotation.z = -Math.PI / 2;
    mugGroup.add(handle);

    // Dark coffee inside the mug
    const coffeeGeo = new THREE.CylinderGeometry(0.088, 0.088, 0.02, 12);
    const coffeeMat = createStylizedMaterial({ color: GOOSE_PALETTE.mugCoffee });
    const coffee = new THREE.Mesh(coffeeGeo, coffeeMat);
    coffee.position.set(0, 0.20, 0);
    mugGroup.add(coffee);

    // Subtle steam puffs rising from coffee
    this.steamPuffs = [];
    const steamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25 });
    for (let i = 0; i < 3; i++) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.03 + i * 0.012, 6, 5), steamMat);
      puff.position.set((Math.random() - 0.5) * 0.04, 0.24 + i * 0.08, (Math.random() - 0.5) * 0.04);
      mugGroup.add(puff);
      this.steamPuffs.push(puff);
    }
    this.commonTableGroup.add(mugGroup);
    this.mugGroup = mugGroup;
    this.swapTableProp(mugGroup, ASSETS.props.table_mug, 2.2, [mugMesh, handle, coffee], -Math.PI / 2);

    // Coffee stain ring on the honey wood table next to the mug
    const stainGeo = new THREE.RingGeometry(0.082, 0.098, 24);
    stainGeo.rotateX(-Math.PI / 2);
    const stainMat = new THREE.MeshBasicMaterial({
      color: 0x5a381e,
      transparent: true,
      opacity: 0.38,
      side: THREE.DoubleSide
    });
    const stain = new THREE.Mesh(stainGeo, stainMat);
    stain.position.set(0.72, 1.202, -0.28);
    this.commonTableGroup.add(stain);

    // 2. Thick O'Reilly Parody Book 1: "Deploying Origami to Production"
    // Positioned closer & tilted pleasantly towards the player camera for crisp readability!
    const bookGroup = new THREE.Group();
    bookGroup.position.set(-0.52, 1.205, 0.16);
    bookGroup.rotation.set(-0.14, 0.12, 0.02);

    const pagesGeo = new THREE.BoxGeometry(0.32, 0.052, 0.44);
    const pagesMat = createStylizedMaterial({ color: 0xfcf8e3 });
    const pagesMesh = new THREE.Mesh(pagesGeo, pagesMat);
    pagesMesh.position.set(0.01, 0.026, 0);
    pagesMesh.castShadow = true;
    bookGroup.add(pagesMesh);

    const coverTex = createOReillyBookTexture();
    const coverGeo = new THREE.BoxGeometry(0.34, 0.008, 0.46);
    const coverSideMat = createStylizedMaterial({ color: 0x800020 });
    const coverTopMat = new THREE.MeshStandardMaterial({
      map: coverTex,
      roughness: 0.5,
      metalness: 0.05
    });
    const coverMaterials = [
      coverSideMat, coverSideMat, coverTopMat, coverSideMat, coverSideMat, coverSideMat
    ];
    const coverMesh = new THREE.Mesh(coverGeo, coverMaterials);
    coverMesh.position.set(0, 0.056, 0);
    coverMesh.castShadow = true;
    bookGroup.add(coverMesh);

    const spineGeo = new THREE.BoxGeometry(0.015, 0.058, 0.46);
    const spineMesh = new THREE.Mesh(spineGeo, coverSideMat);
    spineMesh.position.set(-0.17, 0.029, 0);
    bookGroup.add(spineMesh);
    this.commonTableGroup.add(bookGroup);
    // The parody cover stays readable as a decal on top of the GLB book.
    this.swapTableProp(bookGroup, ASSETS.props.table_book, 1.9, [pagesMesh, coverMesh, spineMesh], 0, coverTex);

    // 3. 3M Yellow Post-it Note Pad with urgent TODO notes
    const postItGroup = new THREE.Group();
    postItGroup.position.set(-0.36, 1.205, 0.48);
    postItGroup.rotation.y = -0.18;

    const postItTex = createPostItTexture();
    const postItGeo = new THREE.BoxGeometry(0.16, 0.018, 0.16);
    const postItSideMat = createStylizedMaterial({ color: 0xf5e838 });
    const postItTopMat = new THREE.MeshStandardMaterial({
      map: postItTex,
      roughness: 0.65,
      metalness: 0.0
    });
    const postItMaterials = [
      postItSideMat, postItSideMat, postItTopMat, postItSideMat, postItSideMat, postItSideMat
    ];
    const postItMesh = new THREE.Mesh(postItGeo, postItMaterials);
    postItMesh.position.y = 0.009;
    postItMesh.castShadow = true;
    postItGroup.add(postItMesh);
    this.commonTableGroup.add(postItGroup);
    this.swapTableProp(postItGroup, ASSETS.props.table_postit, 2.0, [postItMesh], 0, postItTex);

    // 4. Parody Bitten Apple
    const appleGroup = new THREE.Group();
    appleGroup.position.set(0.56, 1.205, 0.42);

    const appleMat = createStylizedMaterial({ color: 0x78c238 });
    const appleGeo = new THREE.SphereGeometry(0.065, 10, 8);
    appleGeo.scale(1, 0.92, 1);
    const appleMesh = new THREE.Mesh(appleGeo, appleMat);
    appleMesh.position.y = 0.065;
    appleMesh.castShadow = true;
    appleGroup.add(appleMesh);

    const stemGeo = new THREE.CylinderGeometry(0.004, 0.005, 0.038, 4);
    const stemMat = createStylizedMaterial({ color: 0x5d4037 });
    const appleStem = new THREE.Mesh(stemGeo, stemMat);
    appleStem.position.set(0, 0.135, 0);
    appleStem.rotation.z = 0.18;
    appleGroup.add(appleStem);

    const biteGeo = new THREE.SphereGeometry(0.032, 6, 6);
    const biteFleshMat = createStylizedMaterial({ color: 0xfef9e7 });
    const biteMesh = new THREE.Mesh(biteGeo, biteFleshMat);
    biteMesh.position.set(0.045, 0.075, 0.02);
    appleGroup.add(biteMesh);
    this.commonTableGroup.add(appleGroup);
    this.swapTableProp(appleGroup, ASSETS.props.table_apple, 1.6, [appleMesh, appleStem, biteMesh], 0.6);

    // Kitchen aluminium foil carton (shown once foil is unlocked): teal carton with a cream label
    // band, rounded silver roll ends and a crinkled foil lip hanging out of the tear-off slot.
    const foilBox = new THREE.Group();
    foilBox.name = 'foil_box';
    foilBox.position.set(-0.68, 1.205, -0.45);
    foilBox.rotation.y = 0.2;
    const cartonMat = createStylizedMaterial({ color: 0x2b8780 });
    const labelMat = createStylizedMaterial({ color: 0xfff1d6 });
    const stripeMat = createStylizedMaterial({ color: 0xf5b73b });
    const silverMat = new THREE.MeshStandardMaterial({ color: 0xdfe5ea, roughness: 0.28, metalness: 0.9 });
    const carton = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.085, 0.09), cartonMat);
    carton.position.y = 0.0425;
    carton.castShadow = true;
    carton.receiveShadow = true;
    const label = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, 0.092), labelMat);
    label.position.set(-0.04, 0.042, 0);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.01, 0.093), stripeMat);
    stripe.position.set(-0.04, 0.02, 0);
    foilBox.add(carton, label, stripe);
    for (const side of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.006, 16), silverMat);
      cap.rotation.z = Math.PI / 2;
      cap.position.set(side * 0.278, 0.044, 0);
      foilBox.add(cap);
    }
    this.commonTableGroup.add(foilBox);
    foilBox.visible = false;
    this.foilBox = foilBox;

    // Crinkled foil lip: a slightly bent, faceted strip coming out of the lid slot.
    const foilLipGeo = new THREE.PlaneGeometry(0.5, 0.07, 10, 2);
    const lp = foilLipGeo.attributes.position;
    for (let i = 0; i < lp.count; i++) {
      const x = lp.getX(i);
      lp.setZ(i, Math.sin(x * 38) * 0.004 + (lp.getY(i) < 0 ? -0.006 : 0.004));
    }
    foilLipGeo.computeVertexNormals();
    foilLipGeo.rotateX(-Math.PI / 2.6);
    const foilLipMat = new THREE.MeshStandardMaterial({
      color: 0xecf0f1,
      roughness: 0.25,
      metalness: 0.95,
      flatShading: true,
      side: THREE.DoubleSide
    });
    const foilLip = new THREE.Mesh(foilLipGeo, foilLipMat);
    foilLip.position.set(-0.68 + Math.sin(0.2) * 0.06, 1.29, -0.45 + Math.cos(0.2) * 0.06);
    foilLip.rotation.y = 0.2;
    foilLip.castShadow = true;
    foilLip.visible = false;
    this.commonTableGroup.add(foilLip);
    this.foilLip = foilLip;

  }



  /**
   * Replace a table prop's procedural meshes with its fal.ai GLB, scaled up to the game's
   * slightly oversized table scale. An optional `decal` texture is laid on the prop's top
   * face (parody book cover, TODO note).
   */
  private swapTableProp(
    group: THREE.Group,
    url: string,
    scale: number,
    placeholder: THREE.Object3D[],
    rotY = 0,
    decal?: THREE.Texture
  ) {
    modelLoader.swapIn(group, url, (model) => {
      model.scale.setScalar(scale);
      model.rotation.y = rotY;
      if (!decal) return;
      const box = boundsOf(model);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(size.x * 0.86, size.z * 0.86),
        new THREE.MeshStandardMaterial({ map: decal, roughness: 0.6, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2 })
      );
      plane.rotation.x = -Math.PI / 2;
      plane.position.set(center.x, box.max.y + 0.002, center.z);
      plane.receiveShadow = true;
      plane.name = 'table_prop_decal';
      // Lives in the group (not the scaled model) so the decal keeps its own size.
      group.add(plane);
    }, placeholder);
  }

  // Reveal or hide aluminium foil dispenser box on table based on unlock state
  public setFoilUnlocked(unlocked: boolean) {
    if (this.foilBox) this.foilBox.visible = unlocked;
    if (this.foilLip) this.foilLip.visible = unlocked;
  }

  // Wobble coffee mug on table when heavy folds occur
  public shakeMug(intensity: number = 1.0) {
    this.mugWobbleTimer = 0.65;
    this.mugWobbleIntensity = intensity;
  }





















  private updateTableProps(delta: number) {
    // Animate Coffee Mug Wobble & Rising Steam
    if (this.mugGroup) {
      if (this.mugWobbleTimer > 0) {
        this.mugWobbleTimer -= delta;
        const decay = Math.max(0, this.mugWobbleTimer / 0.65);
        const wobble = Math.sin(this.mugWobbleTimer * 42) * 0.16 * decay * this.mugWobbleIntensity;
        this.mugGroup.rotation.z = wobble;
        this.mugGroup.rotation.x = wobble * 0.6;
      } else {
        this.mugGroup.rotation.set(0, 0, 0);
      }

      this.steamPuffs.forEach((puff, idx) => {
        puff.position.y += (0.04 + idx * 0.015) * delta;
        puff.position.x += Math.sin(puff.position.y * 12) * 0.008 * delta;
        if (puff.position.y > 0.48) {
          puff.position.y = 0.24;
          puff.position.x = (Math.random() - 0.5) * 0.03;
        }
      });
    }
  }


  public getSpecialTargets(): SpecialTarget[] {
    return this.active?.specialTargets ?? [];
  }

  /**
   * Show the biome of a level (building it on first entry) and hide the others.
   * Atmosphere (sky, fog, lights, grade) is applied by the game.
   */
  public setBiome(key: BiomeKey) {
    const next = this.biome(key);
    for (const b of Object.values(this.biomes) as Biome[]) b.group.visible = b === next;
    this.currentBiome = key;
  }

  /** Garden gags that other systems trigger (overkill misses, airliner hits). */
  public triggerCarAlarm() {
    if (this.currentBiome === 'garden') this.garden.triggerCarAlarm();
  }

  public triggerFaintingSheep() {
    if (this.currentBiome === 'garden') this.garden.triggerFaintingSheep();
  }

  public update(delta: number) {
    this.updateTableProps(delta);
    this.active?.update(delta);
  }
}
