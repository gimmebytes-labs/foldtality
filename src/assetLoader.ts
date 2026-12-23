import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader, DRACO_GLTF_CONFIG } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { applyRim } from './materials';

const BASE = import.meta.env.BASE_URL;

/**
 * Every Draco + WebP GLB the game ships. Hard-surface models come from the bpy pipeline
 * (scripts/assets/manifest.json), organic props from fal.ai (public/assets/props/props.json).
 * Units are metres, pivot bottom-centre, front faces +Z.
 */
export const ASSETS = {
  iphoneDuo: `${BASE}assets/iphone_duo.glb`,
  appleParkRing: `${BASE}assets/apple_park_ring.glb`,
  keynoteStage: `${BASE}assets/keynote_stage.glb`,
  skylineKit: `${BASE}assets/skyline_kit.glb`,
  foldingTable: `${BASE}assets/folding_table.glb`,
  /** Origami bird family + courier drone (bpy, scripts/assets/models/bird_*.py, courier_drone.py). */
  birds: {
    crane: `${BASE}assets/bird_crane.glb`,
    pigeon: `${BASE}assets/bird_pigeon.glb`,
    seagull: `${BASE}assets/bird_seagull.glb`,
    swarm: `${BASE}assets/bird_swarm.glb`,
    courierDrone: `${BASE}assets/courier_drone.glb`
  },
  props: {
    table_mug: `${BASE}assets/props/table_mug.glb`,
    table_book: `${BASE}assets/props/table_book.glb`,
    table_apple: `${BASE}assets/props/table_apple.glb`,
    table_postit: `${BASE}assets/props/table_postit.glb`,
    neighbor_cottage: `${BASE}assets/props/neighbor_cottage.glb`,
    tree_apple: `${BASE}assets/props/tree_apple.glb`,
    tree_poplar: `${BASE}assets/props/tree_poplar.glb`,
    tree_round: `${BASE}assets/props/tree_round.glb`,
    sheep: `${BASE}assets/props/sheep.glb`,
    ginger_cat: `${BASE}assets/props/ginger_cat.glb`,
    kettle_grill: `${BASE}assets/props/kettle_grill.glb`,
    neighbor_car: `${BASE}assets/props/neighbor_car.glb`,
    rooftop_water_tank: `${BASE}assets/props/rooftop_water_tank.glb`,
    rooftop_ac_unit: `${BASE}assets/props/rooftop_ac_unit.glb`,
    rooftop_parapet: `${BASE}assets/props/rooftop_parapet.glb`,
    fl404_airliner: `${BASE}assets/props/fl404_airliner.glb`,
    blimp: `${BASE}assets/props/blimp.glb`,
    billboard: `${BASE}assets/props/billboard.glb`,
    suburb_townhouse: `${BASE}assets/props/suburb_townhouse.glb`,
    church_spire: `${BASE}assets/props/church_spire.glb`,
    // Terminal 1 ground vehicles (fal.ai, GIMME-97)
    baggage_tug: `${BASE}assets/props/baggage_tug.glb`,
    baggage_cart: `${BASE}assets/props/baggage_cart.glb`,
    follow_me_car: `${BASE}assets/props/follow_me_car.glb`,
    catering_truck: `${BASE}assets/props/catering_truck.glb`,
    // Hype Lab props (fal.ai, GIMME-97)
    robot_vacuum: `${BASE}assets/props/robot_vacuum.glb`,
    espresso_machine: `${BASE}assets/props/espresso_machine.glb`,
    foosball_table: `${BASE}assets/props/foosball_table.glb`,
    // The Cloud props (fal.ai, GIMME-97)
    agi_core: `${BASE}assets/props/agi_core.glb`,
    maintenance_bot: `${BASE}assets/props/maintenance_bot.glb`
  },
  /**
   * Set pieces for the three new main worlds (bpy, scripts/assets/models/t1_*, hl_*, cl_*).
   * Node names for animation (radar, fan, doors, LEDs, screens) are listed in scripts/assets/README.md.
   */
  worlds: {
    terminal1: {
      gateFacade: `${BASE}assets/t1_gate_facade.glb`,
      controlTower: `${BASE}assets/t1_control_tower.glb`,
      deckRailing: `${BASE}assets/t1_deck_railing.glb`,
      runwayLights: `${BASE}assets/t1_runway_lights.glb`,
      suitcaseKit: `${BASE}assets/t1_suitcase_kit.glb`,
      pushbackTug: `${BASE}assets/t1_pushback_tug.glb`
    },
    hypeLab: {
      officeShell: `${BASE}assets/hl_office_shell.glb`,
      deskKit: `${BASE}assets/hl_desk_kit.glb`,
      whiteboard: `${BASE}assets/hl_whiteboard.glb`,
      holoProjector: `${BASE}assets/hl_holo_projector.glb`
    },
    cloud: {
      serverRack: `${BASE}assets/cl_server_rack.glb`,
      coolingPod: `${BASE}assets/cl_cooling_pod.glb`,
      cloudIsland: `${BASE}assets/cl_cloud_island.glb`
    }
  },
  /** Simplified far-LOD props (scripts/assets/far-lod.mjs) for distant set dressing only. */
  far: {
    neighbor_cottage: `${BASE}assets/props/neighbor_cottage_far.glb`,
    suburb_townhouse: `${BASE}assets/props/suburb_townhouse_far.glb`,
    tree_apple: `${BASE}assets/props/tree_apple_far.glb`,
    tree_poplar: `${BASE}assets/props/tree_poplar_far.glb`,
    tree_round: `${BASE}assets/props/tree_round_far.glb`
  }
} as const;

export type AssetStatus = 'loading' | 'loaded' | 'failed';

class ModelLoaderService {
  private loader: GLTFLoader;
  private cache = new Map<string, THREE.Group>();
  private promises = new Map<string, Promise<THREE.Group>>();
  /** The URL registry, so tests and the console can reach assets no level loads yet. */
  public readonly assets = ASSETS;
  /** Per-URL load state, read by the asset smoke test and handy in the console. */
  public readonly status = new Map<string, AssetStatus>();

  constructor() {
    // glTF-only Draco decoder (wasm + wrapper from three/examples/jsm/libs/draco/gltf).
    // DRACOLoader references it via `new URL(..., import.meta.url)`, so Vite emits it as a
    // hashed bundle asset: production builds decode offline, no CDN involved.
    const draco = new DRACOLoader();
    draco.setDecoderPath(DRACO_GLTF_CONFIG);
    this.loader = new GLTFLoader();
    this.loader.setDRACOLoader(draco);
  }

  /** A fresh clone of the GLB scene. Geometry and materials are shared with the cache. */
  public load(url: string): Promise<THREE.Group> {
    const p = this.loadShared(url).then((scene) => scene.clone());
    this.track(p);
    return p;
  }

  /** Requests still in flight, including the callers' `.then` setup work. */
  private inflight = new Set<Promise<unknown>>();

  private track(p: Promise<unknown>) {
    this.inflight.add(p);
    const done = () => {
      // Let the caller's own .then (scene setup) run before the request counts as done.
      setTimeout(() => this.inflight.delete(p), 0);
    };
    p.then(done, done);
  }

  /** The cached GLB scene itself (do not add it to the scene graph; clone it instead). */
  public loadShared(url: string): Promise<THREE.Group> {
    const cached = this.cache.get(url);
    if (cached) return Promise.resolve(cached);
    const pending = this.promises.get(url);
    if (pending) return pending;

    this.status.set(url, 'loading');
    const p = new Promise<THREE.Group>((resolve, reject) => {
      this.loader.load(
        url,
        (gltf) => {
          this.applyStylizedStyle(gltf.scene);
          this.cache.set(url, gltf.scene);
          this.status.set(url, 'loaded');
          resolve(gltf.scene);
        },
        undefined,
        (error) => {
          this.status.set(url, 'failed');
          console.warn(`[ModelLoader] Error loading ${url}:`, error);
          reject(error);
        }
      );
    });
    this.promises.set(url, p);
    this.track(p);
    return p;
  }

  /**
   * Load a GLB into `parent`. The procedural `placeholder` children stay visible until the
   * model arrives and are removed once it does, so a failed load degrades gracefully.
   */
  public swapIn(
    parent: THREE.Object3D,
    url: string,
    setup: (model: THREE.Group) => void,
    placeholder: THREE.Object3D[] = []
  ): Promise<THREE.Group | null> {
    return this.load(url).then((model) => {
      setup(model);
      for (const p of placeholder) p.removeFromParent();
      parent.add(model);
      return model;
    }).catch(() => null);
  }

  /** Resolves once every requested asset has loaded or failed. */
  public async settled(): Promise<void> {
    while (this.inflight.size > 0) {
      await Promise.allSettled(this.inflight);
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  public report(): Record<string, AssetStatus> {
    return Object.fromEntries(this.status);
  }

  /**
   * Soft Stylized PBR: keep the GLB's own PBR materials (color, maps, roughness) and only
   * add shadows, correct texture color space and the shared rim light. Non-PBR materials
   * (unlit, Lambert) are left as authored.
   */
  public applyStylizedStyle(object: THREE.Object3D) {
    object.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (!mesh.material) return;
      for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const m = mat as THREE.MeshStandardMaterial;
        if (!m.isMeshStandardMaterial) continue;
        if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
        if (m.emissiveMap) m.emissiveMap.colorSpace = THREE.SRGBColorSpace;
        applyRim(m);
      }
    });
  }
}

export const modelLoader = new ModelLoaderService();

/** Bounding box of an object in its parent's space (call before adding it to a scaled parent). */
export function boundsOf(object: THREE.Object3D): THREE.Box3 {
  object.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(object);
}

/**
 * Instanced copies of every mesh under `source` (one InstancedMesh per mesh, so one draw call
 * per mesh). `transforms` place the whole source object; mesh transforms inside it are kept.
 * Optional `colors` tint each instance (multiplied with the material colour and map).
 */
export function instanceAll(source: THREE.Object3D, transforms: THREE.Matrix4[], colors?: THREE.Color[]): THREE.Group {
  const out = new THREE.Group();
  source.updateMatrixWorld(true);
  const rootInv = source.matrixWorld.clone().invert();
  source.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const local = rootInv.clone().multiply(mesh.matrixWorld);
    const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, transforms.length);
    const m = new THREE.Matrix4();
    transforms.forEach((t, i) => inst.setMatrixAt(i, m.multiplyMatrices(t, local)));
    if (colors) colors.forEach((c, i) => inst.setColorAt(i, c));
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.castShadow = mesh.castShadow;
    inst.receiveShadow = true;
    inst.name = `${mesh.name}_instanced`;
    out.add(inst);
  });
  return out;
}

/**
 * Mirror image (along local X) of a loaded model: geometry is cloned, flipped and its winding
 * reversed, so it can be instanced next to the original without negative instance scales
 * (which would break face culling). Materials stay shared.
 */
export function mirroredX(source: THREE.Object3D): THREE.Object3D {
  const copy = source.clone();
  const flip = new THREE.Matrix4().makeScale(-1, 1, 1);
  copy.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geo = mesh.geometry.clone();
    geo.applyMatrix4(flip);
    const index = geo.index;
    if (index) {
      for (let i = 0; i < index.count; i += 3) {
        const b = index.getX(i + 1);
        index.setX(i + 1, index.getX(i + 2));
        index.setX(i + 2, b);
      }
      index.needsUpdate = true;
    }
    mesh.geometry = geo;
    // Props are single-node GLBs; nested meshes only get their offset mirrored.
    if (mesh !== copy) mesh.position.x *= -1;
  });
  return copy;
}

/**
 * Prepare a GLB screen mesh for a `CanvasTexture` (flipY = true, GL convention: v = 0 at the
 * bottom). The bpy pipeline exports authored screen UVs (`stage_screen`, `screen_left` u 0–0.5,
 * `screen_right` u 0.5–1) in glTF convention (v = 0 at the top), so V is flipped once here.
 * Without TEXCOORD_0 (older GLBs) planar UVs come from the local X/Y bounds; `u0..u1` lets two
 * screens share one canvas. Safe to call twice.
 */
export function prepareScreenUv(mesh: THREE.Mesh, u0 = 0, u1 = 1) {
  const geo = mesh.geometry;
  if (geo.userData.screenUv) return;
  geo.userData.screenUv = true;
  const authored = geo.attributes.uv as THREE.BufferAttribute | undefined;
  if (authored) {
    for (let i = 0; i < authored.count; i++) authored.setY(i, 1 - authored.getY(i));
    authored.needsUpdate = true;
    return;
  }
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox!;
  const pos = geo.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) - min.x) / Math.max(1e-6, max.x - min.x);
    const v = (pos.getY(i) - min.y) / Math.max(1e-6, max.y - min.y);
    uv[i * 2] = u0 + u * (u1 - u0);
    uv[i * 2 + 1] = v;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
