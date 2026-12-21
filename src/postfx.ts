import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Screen-space ink outlines. Reads the scene depth buffer of the *current* read
 * buffer (EffectComposer swaps targets, so the depth texture is resolved per frame)
 * and darkens pixels on depth discontinuities. This gives every mesh, including
 * GLTF props and procedural geometry, the same hand-inked silhouette without
 * duplicating geometry for inverted hulls.
 */
class InkOutlinePass extends Pass {
  private quad: FullScreenQuad;
  private material: THREE.ShaderMaterial;
  private camera: THREE.PerspectiveCamera;

  constructor(camera: THREE.PerspectiveCamera) {
    super();
    this.camera = camera;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: null },
        resolution: { value: new THREE.Vector2(1, 1) },
        cameraNear: { value: camera.near },
        cameraFar: { value: camera.far },
        inkColor: { value: new THREE.Color(0x1d1a2b) },
        strength: { value: 0.85 },
        thickness: { value: 1.0 }
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        #include <packing>
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform vec2 resolution;
        uniform float cameraNear;
        uniform float cameraFar;
        uniform vec3 inkColor;
        uniform float strength;
        uniform float thickness;
        varying vec2 vUv;

        float linearDepth(vec2 uv) {
          float d = texture2D(tDepth, uv).x;
          float viewZ = perspectiveDepthToViewZ(d, cameraNear, cameraFar);
          return -viewZ;
        }

        void main() {
          vec4 color = texture2D(tDiffuse, vUv);
          vec2 px = thickness / resolution;
          float c = linearDepth(vUv);
          float l = linearDepth(vUv - vec2(px.x, 0.0));
          float r = linearDepth(vUv + vec2(px.x, 0.0));
          float u = linearDepth(vUv + vec2(0.0, px.y));
          float d = linearDepth(vUv - vec2(0.0, px.y));
          // Relative depth discontinuity: scale by the center depth so near and far
          // silhouettes read with similar weight.
          float edge = (abs(l - c) + abs(r - c) + abs(u - c) + abs(d - c)) / max(c, 0.001);
          float ink = smoothstep(0.06, 0.22, edge);
          // Fade ink with distance and skip the sky dome (depth ~ far plane).
          float distFade = 1.0 - smoothstep(60.0, 220.0, c);
          ink *= distFade * strength;
          color.rgb = mix(color.rgb, inkColor * (0.35 + 0.15 * color.rgb), ink);
          gl_FragColor = color;
        }
      `
    });
    this.quad = new FullScreenQuad(this.material);
  }

  setSize(width: number, height: number) {
    this.material.uniforms.resolution.value.set(width, height);
    // Keep line weight stable across DPR: ~1px on 1080p, slightly thicker on 4K.
    this.material.uniforms.thickness.value = Math.max(1.0, height / 1100);
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    this.material.uniforms.tDiffuse.value = readBuffer.texture;
    this.material.uniforms.tDepth.value = readBuffer.depthTexture;
    this.material.uniforms.cameraNear.value = this.camera.near;
    this.material.uniforms.cameraFar.value = this.camera.far;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() {
    this.material.dispose();
    this.quad.dispose();
  }
}

/**
 * Final display-space grade: vignette, saturation/contrast, warm/cool split
 * toning, hit flashes, chromatic aberration kicks and a touch of film grain.
 */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    vignette: { value: 0.32 },
    saturation: { value: 1.12 },
    contrast: { value: 1.06 },
    shadowTint: { value: new THREE.Color(0x3a3f6b) },
    highlightTint: { value: new THREE.Color(0xfff1d6) },
    tintAmount: { value: 0.1 },
    flashColor: { value: new THREE.Color(0xffffff) },
    flash: { value: 0 },
    aberration: { value: 0 },
    grain: { value: 0.035 }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform float vignette;
    uniform float saturation;
    uniform float contrast;
    uniform vec3 shadowTint;
    uniform vec3 highlightTint;
    uniform float tintAmount;
    uniform vec3 flashColor;
    uniform float flash;
    uniform float aberration;
    uniform float grain;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 dir = vUv - 0.5;
      float dist = length(dir);
      vec3 col;
      if (aberration > 0.0001) {
        vec2 off = dir * aberration * 0.02;
        col.r = texture2D(tDiffuse, vUv + off).r;
        col.g = texture2D(tDiffuse, vUv).g;
        col.b = texture2D(tDiffuse, vUv - off).b;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(luma), col, saturation);
      col = (col - 0.5) * contrast + 0.5;

      vec3 toned = mix(shadowTint, highlightTint, smoothstep(0.0, 1.0, luma));
      col = mix(col, col * toned * 1.25, tintAmount);

      float v = smoothstep(0.85, 0.2, dist * (1.0 + vignette));
      col *= mix(1.0 - vignette, 1.0, v);

      col = mix(col, flashColor, clamp(flash, 0.0, 1.0));
      col += (hash(vUv * 1000.0 + time) - 0.5) * grain;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `
};

export interface PostFXGrade {
  vignette: number;
  saturation: number;
  contrast: number;
  shadowTint: THREE.ColorRepresentation;
  highlightTint: THREE.ColorRepresentation;
  tintAmount: number;
  bloomStrength: number;
  bloomThreshold: number;
  bloomRadius: number;
  inkStrength: number;
}

export class PostFX {
  public enabled: boolean;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private ink: InkOutlinePass | null = null;
  private grade: ShaderPass | null = null;
  private flashLevel = 0;
  private aberrationLevel = 0;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    const params = new URLSearchParams(window.location.search);
    this.enabled = params.get('fx') !== '0' && renderer.capabilities.isWebGL2;
    if (!this.enabled) return;

    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType,
      samples: 4,
      depthTexture: new THREE.DepthTexture(size.x, size.y)
    });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));

    this.ink = new InkOutlinePass(camera);
    this.composer.addPass(this.ink);

    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.55, 0.6, 0.86);
    this.composer.addPass(this.bloom);

    this.composer.addPass(new OutputPass());

    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
  }

  public setGrade(g: PostFXGrade) {
    if (!this.enabled || !this.grade || !this.bloom || !this.ink) return;
    const u = this.grade.uniforms;
    u.vignette.value = g.vignette;
    u.saturation.value = g.saturation;
    u.contrast.value = g.contrast;
    (u.shadowTint.value as THREE.Color).set(g.shadowTint);
    (u.highlightTint.value as THREE.Color).set(g.highlightTint);
    u.tintAmount.value = g.tintAmount;
    this.bloom.strength = g.bloomStrength;
    this.bloom.threshold = g.bloomThreshold;
    this.bloom.radius = g.bloomRadius;
    (this.ink as any).material.uniforms.strength.value = g.inkStrength;
  }

  /** Full-screen color flash (hits, boss rays). Decays automatically. */
  public flash(color: THREE.ColorRepresentation, amount: number) {
    if (!this.grade) return;
    (this.grade.uniforms.flashColor.value as THREE.Color).set(color);
    this.flashLevel = Math.max(this.flashLevel, amount);
  }

  /** Chromatic aberration kick for heavy impacts. Decays automatically. */
  public kick(amount: number) {
    this.aberrationLevel = Math.max(this.aberrationLevel, amount);
  }

  public setSize(width: number, height: number) {
    if (!this.composer) return;
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(width, height);
  }

  public render(delta: number) {
    if (!this.enabled || !this.composer || !this.grade) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.flashLevel = Math.max(0, this.flashLevel - delta * 3.2);
    this.aberrationLevel = Math.max(0, this.aberrationLevel - delta * 2.4);
    this.grade.uniforms.flash.value = this.flashLevel;
    this.grade.uniforms.aberration.value = this.aberrationLevel;
    this.grade.uniforms.time.value = performance.now() * 0.001;
    this.composer.render(delta);
  }
}
