import * as THREE from 'three';

/**
 * Soft Stylized PBR (Tidepost direction): warm, matte MeshStandardMaterial lit by the
 * sky-baked IBL (SkyEnvironment) plus a view-dependent rim/fresnel term, so silhouettes
 * read against the sky without black ink outlines.
 */

/** Rim light shared by every stylized material. Atmosphere sets it per biome. */
export const RIM_LIGHT = {
  color: { value: new THREE.Color(0xfff4e0) },
  strength: { value: 0.22 },
  power: { value: 2.6 }
};

export function setRimLight(color: THREE.ColorRepresentation, strength: number, power = 2.6) {
  RIM_LIGHT.color.value.set(color);
  RIM_LIGHT.strength.value = strength;
  RIM_LIGHT.power.value = power;
}

/** Default rim multiplier for scenery. Targets use RIM_BOOST_TARGET so they pop off the sky. */
export const RIM_BOOST_DEFAULT = 0.45;
export const RIM_BOOST_TARGET = 3.2;

const RIM_PARS = /* glsl */ `
uniform vec3 rimColor;
uniform float rimStrength;
uniform float rimPower;
uniform float rimBoost;
`;
const RIM_TERM = /* glsl */ `
{
  float rimNdV = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
  totalEmissiveRadiance += rimColor * pow(1.0 - rimNdV, rimPower) * rimStrength * rimBoost;
}
`;

/**
 * Add the rim/fresnel term to a MeshStandardMaterial (in place). Safe to call twice:
 * a second call only updates the boost.
 */
export function applyRim<T extends THREE.MeshStandardMaterial>(mat: T, boost = RIM_BOOST_DEFAULT): T {
  const existing = mat.userData.rimBoost as { value: number } | undefined;
  if (existing) {
    existing.value = boost;
    return mat;
  }
  const rimBoost = { value: boost };
  mat.userData.rimBoost = rimBoost;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.rimColor = RIM_LIGHT.color;
    shader.uniforms.rimStrength = RIM_LIGHT.strength;
    shader.uniforms.rimPower = RIM_LIGHT.power;
    shader.uniforms.rimBoost = rimBoost;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${RIM_PARS}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${RIM_TERM}`);
  };
  mat.customProgramCacheKey = () => 'stylized-rim';
  mat.needsUpdate = true;
  return mat;
}

/** Set the rim boost on every stylized material under `object` (e.g. a target bird). */
export function boostRim(object: THREE.Object3D, boost = RIM_BOOST_TARGET) {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) applyRim(m as THREE.MeshStandardMaterial, boost);
    }
  });
}

export interface StylizedMaterialOptions {
  color: THREE.ColorRepresentation;
  side?: THREE.Side;
  transparent?: boolean;
  opacity?: number;
  wireframe?: boolean;
  map?: THREE.Texture | null;
  emissive?: THREE.ColorRepresentation;
  emissiveMap?: THREE.Texture | null;
  emissiveIntensity?: number;
  /** Matte by default (0.82). Keep within ~0.78-0.85 for the clay-diorama look. */
  roughness?: number;
  metalness?: number;
  /** Rim multiplier (see RIM_BOOST_*). */
  rim?: number;
  flatShading?: boolean;
}

/** Warm, matte stylized PBR material with rim light. Replaces the old toon material. */
export function createStylizedMaterial(options: StylizedMaterialOptions): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: options.color,
    roughness: options.roughness ?? 0.82,
    metalness: options.metalness ?? 0,
    side: options.side ?? THREE.FrontSide,
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1.0,
    wireframe: options.wireframe ?? false,
    map: options.map ?? null,
    emissive: options.emissive ?? 0x000000,
    emissiveMap: options.emissiveMap ?? null,
    emissiveIntensity: options.emissiveIntensity ?? 1.0,
    flatShading: options.flatShading ?? false
  });
  return applyRim(mat, options.rim ?? RIM_BOOST_DEFAULT);
}

/**
 * Curated "British Countryside & Cottage Garden" Indie Color Palette
 */
export const GOOSE_PALETTE = {
  // World & Sky
  sky: 0x8fc2e8,
  skyHorizon: 0xc1def2,
  fog: 0xa9cde8,
  sunLight: 0xfff3db,
  hemiSky: 0xd8ebff,
  hemiGround: 0x6e8756,

  // Garden Lawn & Foliage
  grass: 0x6e935a,
  grassDark: 0x587a46,
  foliagePrimary: 0x527b42,
  foliageSecondary: 0x669152,
  foliageDark: 0x3d5f30,
  woodBark: 0x6d4c38,

  // Garden Table & Furniture
  tableWood: 0xc88f54,
  tableLegs: 0xa76f36,
  cuttingMat: 0x2e593a,
  mugEnamel: 0xcc3b3b,
  mugCoffee: 0x3c2718,

  // Architecture (Neighbor House & Fence)
  plasterWall: 0xe8dfcf,
  roofTiles: 0xa44535,
  roofTrim: 0x7a3024,
  woodFence: 0xd4be99,
  fencePosts: 0xbc9d75,
  neighborChimney: 0x8c3b2e,
  neighborDoor: 0x2b5268,
  windowFrame: 0xfdfdfd,
  windowGlass: 0x93b5cb,

  // Props & Vehicles
  carBlue: 0x2f6ab3,
  carWhiteRoof: 0xf4f1eb,
  carBumper: 0x95a5a6,
  carTire: 0x2c3e50,
  carLightYellow: 0xf1c40f,

  // Animals (Sheep & Birds)
  sheepWool: 0xf4f0e6,
  sheepWoolFainted: 0xe5e1d7,
  sheepFace: 0x262322,
  sheepLegs: 0x1e1c1b,

  pigeonGray: 0x768ca3,
  pigeonChest: 0x8a9db0,
  pigeonBeak: 0xf39c12,

  craneWhite: 0xf7f5f0,
  craneRedCrown: 0xd63031,
  craneBlackTips: 0x2d3436,

  seagullWhite: 0xffffff,
  seagullWing: 0xdfe6e9,
  seagullBeak: 0xf1c40f,

  airplaneFuselage: 0x2980b9,
  airplaneStripe: 0xe74c3c,
  airplaneWings: 0xecf0f1,

  satelliteGold: 0xf1c40f,
  satelliteGray: 0x34495e,

  // Origami Paper
  paperWhite: 0xfcfaee,
  paperFoldDark: 0xdfd9c8,
  paperFoilShine: 0xd5dbe0
};
