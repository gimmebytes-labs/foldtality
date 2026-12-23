import * as THREE from 'three';
import { createStylizedMaterial } from '../../materials';
import { facadeTexture } from '../../textures';

/**
 * Level 2 city helpers (GIMME-90): instanced facade blocks and the mist sea that hides the
 * street far below the rooftops.
 */

export interface CityBlock {
  x: number;
  z: number;
  w: number;
  d: number;
  /** World Y of the block's foot and top. */
  bottom: number;
  top: number;
}

/** Window grid size in metres: one facade texture tile covers 6 m × 8 m of wall. */
const TILE = { w: 6, h: 8 };

/**
 * Facade material for a unit-box InstancedMesh. The window texture repeats per instance from
 * the instance scale (width on ±Z faces, depth on ±X faces, height everywhere), so every block
 * keeps square windows without a cloned texture per building.
 */
function facadeMaterial(variant: number): THREE.MeshStandardMaterial {
  const tex = facadeTexture(10 + variant, 0.25 + variant * 0.12);
  const mat = createStylizedMaterial({ color: 0xffffff, map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.85 });
  const rimCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    rimCompile.call(mat, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', /* glsl */ `#include <uv_vertex>
#ifdef USE_INSTANCING
{
  float facadeW = abs(normal.x) > 0.5 ? length(instanceMatrix[2].xyz) : length(instanceMatrix[0].xyz);
  vec2 facadeRep = max(vec2(1.0, 2.0), floor(vec2(facadeW / ${TILE.w.toFixed(1)}, length(instanceMatrix[1].xyz) / ${TILE.h.toFixed(1)}) + 0.5));
  #ifdef USE_MAP
    vMapUv = uv * facadeRep;
  #endif
  #ifdef USE_EMISSIVEMAP
    vEmissiveMapUv = uv * facadeRep;
  #endif
}
#endif`);
  };
  mat.customProgramCacheKey = () => 'stylized-rim-facade-instanced';
  mat.needsUpdate = true;
  return mat;
}

/** All blocks as 4 InstancedMeshes (one per facade variant) plus one for the roof caps. */
export function buildInstancedCity(blocks: CityBlock[], rnd: () => number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'city_instanced';
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const byVariant: CityBlock[][] = [[], [], [], []];
  blocks.forEach((b) => byVariant[Math.floor(rnd() * 4)].push(b));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  byVariant.forEach((list, v) => {
    if (!list.length) return;
    const inst = new THREE.InstancedMesh(unit, facadeMaterial(v), list.length);
    list.forEach((b, i) => {
      const h = b.top - b.bottom;
      inst.setMatrixAt(i, m.compose(pos.set(b.x, b.bottom + h / 2, b.z), q, scl.set(b.w, h, b.d)));
    });
    inst.name = `city_facade_${v}`;
    inst.computeBoundingSphere();
    g.add(inst);
  });
  const caps = new THREE.InstancedMesh(unit, createStylizedMaterial({ color: 0x3a3448 }), blocks.length);
  blocks.forEach((b, i) => caps.setMatrixAt(i, m.compose(pos.set(b.x, b.top + 0.4, b.z), q, scl.set(b.w * 1.02, 0.8, b.d * 1.02))));
  caps.name = 'city_caps';
  caps.computeBoundingSphere();
  g.add(caps);
  return g;
}

/** Soft, tileable cloud alpha (white blobs on black; alphaMap reads the green channel). */
function cloudAlpha(seed: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 18 + rnd() * 46;
    const a = 0.25 + rnd() * 0.45;
    // Draw wrapped copies so the tile repeats seamlessly.
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const grad = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        grad.addColorStop(0, `rgba(255,255,255,${a})`);
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export interface MistSea {
  group: THREE.Group;
  update(delta: number): void;
}

/**
 * Golden-hour cloud sea between the towers: an opaque mist floor plus two drifting cloud
 * layers above it, so the canyon reads as a sea of haze instead of a 90 m drop to the street.
 */
export function buildMistSea(y: number, color: number): MistSea {
  const g = new THREE.Group();
  g.name = 'mist_sea';
  const geo = new THREE.PlaneGeometry(760, 760);
  geo.rotateX(-Math.PI / 2);
  const layers: { mesh: THREE.Mesh; tex: THREE.Texture | null; speed: THREE.Vector2 }[] = [];
  const add = (dy: number, opacity: number, seed: number | null, tint: number, repeat: number, speed: THREE.Vector2) => {
    const tex = seed === null ? null : cloudAlpha(seed);
    if (tex) tex.repeat.set(repeat, repeat);
    const mat = new THREE.MeshBasicMaterial({
      color: tint, transparent: true, opacity, alphaMap: tex, depthWrite: false, fog: true
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, y + dy, -110);
    mesh.renderOrder = 2;
    mesh.name = `mist_sea_${dy}`;
    g.add(mesh);
    layers.push({ mesh, tex, speed });
  };
  const c = new THREE.Color(color);
  add(0, 0.97, null, color, 1, new THREE.Vector2());
  add(5, 0.85, 7, c.clone().lerp(new THREE.Color(0xffe2c8), 0.35).getHex(), 9, new THREE.Vector2(0.004, 0.0015));
  add(10, 0.7, 13, c.clone().lerp(new THREE.Color(0xfff0e0), 0.55).getHex(), 6, new THREE.Vector2(-0.003, 0.002));
  return {
    group: g,
    update(delta: number) {
      for (const l of layers) l.tex?.offset.addScaledVector(l.speed, delta);
    }
  };
}
