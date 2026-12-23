import * as THREE from 'three';

export interface BurstOptions {
  count: number;
  color: THREE.ColorRepresentation;
  /** Second colour; each particle picks a random mix between `color` and `color2`. */
  color2?: THREE.ColorRepresentation;
  /** Launch speed in m/s (randomised ±40 %). */
  speed: number;
  /** Main launch direction (normalised internally). Default: straight up. */
  direction?: THREE.Vector3;
  /** 0 = tight jet along `direction`, 1 = full hemisphere around it. */
  spread?: number;
  gravity?: number;
  /** Lifetime in seconds (randomised ±30 %). */
  life?: number;
  /** Particle edge length in metres. */
  size?: number;
}

interface Particle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  rot: THREE.Euler;
  age: number;
  life: number;
  size: number;
  gravity: number;
}

/**
 * Pooled hit-reaction debris (glass shards, water droplets, embers, sparks, fur) for the
 * reactive biome props. One InstancedMesh, so a whole biome's bursts cost a single draw call.
 */
export class PropBurst {
  public readonly mesh: THREE.InstancedMesh;
  private particles: Particle[] = [];
  private next = 0;
  private readonly hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly tmp = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private readonly color = new THREE.Color();

  constructor(capacity = 160) {
    const geo = new THREE.TetrahedronGeometry(0.5, 0);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.name = 'prop_burst';
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.visible = false;
    for (let i = 0; i < capacity; i++) {
      this.mesh.setMatrixAt(i, this.hidden);
      this.mesh.setColorAt(i, this.color.set(0xffffff));
      this.particles.push({
        pos: new THREE.Vector3(), vel: new THREE.Vector3(), spin: new THREE.Vector3(), rot: new THREE.Euler(),
        age: 1, life: 0, size: 0, gravity: 0
      });
    }
  }

  /** Spawn `count` particles at `at` (in the parent group's space). */
  public emit(at: THREE.Vector3, o: BurstOptions) {
    const dir = (o.direction ?? new THREE.Vector3(0, 1, 0)).clone().normalize();
    const c1 = new THREE.Color(o.color);
    const c2 = new THREE.Color(o.color2 ?? o.color);
    const spread = o.spread ?? 0.6;
    for (let n = 0; n < o.count; n++) {
      const i = this.next;
      this.next = (this.next + 1) % this.particles.length;
      const p = this.particles[i];
      const jitter = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(2 * spread);
      p.pos.copy(at);
      p.vel.copy(dir).add(jitter).normalize().multiplyScalar(o.speed * (0.6 + Math.random() * 0.8));
      p.spin.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(18);
      p.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      p.age = 0;
      p.life = (o.life ?? 1.2) * (0.7 + Math.random() * 0.6);
      p.size = (o.size ?? 0.12) * (0.6 + Math.random() * 0.8);
      p.gravity = o.gravity ?? 9.8;
      this.mesh.setColorAt(i, this.color.copy(c1).lerp(c2, Math.random()));
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.visible = true;
  }

  public update(delta: number) {
    let dirty = false;
    this.particles.forEach((p, i) => {
      if (p.age >= p.life) return;
      dirty = true;
      p.age += delta;
      if (p.age >= p.life) {
        this.mesh.setMatrixAt(i, this.hidden);
        return;
      }
      p.vel.y -= p.gravity * delta;
      p.vel.multiplyScalar(1 - Math.min(1, delta * 0.6));
      p.pos.addScaledVector(p.vel, delta);
      p.rot.x += p.spin.x * delta;
      p.rot.y += p.spin.y * delta;
      p.rot.z += p.spin.z * delta;
      // Shrink out over the last 40 % of the lifetime.
      const k = THREE.MathUtils.clamp((p.life - p.age) / (p.life * 0.4), 0, 1);
      this.scale.setScalar(p.size * k);
      this.tmp.compose(p.pos, this.quat.setFromEuler(p.rot), this.scale);
      this.mesh.setMatrixAt(i, this.tmp);
    });
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
    else this.mesh.visible = false; // no draw call while idle
  }
}
