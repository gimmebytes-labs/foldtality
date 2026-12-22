import * as THREE from 'three';
import { createStylizedMaterial } from '../materials';

const MAX_DARTS = 28;
const DART_LIFE = 1.7;
const DART_GRAVITY = 3.2;
/** Contact radius of an auto-dart. */
export const DART_RADIUS = 0.35;

export interface Dart {
  index: number;
  alive: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
}

/** Slim paper dart pointing along +Z. */
function createDartGeometry(): THREE.BufferGeometry {
  const v = [
    0, 0, 0.32, -0.16, 0, -0.22, 0, 0.03, -0.14,
    0, 0, 0.32, 0, 0.03, -0.14, 0.16, 0, -0.22,
    0, 0, 0.32, 0, -0.07, -0.18, -0.16, 0, -0.22,
    0, 0, 0.32, 0.16, 0, -0.22, 0, -0.07, -0.18
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Paper Storm auto-darts: light projectiles fired along the aim without folding.
 * Pooled in one InstancedMesh; the game resolves their hits.
 */
export class DartVolley {
  public readonly mesh: THREE.InstancedMesh;
  public readonly darts: Dart[] = [];
  private cursor = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private one = new THREE.Vector3(1, 1, 1);
  private zero = new THREE.Vector3(0, 0, 0);
  private fwd = new THREE.Vector3(0, 0, 1);
  private dir = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    const mat = createStylizedMaterial({ color: 0xfff3d6, side: THREE.DoubleSide, emissive: 0xffc46b, emissiveIntensity: 0.35, rim: 2.2 });
    this.mesh = new THREE.InstancedMesh(createDartGeometry(), mat, MAX_DARTS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'paper-storm-darts';
    for (let i = 0; i < MAX_DARTS; i++) {
      this.darts.push({ index: i, alive: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0 });
      this.m.compose(this.zero, this.q.identity(), this.zero);
      this.mesh.setMatrixAt(i, this.m);
    }
    scene.add(this.mesh);
  }

  public get activeCount(): number {
    let n = 0;
    for (const d of this.darts) if (d.alive) n++;
    return n;
  }

  public fire(origin: THREE.Vector3, velocity: THREE.Vector3): Dart {
    const d = this.darts[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_DARTS;
    d.alive = true;
    d.pos.copy(origin);
    d.vel.copy(velocity);
    d.life = DART_LIFE;
    return d;
  }

  public kill(d: Dart) {
    d.alive = false;
  }

  public clear() {
    for (const d of this.darts) d.alive = false;
    this.update(0, null);
  }

  public update(delta: number, wind: THREE.Vector3 | null) {
    for (const d of this.darts) {
      if (d.alive) {
        d.life -= delta;
        d.vel.y -= DART_GRAVITY * delta;
        if (wind) d.vel.addScaledVector(wind, delta * 0.15);
        d.pos.addScaledVector(d.vel, delta);
        if (d.life <= 0 || d.pos.y < 0.05) d.alive = false;
      }
      if (d.alive) {
        this.dir.copy(d.vel).normalize();
        this.q.setFromUnitVectors(this.fwd, this.dir);
        this.m.compose(d.pos, this.q, this.one);
      } else {
        this.m.compose(this.zero, this.q.identity(), this.zero);
      }
      this.mesh.setMatrixAt(d.index, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
