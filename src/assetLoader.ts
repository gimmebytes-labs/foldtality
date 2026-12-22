import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { applyRim } from './materials';

class ModelLoaderService {
  private loader = new GLTFLoader();
  private cache = new Map<string, THREE.Group>();
  private promises = new Map<string, Promise<THREE.Group>>();

  public async load(url: string): Promise<THREE.Group> {
    if (this.cache.has(url)) {
      return this.cache.get(url)!.clone();
    }

    if (this.promises.has(url)) {
      const scene = await this.promises.get(url)!;
      return scene.clone();
    }

    const p = new Promise<THREE.Group>((resolve, reject) => {
      this.loader.load(
        url,
        (gltf) => {
          this.applyStylizedStyle(gltf.scene);
          this.cache.set(url, gltf.scene);
          resolve(gltf.scene);
        },
        undefined,
        (error) => {
          console.warn(`[ModelLoader] Error loading ${url}:`, error);
          reject(error);
        }
      );
    });

    this.promises.set(url, p);
    const scene = await p;
    return scene.clone();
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
