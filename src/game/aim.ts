import * as THREE from 'three';

/** Rotating lock-on ring drawn on top of the locked target. */
export class LockOnReticle {
  public readonly group = new THREE.Group();
  private mat: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene) {
    this.mat = new THREE.MeshBasicMaterial({
      color: 0x30d158, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthTest: false, toneMapped: false
    });
    this.group.add(new THREE.Mesh(new THREE.RingGeometry(1.6, 1.75, 40), this.mat));
    const tickGeo = new THREE.PlaneGeometry(0.22, 0.6);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const tick = new THREE.Mesh(tickGeo, this.mat);
      tick.position.set(Math.cos(a) * 2.05, Math.sin(a) * 2.05, 0);
      tick.rotation.z = a + Math.PI / 2;
      this.group.add(tick);
    }
    this.group.renderOrder = 20;
    this.group.visible = false;
    scene.add(this.group);
  }

  public hide() {
    this.group.visible = false;
  }

  /** Place the ring on `lock`, sized by target scale and camera distance. */
  public show(lock: THREE.Vector3, camera: THREE.Camera, color: number, scale: number) {
    this.mat.color.setHex(color);
    const dist = camera.position.distanceTo(lock);
    const distScale = THREE.MathUtils.clamp(dist / 18, 0.6, 3);
    this.group.scale.setScalar(scale * distScale * 0.6);
    this.group.visible = true;
    this.group.position.copy(lock);
    this.group.lookAt(camera.position);
    this.group.rotateZ(performance.now() * 0.0022);
  }
}

/**
 * iAim lead: yaw/pitch (degrees) that aim at the predicted intercept point of a target
 * moving along +X at `targetSpeed`, for a throw that travels at `flightSpeed`.
 */
export function leadAngles(from: THREE.Vector3, lock: THREE.Vector3, targetSpeed: number, flightSpeed: number) {
  const t = Math.max(0.05, from.distanceTo(lock) / flightSpeed);
  const px = lock.x + targetSpeed * t * 0.98;
  const py = lock.y + 0.5 * 9.81 * t * t * 0.25;
  const dx = px - from.x;
  const dy = py - from.y;
  const dz = lock.z - from.z;
  return {
    yaw: THREE.MathUtils.radToDeg(Math.atan2(-dx, -dz)),
    pitch: THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(Math.atan2(dy, Math.hypot(dx, dz))), 5, 80)
  };
}
