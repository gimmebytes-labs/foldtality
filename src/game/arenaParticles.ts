import * as THREE from 'three';

/**
 * Matter particles for the boss arena (GIMME-99): water droplets, sand grains and dust.
 * Unlike FXSystem's additive sparks these are normal-blended, so water reads as water and
 * sand as sand instead of glowing embers. One draw call, fixed ring buffer.
 */
interface Grain {
  life: number;
  maxLife: number;
  vel: THREE.Vector3;
  gravity: number;
  drag: number;
  size: number;
  /** Size growth per second (dust puffs swell). */
  grow: number;
}

export type GrainKind = 'water' | 'foam' | 'sand' | 'dust';

const PRESETS: Record<GrainKind, { colors: number[]; gravity: number; drag: number; size: [number, number]; life: [number, number]; grow: number; alpha: number }> = {
  water: { colors: [0x5cc4f2, 0x8ad8f7, 0x3f9fd8, 0xd8f3ff], gravity: -18, drag: 0.985, size: [0.1, 0.22], life: [0.5, 1.0], grow: 0, alpha: 0.9 },
  foam: { colors: [0xeaf7fd, 0xcdeaf7], gravity: -6, drag: 0.94, size: [0.14, 0.28], life: [0.35, 0.7], grow: 0.3, alpha: 0.6 },
  sand: { colors: [0xd9b26a, 0xc79a4f, 0xe8c98a, 0xa97c3c], gravity: -22, drag: 0.975, size: [0.06, 0.13], life: [0.6, 1.2], grow: 0, alpha: 1 },
  dust: { colors: [0xd9bd86, 0xc9a66a, 0xbf9a5e], gravity: 0.4, drag: 0.93, size: [0.35, 0.7], life: [0.8, 1.5], grow: 0.6, alpha: 0.32 }
};

function discTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(26, 24, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.85, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class ArenaParticles {
  public readonly points: THREE.Points;
  private readonly max = 1400;
  private grains: Grain[] = [];
  private positions: Float32Array;
  private colors: Float32Array;
  private sizes: Float32Array;
  private alphas: Float32Array;
  private baseAlpha: Float32Array;
  private geometry = new THREE.BufferGeometry();
  private cursor = 0;
  private live = 0;
  private color = new THREE.Color();
  private v = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.positions = new Float32Array(this.max * 3);
    this.colors = new Float32Array(this.max * 3);
    this.sizes = new Float32Array(this.max);
    this.alphas = new Float32Array(this.max);
    this.baseAlpha = new Float32Array(this.max);
    for (let i = 0; i < this.max; i++) {
      this.grains.push({ life: 0, maxLife: 1, vel: new THREE.Vector3(), gravity: 0, drag: 1, size: 0, grow: 0 });
      this.positions[i * 3 + 1] = -9999;
    }
    const attr = (a: Float32Array, n: number) => new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', attr(this.positions, 3));
    this.geometry.setAttribute('color', attr(this.colors, 3));
    this.geometry.setAttribute('size', attr(this.sizes, 1));
    this.geometry.setAttribute('alpha', attr(this.alphas, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: { map: { value: discTexture() }, scale: { value: window.innerHeight * 0.5 } },
      vertexShader: /* glsl */ `
        attribute float size;
        attribute float alpha;
        attribute vec3 color;
        varying vec3 vColor;
        varying float vAlpha;
        uniform float scale;
        void main() {
          vColor = color;
          vAlpha = alpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          // Capped so a puff right in front of the camera never washes out the screen.
          gl_PointSize = clamp(size * scale / max(-mv.z, 0.1), 1.5, 56.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 t = texture2D(map, gl_PointCoord);
          if (t.a * vAlpha < 0.02) discard;
          // Light from the top-left so droplets and grains read round instead of flat.
          float shade = 0.78 + 0.32 * (1.0 - gl_PointCoord.y) * (1.0 - gl_PointCoord.x * 0.5);
          gl_FragColor = vec4(vColor * shade, t.a * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending
    });
    this.points = new THREE.Points(this.geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 9;
    this.points.name = 'boss-arena-particles';
    scene.add(this.points);
    window.addEventListener('resize', () => { material.uniforms.scale.value = window.innerHeight * 0.5; });
  }

  /** Live particle count (tests, debugging). */
  public get count(): number {
    return this.live;
  }

  /** Spawn one particle of a kind with a given velocity. */
  public emit(kind: GrainKind, pos: THREE.Vector3, vel: THREE.Vector3, sizeMul = 1) {
    const p = PRESETS[kind];
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const g = this.grains[i];
    if (g.life <= 0) this.live++;
    g.maxLife = g.life = p.life[0] + Math.random() * (p.life[1] - p.life[0]);
    g.vel.copy(vel);
    g.gravity = p.gravity;
    g.drag = p.drag;
    g.size = (p.size[0] + Math.random() * (p.size[1] - p.size[0])) * sizeMul;
    g.grow = p.grow;
    this.positions.set([pos.x, pos.y, pos.z], i * 3);
    this.color.setHex(p.colors[(Math.random() * p.colors.length) | 0]);
    this.colors.set([this.color.r, this.color.g, this.color.b], i * 3);
    this.sizes[i] = g.size;
    this.baseAlpha[i] = p.alpha;
    this.alphas[i] = p.alpha;
  }

  /** Radial splash / burst. `up` biases the spray upwards (0..1). */
  public burst(kind: GrainKind, pos: THREE.Vector3, count: number, speed: number, up = 0.3, sizeMul = 1) {
    for (let n = 0; n < count; n++) {
      this.v.set(Math.random() - 0.5, Math.random() - 0.5 + up, Math.random() - 0.5).normalize()
        .multiplyScalar(speed * (0.3 + Math.random() * 0.7));
      this.emit(kind, pos, this.v, sizeMul);
    }
  }

  /** Cone of particles along `dir` (sandblaster nozzle, water jet). */
  public cone(kind: GrainKind, pos: THREE.Vector3, dir: THREE.Vector3, count: number, speed: number, spread = 0.25, sizeMul = 1) {
    const d = dir.clone().normalize();
    for (let n = 0; n < count; n++) {
      this.v.copy(d).add(new THREE.Vector3((Math.random() - 0.5) * spread * 2, (Math.random() - 0.5) * spread * 2, (Math.random() - 0.5) * spread * 2))
        .normalize().multiplyScalar(speed * (0.55 + Math.random() * 0.45));
      this.emit(kind, pos, this.v, sizeMul);
    }
  }

  public clear() {
    for (let i = 0; i < this.max; i++) {
      this.grains[i].life = 0;
      this.alphas[i] = 0;
      this.positions[i * 3 + 1] = -9999;
    }
    this.live = 0;
    this.flush();
  }

  public update(delta: number) {
    if (this.live === 0) return;
    let live = 0;
    for (let i = 0; i < this.max; i++) {
      const g = this.grains[i];
      if (g.life <= 0) continue;
      g.life -= delta;
      if (g.life <= 0) {
        this.alphas[i] = 0;
        this.positions[i * 3 + 1] = -9999;
        continue;
      }
      live++;
      g.vel.y += g.gravity * delta;
      g.vel.multiplyScalar(Math.pow(g.drag, delta * 60));
      this.positions[i * 3] += g.vel.x * delta;
      this.positions[i * 3 + 1] += g.vel.y * delta;
      this.positions[i * 3 + 2] += g.vel.z * delta;
      g.size += g.grow * delta;
      this.sizes[i] = g.size;
      const t = g.life / g.maxLife;
      this.alphas[i] = this.baseAlpha[i] * Math.min(1, t * 2.5);
    }
    this.live = live;
    this.flush();
  }

  public dispose() {
    this.points.removeFromParent();
    this.geometry.dispose();
    (this.points.material as THREE.ShaderMaterial).dispose();
  }

  private flush() {
    for (const name of ['position', 'color', 'size', 'alpha']) this.geometry.getAttribute(name).needsUpdate = true;
  }
}
