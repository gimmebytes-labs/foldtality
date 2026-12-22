import * as THREE from 'three';
import { applyRim, RIM_BOOST_TARGET } from '../materials';
import { ASSETS, modelLoader } from '../assetLoader';

/** One flock cluster: a loose knot of birds following a patrolling anchor. */
export interface SwarmClusterConfig {
  /** Start of the anchor along world X. */
  x: number;
  z: number;
  altitude: number;
  /** Anchor turns around at ±patrol m. */
  patrol: number;
  /** Anchor speed in m/s (sign = start direction). */
  speed: number;
  /** Birds in this cluster. */
  size: number;
  /** Cluster radius in metres (how tightly the birds fly together). */
  spread?: number;
}

export interface SwarmConfig {
  clusters: SwarmClusterConfig[];
  /** Paper tints (one is picked per bird). */
  palette: number[];
  /** Points per swarm bird before multipliers. */
  scoreValue: number;
}

/** Contact radius of one swarm bird. */
export const SWARM_BIRD_RADIUS = 0.75;
/** Base radius a falling bird knocks its neighbours out of the sky (folds add to it). */
export const SWARM_CHAIN_RADIUS = 1.5;
/** A falling bird drags neighbours along only for this long. */
const CHAIN_ACTIVE_SECONDS = 0.9;
/** Every link of a chain reaction knocks with a slightly smaller radius, so cascades end. */
const CHAIN_DECAY = 0.9;
const RESPAWN_SECONDS = 3.2;
const MAX_BIRDS = 24;

export type SwarmBirdState = 'flying' | 'falling' | 'gone';

export interface SwarmBird {
  index: number;
  cluster: number;
  state: SwarmBirdState;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  /** Slot inside the cluster. */
  offset: THREE.Vector3;
  wobble: number;
  heading: number;
  spin: THREE.Vector3;
  rot: THREE.Euler;
  /** Seconds since the bird was knocked (falling) or since it vanished (gone). */
  timer: number;
  /** Radius this falling bird still knocks neighbours with (0 = done). */
  knockRadius: number;
  /** Hit generation: the paper / dart / chain that started this cascade. */
  cascade: number;
  /** Respawn pop-in (0..1). */
  appear: number;
}

interface Anchor {
  pos: THREE.Vector3;
  speed: number;
  patrol: number;
  spread: number;
}

/**
 * Placeholder until the bpy swarm LOD (`bird_swarm.glb`) has loaded: a diamond body and two
 * swept wing triangles, facing +Z.
 */
function createSwarmBirdGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const wing: number[] = [];
  const tri = (a: number[], b: number[], c: number[], w: [number, number, number]) => {
    pos.push(...a, ...b, ...c);
    wing.push(...w);
  };
  // Body (top and bottom ridge).
  const nose = [0, 0, 0.55];
  const tail = [0, 0.04, -0.5];
  const top = [0, 0.14, 0.05];
  const bottom = [0, -0.1, 0.05];
  const l = [-0.12, 0, 0];
  const r = [0.12, 0, 0];
  tri(nose, l, top, [0, 0, 0]);
  tri(nose, top, r, [0, 0, 0]);
  tri(tail, top, l, [0, 0, 0]);
  tri(tail, r, top, [0, 0, 0]);
  tri(nose, bottom, l, [0, 0, 0]);
  tri(nose, r, bottom, [0, 0, 0]);
  tri(tail, l, bottom, [0, 0, 0]);
  tri(tail, bottom, r, [0, 0, 0]);
  // Wings: root on the body, tip swept back. aWing = 1 at the tip (full flap), 0 at the root.
  tri([-0.1, 0.02, 0.22], [-0.1, 0.02, -0.18], [-0.78, 0.06, -0.3], [0, 0, 1]);
  tri([0.1, 0.02, 0.22], [0.78, 0.06, -0.3], [0.1, 0.02, -0.18], [0, 1, 0]);
  // Little tail fan.
  tri([0, 0.04, -0.42], [-0.18, 0.06, -0.7], [0.18, 0.06, -0.7], [0, 0, 0]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Ambient swarm of origami birds: one InstancedMesh, wings flap in the vertex shader.
 * Birds fly in loose clusters, so a throw into a cluster knocks several down: a falling
 * bird drags its neighbours (within the knock radius) out of the sky with it.
 */
export class FlockSwarm {
  public readonly mesh: THREE.InstancedMesh;
  public birds: SwarmBird[] = [];
  public scoreValue = 60;
  /** Called for every bird a falling neighbour knocks down (chain reaction). */
  public onChainKnock?: (bird: SwarmBird, by: SwarmBird) => void;

  private anchors: Anchor[] = [];
  private material: THREE.MeshStandardMaterial;
  private time = { value: 0 };
  private phase: THREE.InstancedBufferAttribute;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private nextCascade = 1;

  constructor(scene: THREE.Scene) {
    const geo = createSwarmBirdGeometry();
    const phases = new Float32Array(MAX_BIRDS);
    for (let i = 0; i < MAX_BIRDS; i++) phases[i] = Math.random() * Math.PI * 2;
    this.phase = new THREE.InstancedBufferAttribute(phases, 1);
    geo.setAttribute('aPhase', this.phase);

    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0, side: THREE.DoubleSide, flatShading: true });
    applyRim(mat, RIM_BOOST_TARGET * 0.8);
    this.material = mat;
    const rimCompile = mat.onBeforeCompile;
    const time = this.time;
    mat.onBeforeCompile = (shader, renderer) => {
      rimCompile.call(mat, shader, renderer);
      shader.uniforms.uTime = time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aWing;\nattribute float aPhase;\nuniform float uTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float flap = sin(uTime * 11.0 + aPhase);
          transformed.y += aWing * flap * 0.42;
          transformed.x *= 1.0 - aWing * (0.5 + 0.5 * flap) * 0.18;`
        );
    };
    mat.customProgramCacheKey = () => 'swarm-flap-rim';
    mat.userData.swarm = true;

    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_BIRDS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.name = 'flock-swarm';
    // Seed instanceColor so the shader compiles with per-instance tint.
    this.mesh.setColorAt(0, new THREE.Color(0xffffff));
    scene.add(this.mesh);
    this.loadLod();
  }

  /**
   * Swap in the origami swarm LOD (24 tris, paper texture, crease AO in vertex colours).
   * The wing weight for the flap shader comes from each vertex's distance to the body axis,
   * so the GLB needs no custom attribute. Keeps the placeholder if the load fails.
   */
  private loadLod() {
    modelLoader.loadShared(ASSETS.birds.swarm).then((scene) => {
      let source: THREE.Mesh | undefined;
      scene.traverse((o) => { if (!source && (o as THREE.Mesh).isMesh) source = o as THREE.Mesh; });
      if (!source) return;
      scene.updateMatrixWorld(true);
      const geo = source.geometry.clone();
      geo.applyMatrix4(source.matrixWorld);
      const pos = geo.attributes.position;
      const wing = new Float32Array(pos.count);
      for (let i = 0; i < pos.count; i++) {
        const t = THREE.MathUtils.clamp((Math.abs(pos.getX(i)) - 0.1) / 0.7, 0, 1);
        wing[i] = t * t * (3 - 2 * t);
      }
      geo.setAttribute('aWing', new THREE.BufferAttribute(wing, 1));
      geo.setAttribute('aPhase', this.phase);
      const src = source.material as THREE.MeshStandardMaterial;
      if (src.map) {
        this.material.map = src.map;
        this.material.map.colorSpace = THREE.SRGBColorSpace;
      }
      this.material.vertexColors = !!geo.attributes.color;
      this.material.needsUpdate = true;
      const old = this.mesh.geometry;
      this.mesh.geometry = geo;
      old.dispose();
    }).catch(() => undefined);
  }

  /** Birds that can be hit right now. */
  public get aliveCount(): number {
    let n = 0;
    for (const b of this.birds) if (b.state === 'flying') n++;
    return n;
  }

  /** Load the level's swarm (or clear it with null). */
  public setLevel(config: SwarmConfig | null | undefined) {
    this.birds = [];
    this.anchors = [];
    this.mesh.count = 0;
    if (!config) return;
    this.scoreValue = config.scoreValue;
    const color = new THREE.Color();
    let index = 0;
    config.clusters.forEach((c, ci) => {
      const spread = c.spread ?? 1.6;
      this.anchors.push({ pos: new THREE.Vector3(c.x, c.altitude, c.z), speed: c.speed, patrol: c.patrol, spread });
      for (let k = 0; k < c.size && index < MAX_BIRDS; k++, index++) {
        // Golden-angle slots: an even, loose disc so neighbours sit ~1-1.5 m apart.
        const a = k * 2.399;
        const rr = spread * Math.sqrt((k + 0.5) / c.size);
        const offset = new THREE.Vector3(Math.cos(a) * rr * 1.25, Math.sin(a) * rr * 0.55, Math.sin(a * 1.7) * rr * 0.6);
        const bird: SwarmBird = {
          index, cluster: ci, state: 'flying',
          pos: new THREE.Vector3(), vel: new THREE.Vector3(), offset,
          wobble: Math.random() * Math.PI * 2,
          heading: c.speed >= 0 ? Math.PI / 2 : -Math.PI / 2,
          spin: new THREE.Vector3(), rot: new THREE.Euler(),
          timer: 0, knockRadius: 0, cascade: 0, appear: 1
        };
        this.birds.push(bird);
        color.set(config.palette[index % config.palette.length]);
        this.mesh.setColorAt(index, color);
      }
    });
    this.mesh.count = this.birds.length;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.update(0);
  }

  /** Flying birds whose contact sphere overlaps the sphere at `pos` (closest first). */
  public hitTest(pos: THREE.Vector3, radius: number): SwarmBird[] {
    const out: { b: SwarmBird; d: number }[] = [];
    for (const b of this.birds) {
      if (b.state !== 'flying' || b.appear < 0.6) continue;
      const d = b.pos.distanceTo(pos);
      if (d < SWARM_BIRD_RADIUS + radius) out.push({ b, d });
    }
    return out.sort((x, y) => x.d - y.d).map((o) => o.b);
  }

  /**
   * Knock a bird out of the sky. `knockRadius` is how far it drags neighbours down
   * (0 = no chain reaction). Returns false if it was not flying.
   */
  public knock(bird: SwarmBird, impact: THREE.Vector3, knockRadius: number, cascade = 0): boolean {
    if (bird.state !== 'flying') return false;
    bird.state = 'falling';
    bird.timer = 0;
    bird.knockRadius = knockRadius;
    bird.cascade = cascade || this.nextCascade++;
    bird.vel.copy(impact).multiplyScalar(0.25);
    bird.vel.y = Math.max(bird.vel.y * 0.2, 2.5);
    bird.spin.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 6, 6 + Math.random() * 6);
    bird.rot.set(0, bird.heading, 0);
    return true;
  }

  public update(delta: number) {
    this.time.value += delta;
    for (const a of this.anchors) {
      a.pos.x += a.speed * delta;
      if (a.pos.x > a.patrol && a.speed > 0) a.speed = -a.speed;
      else if (a.pos.x < -a.patrol && a.speed < 0) a.speed = -a.speed;
    }

    for (const b of this.birds) {
      const anchor = this.anchors[b.cluster];
      if (b.state === 'flying') {
        b.wobble += delta * 1.3;
        b.appear = Math.min(1, b.appear + delta * 1.8);
        this.tmp.set(
          Math.sin(b.wobble + b.index) * 0.35,
          Math.sin(b.wobble * 1.6 + b.index * 0.7) * 0.25,
          Math.cos(b.wobble * 0.8 + b.index) * 0.3
        );
        b.pos.copy(anchor.pos).add(b.offset).add(this.tmp);
        const target = anchor.speed >= 0 ? Math.PI / 2 : -Math.PI / 2;
        b.heading += (target - b.heading) * Math.min(1, delta * 3.5);
        b.rot.set(Math.sin(b.wobble * 1.6) * 0.12, b.heading, Math.sin(b.wobble) * 0.18);
      } else if (b.state === 'falling') {
        b.timer += delta;
        b.vel.y -= 9.8 * 0.75 * delta;
        b.vel.x *= 0.985;
        b.vel.z *= 0.985;
        b.pos.addScaledVector(b.vel, delta);
        b.rot.x += b.spin.x * delta;
        b.rot.y += b.spin.y * delta;
        b.rot.z += b.spin.z * delta;
        if (b.knockRadius > 0 && b.timer < CHAIN_ACTIVE_SECONDS) this.knockNeighbours(b);
        if (b.pos.y < 0.3 || b.timer > 3) {
          b.state = 'gone';
          b.timer = 0;
        }
      } else {
        b.timer += delta;
        if (b.timer > RESPAWN_SECONDS) {
          b.state = 'flying';
          b.appear = 0;
          b.knockRadius = 0;
        }
      }

      const scale = b.state === 'gone' ? 0 : b.state === 'flying' ? 1.15 * easeOutBack(b.appear) : 1.15;
      this.q.setFromEuler(b.rot);
      this.s.setScalar(Math.max(0.0001, scale));
      this.m.compose(b.pos, this.q, this.s);
      this.mesh.setMatrixAt(b.index, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  private knockNeighbours(faller: SwarmBird) {
    for (const n of this.birds) {
      if (n === faller || n.state !== 'flying' || n.appear < 0.6) continue;
      if (n.pos.distanceTo(faller.pos) > faller.knockRadius) continue;
      this.knock(n, faller.vel, faller.knockRadius * CHAIN_DECAY, faller.cascade);
      this.onChainKnock?.(n, faller);
    }
  }
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}
