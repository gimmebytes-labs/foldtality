import * as THREE from 'three';
import { createStylizedMaterial } from '../../materials';
import { glowTexture } from '../../textures';

/** Round, picture-book tree made from a trunk and a few faceted canopy blobs. */
export function makeToonTree(height: number, canopyColor: number, trunkColor = 0x6d4c38): THREE.Group {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(height * 0.05, height * 0.08, height * 0.55, 6),
    createStylizedMaterial({ color: trunkColor })
  );
  trunk.position.y = height * 0.27;
  trunk.castShadow = true;
  g.add(trunk);
  const leafMat = createStylizedMaterial({ color: canopyColor });
  const blobs: [number, number, number, number][] = [
    [0, 0.7, 0, 0.32],
    [0.18, 0.62, 0.08, 0.22],
    [-0.16, 0.6, -0.06, 0.24],
    [0.02, 0.86, 0.02, 0.2]
  ];
  for (const [x, y, z, r] of blobs) {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(height * r, 0), leafMat);
    m.position.set(x * height, y * height, z * height);
    m.castShadow = true;
    g.add(m);
  }
  return g;
}

/** Additive light cone used for stage spotlights and searchlights. */
export function makeLightCone(color: number, length: number, radius: number, opacity = 0.18): THREE.Mesh {
  const geo = new THREE.ConeGeometry(radius, length, 24, 1, true);
  geo.translate(0, -length / 2, 0);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false
  });
  return new THREE.Mesh(geo, mat);
}

/** Camera-facing glow sprite (beacons, lamps). */
export function makeGlow(color: number, size: number, opacity = 1): THREE.Sprite {
  const mat = new THREE.SpriteMaterial({
    map: glowTexture(),
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const s = new THREE.Sprite(mat);
  s.scale.setScalar(size);
  return s;
}
