import * as THREE from 'three';
import type { WindConfig } from '../levels';

const CALM: WindConfig = { base: 0, gust: 0, frequency: 0.1 };
const STREAK_COUNT = 60;

/** Gusty wind per level plus additive streaks that make it visible. */
export class WindField {
  public readonly wind = new THREE.Vector3();
  private time = 0;
  private streaks: THREE.InstancedMesh;
  private data: { pos: THREE.Vector3; len: number }[] = [];
  private matrix = new THREE.Matrix4();
  private quat = new THREE.Quaternion();
  private scale = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    const geo = new THREE.PlaneGeometry(1, 0.035);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    });
    this.streaks = new THREE.InstancedMesh(geo, mat, STREAK_COUNT);
    this.streaks.frustumCulled = false;
    for (let i = 0; i < STREAK_COUNT; i++) {
      this.data.push({
        pos: new THREE.Vector3((Math.random() - 0.5) * 60, 2 + Math.random() * 26, -4 - Math.random() * 30),
        len: 1.5 + Math.random() * 3
      });
    }
    scene.add(this.streaks);
  }

  public update(delta: number, config: WindConfig | undefined) {
    const w = config ?? CALM;
    this.time += delta;
    const t = this.time;
    const gust = Math.sin(t * Math.PI * 2 * w.frequency) * 0.7 + Math.sin(t * Math.PI * 2 * w.frequency * 2.7 + 1.3) * 0.3;
    this.wind.set(w.base + gust * w.gust, 0, Math.cos(t * 0.37) * w.gust * 0.25);

    // Visible wind streaks scaled by wind strength.
    const strength = Math.min(1, Math.abs(this.wind.x) / 5);
    (this.streaks.material as THREE.MeshBasicMaterial).opacity = strength * 0.35;
    this.streaks.visible = strength > 0.08;
    if (!this.streaks.visible) return;
    for (let i = 0; i < this.data.length; i++) {
      const d = this.data[i];
      d.pos.x += this.wind.x * delta * 4;
      if (d.pos.x > 32) d.pos.x = -32;
      if (d.pos.x < -32) d.pos.x = 32;
      this.scale.set(d.len * (0.4 + strength), 1, 1);
      this.matrix.compose(d.pos, this.quat, this.scale);
      this.streaks.setMatrixAt(i, this.matrix);
    }
    this.streaks.instanceMatrix.needsUpdate = true;
  }
}
