import * as THREE from 'three';
import type { SkyPreset } from '../../sky';

/**
 * Hype Lab interior light (GIMME-104): warm evening office under ceiling light strips, with
 * coral/teal neon accents. The "sky" is never seen from inside the closed room; its colours
 * only feed the baked IBL (warm lamp horizon, violet night above, oak floor below) and the
 * city silhouette in the intro flyover.
 */
export const HYPE_LAB_PRESET: SkyPreset = {
  zenith: 0x2c2552,
  horizon: 0xd98a7a,
  ground: 0x6a4632,
  sunColor: 0xffd9a8,
  sunDir: new THREE.Vector3(0.2, 0.25, -0.95).normalize(),
  // Key light from the ceiling strips over the open front: lights the room, the desks and
  // the targets from the player's side. Ceiling, glass and the front wall cast no shadows.
  lightDir: new THREE.Vector3(0.22, 0.86, 0.46).normalize(),
  sunSize: 0.0,
  fogColor: 0x2e2442,
  fogNear: 55,
  fogFar: 220,
  sunLight: 0xfff0dc,
  sunIntensity: 1.85,
  hemiSky: 0xfff1e2,
  hemiGround: 0x7a5a50,
  hemiIntensity: 0.95,
  ambient: 0xffeede,
  ambientIntensity: 0.24,
  exposure: 1.02,
  cloudTint: 0xa08cc4,
  cloudShadow: 0x4a3a6a,
  stars: 0.4,
  tiltShift: { amount: 3.5 },
  envIntensity: 0.55,
  // Cool teal rim against the warm room keeps drones and swarm readable.
  rim: { color: 0xbff5ee, strength: 0.34 },
  grade: {
    vignette: 0.36, saturation: 1.14, contrast: 1.08,
    shadowTint: 0x2a1f5a, highlightTint: 0xffe2c4, tintAmount: 0.13,
    bloomStrength: 0.5, bloomThreshold: 0.84, bloomRadius: 0.55, inkStrength: 0
  }
};
