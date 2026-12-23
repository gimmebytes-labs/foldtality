import * as THREE from 'three';
import type { SkyPreset } from '../../sky';

/**
 * The Cloud, neon night (GIMME-109): deep navy zenith, a violet glow over the cloud sea and a
 * cool moon. The key light is a soft front spot from the player's side (like Terminal 1), so
 * racks, cooling pod and the AGI core stay readable instead of turning into silhouettes.
 * LEDs, deck lights and the core glow carry the neon through bloom.
 */
export const THE_CLOUD_PRESET: SkyPreset = {
  zenith: 0x080b28,
  horizon: 0x5a3c9a,
  ground: 0x16163a,
  sunColor: 0xcfe6ff,
  sunDir: new THREE.Vector3(-0.42, 0.3, -0.86).normalize(),
  lightDir: new THREE.Vector3(0.26, 0.8, 0.54).normalize(),
  sunSize: 0.022,
  fogColor: 0x221f52,
  fogNear: 90,
  fogFar: 400,
  sunLight: 0xdfe6ff,
  sunIntensity: 1.65,
  hemiSky: 0x9aa4ff,
  hemiGround: 0x3a2c5e,
  hemiIntensity: 0.95,
  ambient: 0xc4cbff,
  ambientIntensity: 0.22,
  exposure: 1.08,
  cloudTint: 0xa89be0,
  cloudShadow: 0x3c3474,
  stars: 1,
  tiltShift: { amount: 3.5 },
  envIntensity: 0.55,
  // Teal rim against the violet night keeps drones, crane and swarm readable.
  rim: { color: 0xa8f4ff, strength: 0.42 },
  grade: {
    vignette: 0.4, saturation: 1.16, contrast: 1.1,
    shadowTint: 0x171a52, highlightTint: 0xd8f6ff, tintAmount: 0.13,
    bloomStrength: 0.66, bloomThreshold: 0.78, bloomRadius: 0.6, inkStrength: 0
  }
};
