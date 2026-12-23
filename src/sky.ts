import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createStylizedMaterial } from './materials';
import { glowTexture } from './textures';
import type { PostFXGrade } from './postfx';
import { isFastRenderMode } from './renderQuality';
import type { SkyKey } from './levels';
import { HYPE_LAB_PRESET } from './models/biomes/hypeLabPreset';
import { THE_CLOUD_PRESET } from './models/biomes/theCloudPreset';

/** Per-level atmosphere: sky gradient, sun, fog, light rig and color grade. */
export interface SkyPreset {
  zenith: number;
  horizon: number;
  ground: number;
  sunColor: number;
  sunDir: THREE.Vector3;
  /** Direction of the shadow-casting key light (omit = follow sunDir). */
  lightDir?: THREE.Vector3;
  sunSize: number;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  sunLight: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  ambient: number;
  ambientIntensity: number;
  exposure: number;
  cloudTint: number;
  cloudShadow: number;
  stars: number;
  grade: PostFXGrade;
  /** Table-view tilt-shift blur strength in pixels at the frame edge (omit = off). */
  tiltShift?: { amount: number };
  /** Image-based lighting from this sky for every stylized PBR surface (omit = off). */
  envIntensity?: number;
  /** Rim/fresnel light that keeps silhouettes (targets above all) readable against the sky. */
  rim: { color: number; strength: number };
}

export const SKY_PRESETS: Record<SkyKey, SkyPreset> = {
  // Warm late-morning English garden.
  garden: {
    zenith: 0x2f86e0,
    horizon: 0xa9d6f5,
    ground: 0x9cc48a,
    sunColor: 0xfff4d6,
    sunDir: new THREE.Vector3(0.45, 0.62, -0.64).normalize(),
    sunSize: 0.035,
    fogColor: 0xb4daf3,
    fogNear: 110,
    fogFar: 420,
    sunLight: 0xfff0d4,
    sunIntensity: 2.1,
    hemiSky: 0xd8ecff,
    hemiGround: 0x7c9a5c,
    hemiIntensity: 0.95,
    ambient: 0xfff8ee,
    ambientIntensity: 0.2,
    exposure: 1.05,
    cloudTint: 0xffffff,
    cloudShadow: 0xb9cde6,
    stars: 0,
    tiltShift: { amount: 4.5 },
    envIntensity: 0.6,
    rim: { color: 0xfff1d8, strength: 0.2 },
    grade: {
      vignette: 0.28, saturation: 1.2, contrast: 1.1,
      shadowTint: 0x3c4a7a, highlightTint: 0xfff0d2, tintAmount: 0.12,
      bloomStrength: 0.22, bloomThreshold: 0.98, bloomRadius: 0.45, inkStrength: 0
    }
  },
  // Blue hour over Terminal 1: cobalt zenith, a last peach afterglow behind the runway, warm gate
  // glass and runway lights. The key light comes from the deck floodlights in front, so the apron
  // vehicles stay readable instead of turning into silhouettes against the afterglow.
  terminal1: {
    zenith: 0x18265e,
    horizon: 0xe6a08e,
    ground: 0x262c4a,
    sunColor: 0xffb08a,
    sunDir: new THREE.Vector3(0.52, 0.035, -0.85).normalize(),
    lightDir: new THREE.Vector3(-0.32, 0.78, 0.54).normalize(),
    sunSize: 0.045,
    fogColor: 0x6e7cb4,
    fogNear: 85,
    fogFar: 390,
    sunLight: 0xffe6cf,
    sunIntensity: 1.7,
    hemiSky: 0x93a8ff,
    hemiGround: 0x4a4260,
    hemiIntensity: 0.95,
    ambient: 0xc9d2ff,
    ambientIntensity: 0.22,
    exposure: 1.08,
    cloudTint: 0xf0c0c6,
    cloudShadow: 0x6b72a8,
    stars: 0.45,
    tiltShift: { amount: 4 },
    envIntensity: 0.6,
    rim: { color: 0xc4d4ff, strength: 0.36 },
    grade: {
      vignette: 0.36, saturation: 1.15, contrast: 1.1,
      shadowTint: 0x1a2252, highlightTint: 0xffe0c4, tintAmount: 0.14,
      bloomStrength: 0.55, bloomThreshold: 0.8, bloomRadius: 0.6, inkStrength: 0
    }
  },
  // Golden-hour downtown rooftop: long orange light, glowing windows.
  skyline: {
    zenith: 0x2b3f86,
    horizon: 0xff9a5a,
    ground: 0x3a2f4a,
    sunColor: 0xffc27a,
    sunDir: new THREE.Vector3(-0.62, 0.16, -0.77).normalize(),
    sunSize: 0.06,
    fogColor: 0xe9967a,
    fogNear: 60,
    fogFar: 340,
    sunLight: 0xffb070,
    sunIntensity: 2.3,
    hemiSky: 0x9fb2ff,
    hemiGround: 0x6b4a52,
    hemiIntensity: 0.75,
    ambient: 0xffd9c0,
    ambientIntensity: 0.18,
    exposure: 1.0,
    cloudTint: 0xffc6a0,
    cloudShadow: 0xd9a6a0,
    stars: 0,
    tiltShift: { amount: 4 },
    envIntensity: 0.75,
    rim: { color: 0xffc89a, strength: 0.26 },
    grade: {
      vignette: 0.38, saturation: 1.2, contrast: 1.1,
      shadowTint: 0x2c2a6a, highlightTint: 0xffd2a0, tintAmount: 0.18,
      bloomStrength: 0.5, bloomThreshold: 0.85, bloomRadius: 0.6, inkStrength: 0
    }
  },
  // Keynote twilight over Cupertino: deep indigo sky, magenta horizon, stage lights.
  applePark: {
    zenith: 0x0b0d2e,
    horizon: 0xc04a8c,
    ground: 0x1a1430,
    sunColor: 0x9a4a8a,
    sunDir: new THREE.Vector3(-0.55, 0.04, -0.83).normalize(),
    // The afterglow sits behind the stage, which backlit the boss into a flat dark slab
    // (GIMME-86/88 M6 check). The key light is a warm-neutral front spot from the FOH truss.
    lightDir: new THREE.Vector3(0.3, 0.8, 0.52).normalize(),
    sunSize: 0.03,
    fogColor: 0x4a2a66,
    fogNear: 70,
    fogFar: 330,
    sunLight: 0xfff1e4,
    sunIntensity: 2.1,
    hemiSky: 0xa8a8e8,
    hemiGround: 0x3a3048,
    hemiIntensity: 0.6,
    ambient: 0xd8d4f0,
    ambientIntensity: 0.2,
    exposure: 1.05,
    cloudTint: 0xd59ad8,
    cloudShadow: 0x5a4c82,
    stars: 1,
    tiltShift: { amount: 3.5 },
    // The magenta horizon dominates the baked IBL; at 0.9 it dyed the wooden table red.
    envIntensity: 0.5,
    rim: { color: 0xe4ecff, strength: 0.42 },
    grade: {
      vignette: 0.42, saturation: 1.18, contrast: 1.12,
      shadowTint: 0x1d1650, highlightTint: 0xffeef0, tintAmount: 0.1,
      bloomStrength: 0.6, bloomThreshold: 0.78, bloomRadius: 0.6, inkStrength: 0
    }
  },
  // Neon-evening start-up office interior (GIMME-104).
  hypeLab: HYPE_LAB_PRESET,
  // Neon night over the cloud-island data centre (GIMME-109).
  theCloud: THE_CLOUD_PRESET
};

/** Gradient sky dome with a soft sun disc and optional star field. */
export class SkyDome {
  public mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene) {
    this.material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        zenith: { value: new THREE.Color() },
        horizon: { value: new THREE.Color() },
        ground: { value: new THREE.Color() },
        sunColor: { value: new THREE.Color() },
        sunDir: { value: new THREE.Vector3(0, 1, 0) },
        sunSize: { value: 0.04 },
        stars: { value: 0 },
        time: { value: 0 }
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 zenith;
        uniform vec3 horizon;
        uniform vec3 ground;
        uniform vec3 sunColor;
        uniform vec3 sunDir;
        uniform float sunSize;
        uniform float stars;
        uniform float time;
        varying vec3 vDir;

        float hash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col = mix(horizon, zenith, pow(smoothstep(0.0, 1.0, h), 0.55));
          col = mix(col, ground, smoothstep(0.0, -0.25, h));
          // Horizon haze band
          col += horizon * 0.08 * exp(-abs(h) * 18.0);

          float sd = dot(d, normalize(sunDir));
          float disc = smoothstep(1.0 - sunSize * 0.12, 1.0 - sunSize * 0.08, sd);
          float glow = pow(max(sd, 0.0), 24.0) * 0.35 + pow(max(sd, 0.0), 4.0) * 0.07;
          col += sunColor * (glow + disc * 1.6);

          if (stars > 0.0 && h > 0.05) {
            vec3 cell = floor(d * 220.0);
            float s = hash(cell);
            float twinkle = 0.6 + 0.4 * sin(time * 2.0 + s * 40.0);
            col += vec3(step(0.9965, s) * twinkle * stars * smoothstep(0.05, 0.4, h)) * 1.4;
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 24), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
    scene.add(this.mesh);
  }

  public apply(p: SkyPreset) {
    const u = this.material.uniforms;
    (u.zenith.value as THREE.Color).setHex(p.zenith);
    (u.horizon.value as THREE.Color).setHex(p.horizon);
    (u.ground.value as THREE.Color).setHex(p.ground);
    (u.sunColor.value as THREE.Color).setHex(p.sunColor);
    (u.sunDir.value as THREE.Vector3).copy(p.sunDir);
    u.sunSize.value = p.sunSize;
    u.stars.value = p.stars;
  }

  public update(camera: THREE.Camera) {
    this.mesh.position.copy(camera.position);
    this.material.uniforms.time.value = performance.now() * 0.001;
  }
}

/**
 * Procedural cumulus clouds: every cloud is one merged, smooth mesh of icosphere puffs with
 * a flattened base. A per-vertex height value (`aShade`) blends the shadow tint at the base
 * into the lit top in the shader, so clouds read soft and round instead of as separate,
 * differently coloured balls. One draw call per cloud.
 */
export class CloudField {
  public group = new THREE.Group();
  private clouds: { obj: THREE.Object3D; speed: number }[] = [];
  private material: THREE.MeshStandardMaterial;
  private uniforms = { cloudTop: { value: new THREE.Color(0xffffff) }, cloudBase: { value: new THREE.Color(0xdfe8f5) } };
  /** Low, soft mist banks at flight altitude: parallax for the aim view, the sheet flies through them. */
  private mist: { sprite: THREE.Sprite; speed: number; radius: number }[] = [];
  private mistMat: THREE.SpriteMaterial;

  constructor(scene: THREE.Scene, count = 16) {
    // Strong self-illumination keeps the shaded side soft and bright instead of grey rock.
    this.material = createStylizedMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.42, roughness: 0.95 });
    const rimCompile = this.material.onBeforeCompile;
    const uniforms = this.uniforms;
    this.material.onBeforeCompile = (shader, renderer) => {
      rimCompile.call(this.material, shader, renderer);
      shader.uniforms.cloudTop = uniforms.cloudTop;
      shader.uniforms.cloudBase = uniforms.cloudBase;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aShade;\nvarying float vShade;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShade = aShade;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 cloudTop;\nuniform vec3 cloudBase;\nvarying float vShade;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 cloudCol = mix(cloudBase, cloudTop, smoothstep(0.0, 0.85, vShade));
          diffuseColor.rgb *= cloudCol;`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= cloudCol;');
    };
    this.material.customProgramCacheKey = () => 'cloud-shade-rim';

    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const m = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      const puffs = 4 + Math.floor(rnd() * 4);
      const parts: THREE.BufferGeometry[] = [];
      for (let j = 0; j < puffs; j++) {
        const r = 2.2 + rnd() * 2.4;
        // Middle puffs sit higher and larger: a cumulus crown over a wide base.
        const mid = 1 - Math.abs(j - (puffs - 1) / 2) / Math.max(1, puffs / 2);
        const geo = new THREE.IcosahedronGeometry(r * (0.85 + mid * 0.3), 3);
        m.compose(
          new THREE.Vector3((j - puffs / 2) * r * 0.95 + rnd() * 2, rnd() * r * 0.4 + mid * r * 0.45, rnd() * 3 - 1.5),
          new THREE.Quaternion(),
          new THREE.Vector3(1, 0.78, 0.9)
        );
        geo.applyMatrix4(m);
        geo.deleteAttribute('uv');
        parts.push(geo);
      }
      const geo = mergeGeometries(parts)!;
      for (const p of parts) p.dispose();
      geo.computeBoundingBox();
      const bb = geo.boundingBox!;
      const pos = geo.attributes.position;
      const nrm = geo.attributes.normal;
      // Flat-ish base: squash everything below the base line, normals there face down.
      const baseY = bb.min.y + (bb.max.y - bb.min.y) * 0.22;
      const shade = new Float32Array(pos.count);
      for (let k = 0; k < pos.count; k++) {
        let y = pos.getY(k);
        if (y < baseY) {
          y = baseY - (baseY - y) * 0.25;
          pos.setY(k, y);
          const n = new THREE.Vector3(nrm.getX(k), nrm.getY(k), nrm.getZ(k));
          n.y = Math.min(n.y, -0.6);
          n.normalize();
          nrm.setXYZ(k, n.x, n.y, n.z);
        }
        shade[k] = THREE.MathUtils.clamp((y - baseY) / (bb.max.y - baseY), 0, 1);
      }
      geo.setAttribute('aShade', new THREE.BufferAttribute(shade, 1));
      const cloud = new THREE.Mesh(geo, this.material);
      cloud.castShadow = false;
      cloud.receiveShadow = false;
      const sc = 0.8 + rnd() * 0.9;
      cloud.scale.setScalar(sc);
      cloud.position.set((rnd() - 0.5) * 380, 42 + rnd() * 40, -70 - rnd() * 230);
      cloud.rotation.y = rnd() * Math.PI;
      this.group.add(cloud);
      this.clouds.push({ obj: cloud, speed: 1.2 + rnd() * 1.8 });
    }

    // Sprites, not meshes: depthWrite stays off so the ink pass draws no outline around them.
    this.mistMat = new THREE.SpriteMaterial({
      map: glowTexture(), color: 0xffffff, transparent: true, opacity: 0.32, depthWrite: false
    });
    for (let i = 0; i < 18; i++) {
      const layer = i % 3; // three depth layers for parallax
      const radius = 5 + rnd() * 4 + layer * 2;
      const sprite = new THREE.Sprite(this.mistMat);
      sprite.scale.set(radius * 2.6, radius * 1.3, 1);
      sprite.position.set((rnd() - 0.5) * 90, 9 + layer * 6 + rnd() * 5, -18 - layer * 18 - rnd() * 14);
      sprite.renderOrder = 2;
      this.group.add(sprite);
      this.mist.push({ sprite, speed: 0.6 + layer * 0.5 + rnd() * 0.6, radius });
    }
    scene.add(this.group);
  }

  /** 0..1: how deep `pos` sits inside a mist bank (used to trigger a fly-through puff). */
  public mistDensityAt(pos: THREE.Vector3): number {
    let best = 0;
    for (const m of this.mist) {
      const p = m.sprite.position;
      const dx = (pos.x - p.x) / (m.radius * 1.3);
      const dy = (pos.y - p.y) / (m.radius * 0.65);
      const dz = (pos.z - p.z) / 3;
      best = Math.max(best, 1 - Math.sqrt(dx * dx + dy * dy + dz * dz));
    }
    return best;
  }

  public setTint(top: number, base: number) {
    this.uniforms.cloudTop.value.setHex(top);
    // Keep the base a soft shade of the top colour so it never reads as a separate puff.
    this.uniforms.cloudBase.value.setHex(base).lerp(new THREE.Color(top), 0.3);
    this.mistMat.color.setHex(top);
  }

  public update(delta: number, windX: number) {
    for (const c of this.clouds) {
      c.obj.position.x += (c.speed + windX * 0.35) * delta;
      if (c.obj.position.x > 190) c.obj.position.x = -190;
      if (c.obj.position.x < -190) c.obj.position.x = 190;
    }
    for (const m of this.mist) {
      m.sprite.position.x += (m.speed + windX * 0.6) * delta;
      if (m.sprite.position.x > 50) m.sprite.position.x = -50;
      if (m.sprite.position.x < -50) m.sprite.position.x = 50;
    }
  }
}

/**
 * Image-based lighting baked from the level's own sky gradient: renders a private SkyDome
 * into a PMREM cube once per level. No HDR download. Lights every stylized PBR material
 * (see materials.ts), so the whole diorama picks up the sky color.
 * `?ibl=0` turns it off, `?ibl=1` forces it on (also on software renderers, slow). `?fast=1` turns it off.
 */
export class SkyEnvironment {
  private pmrem: THREE.PMREMGenerator;
  private envScene = new THREE.Scene();
  private dome: SkyDome;
  /** One baked environment per preset: re-entering a level must not re-run the PMREM bake. */
  private cache = new Map<SkyPreset, THREE.WebGLRenderTarget>();
  private scene: THREE.Scene;

  /** False on software renderers (CI / SwiftShader), where a PMREM bake stalls for seconds. */
  public readonly enabled: boolean;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    this.scene = scene;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.dome = new SkyDome(this.envScene);
    const params = new URLSearchParams(window.location.search);
    const ibl = params.get('ibl');
    this.enabled = !isFastRenderMode() && (ibl === '1' || (ibl !== '0' && !SkyEnvironment.isSoftwareRenderer(renderer)));
  }

  private static isSoftwareRenderer(renderer: THREE.WebGLRenderer): boolean {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    return /swiftshader|llvmpipe|software/i.test(name);
  }

  /** Bake every preset up front (behind the intro screen) so level switches never stall. */
  public prebake(presets: SkyPreset[]) {
    if (!this.enabled) return;
    for (const p of presets) if ((p.envIntensity ?? 0) > 0) this.bake(p);
  }

  private bake(p: SkyPreset): THREE.WebGLRenderTarget {
    let target = this.cache.get(p);
    if (!target) {
      this.dome.apply(p);
      target = this.pmrem.fromScene(this.envScene, 0.04, 1, 1000);
      this.cache.set(p, target);
    }
    return target;
  }

  public apply(p: SkyPreset) {
    const intensity = p.envIntensity ?? 0;
    if (!this.enabled || intensity <= 0) {
      this.scene.environment = null;
      return;
    }
    this.scene.environment = this.bake(p).texture;
    this.scene.environmentIntensity = intensity;
  }
}
