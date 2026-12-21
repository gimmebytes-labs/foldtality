import * as THREE from 'three';
import { glowTexture } from './textures';

interface Spark {
  alive: boolean;
  life: number;
  maxLife: number;
  vel: THREE.Vector3;
  drag: number;
  gravity: number;
  size: number;
}

interface Ring {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxScale: number;
}

interface FloatingText {
  el: HTMLDivElement;
  pos: THREE.Vector3;
  life: number;
  maxLife: number;
  rise: number;
}

/**
 * Game-feel effects: additive spark particles, expanding shockwave rings, flight
 * trails and DOM damage numbers that track world positions.
 */
export class FXSystem {
  private camera: THREE.Camera;
  private readonly maxSparks = 900;
  private sparks: Spark[] = [];
  private positions: Float32Array;
  private colors: Float32Array;
  private sizes: Float32Array;
  private alphas: Float32Array;
  private geometry: THREE.BufferGeometry;
  private points: THREE.Points;
  private cursor = 0;
  private rings: Ring[] = [];
  private texts: FloatingText[] = [];
  private textLayer: HTMLElement | null;
  private tmp = new THREE.Vector3();

  constructor(scene: THREE.Scene, camera: THREE.Camera) {
    this.camera = camera;
    this.positions = new Float32Array(this.maxSparks * 3);
    this.colors = new Float32Array(this.maxSparks * 3);
    this.sizes = new Float32Array(this.maxSparks);
    this.alphas = new Float32Array(this.maxSparks);
    for (let i = 0; i < this.maxSparks; i++) {
      this.sparks.push({ alive: false, life: 0, maxLife: 1, vel: new THREE.Vector3(), drag: 0.9, gravity: 0, size: 1 });
      this.positions[i * 3 + 1] = -9999;
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('alpha', new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage));

    const material = new THREE.ShaderMaterial({
      uniforms: { map: { value: glowTexture() }, scale: { value: window.innerHeight * 0.5 } },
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
          gl_PointSize = size * scale / max(-mv.z, 0.1);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 t = texture2D(map, gl_PointCoord);
          gl_FragColor = vec4(vColor * 2.2, t.a * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    this.points = new THREE.Points(this.geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    scene.add(this.points);

    for (let i = 0; i < 10; i++) {
      const mesh = new THREE.Mesh(
        new THREE.RingGeometry(0.82, 1, 48),
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          fog: false
        })
      );
      mesh.visible = false;
      mesh.renderOrder = 11;
      scene.add(mesh);
      this.rings.push({ mesh, life: 0, maxLife: 1, maxScale: 1 });
    }

    this.textLayer = document.getElementById('damage-layer');
    window.addEventListener('resize', () => {
      (this.points.material as THREE.ShaderMaterial).uniforms.scale.value = window.innerHeight * 0.5;
    });
  }

  private emit(pos: THREE.Vector3, vel: THREE.Vector3, color: THREE.Color, size: number, life: number, gravity: number, drag: number) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.maxSparks;
    const s = this.sparks[i];
    s.alive = true;
    s.life = life;
    s.maxLife = life;
    s.vel.copy(vel);
    s.gravity = gravity;
    s.drag = drag;
    s.size = size;
    this.positions.set([pos.x, pos.y, pos.z], i * 3);
    this.colors.set([color.r, color.g, color.b], i * 3);
    this.sizes[i] = size;
    this.alphas[i] = 1;
  }

  /** Radial burst of hot sparks. */
  public burst(pos: THREE.Vector3, color: THREE.ColorRepresentation, count = 40, speed = 12, size = 0.5) {
    const c = new THREE.Color(color);
    const v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      v.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.35 + Math.random() * 0.65));
      const tint = c.clone().lerp(new THREE.Color(0xffffff), Math.random() * 0.4);
      this.emit(pos, v, tint, size * (0.6 + Math.random() * 0.8), 0.45 + Math.random() * 0.55, -14, 0.9);
    }
  }

  /** Metallic deflection sparks spraying along a normal (shield blocks). */
  public spray(pos: THREE.Vector3, dir: THREE.Vector3, color: THREE.ColorRepresentation, count = 30, speed = 16) {
    const c = new THREE.Color(color);
    const v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      v.copy(dir).normalize().multiplyScalar(speed * (0.5 + Math.random() * 0.5));
      v.x += (Math.random() - 0.5) * speed * 0.8;
      v.y += (Math.random() - 0.2) * speed * 0.8;
      v.z += (Math.random() - 0.5) * speed * 0.8;
      this.emit(pos, v, c, 0.25 + Math.random() * 0.25, 0.25 + Math.random() * 0.35, -22, 0.92);
    }
  }

  /** Soft trail puff behind the flying paper. */
  public trail(pos: THREE.Vector3, color: THREE.ColorRepresentation, size = 0.35) {
    const c = new THREE.Color(color);
    this.emit(pos, this.tmp.set((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4), c, size, 0.45, 0, 0.96);
  }

  /** Expanding camera-facing shockwave ring. */
  public shockwave(pos: THREE.Vector3, color: THREE.ColorRepresentation, maxScale = 6, life = 0.55) {
    const ring = this.rings.find((r) => r.life <= 0) ?? this.rings[0];
    ring.life = life;
    ring.maxLife = life;
    ring.maxScale = maxScale;
    ring.mesh.position.copy(pos);
    ring.mesh.scale.setScalar(0.2);
    (ring.mesh.material as THREE.MeshBasicMaterial).color.set(color);
    ring.mesh.visible = true;
  }

  /** Floating combat text (damage numbers, "BLOCKED", "PERFECT"). */
  public floatText(pos: THREE.Vector3, text: string, cls = '', life = 1.1) {
    if (!this.textLayer) this.textLayer = document.getElementById('damage-layer');
    if (!this.textLayer) return;
    const el = document.createElement('div');
    el.className = `float-text ${cls}`;
    el.textContent = text;
    this.textLayer.appendChild(el);
    this.texts.push({ el, pos: pos.clone(), life, maxLife: life, rise: 2.2 });
  }

  public clear() {
    for (const t of this.texts) t.el.remove();
    this.texts = [];
  }

  public update(delta: number) {
    // Sparks
    for (let i = 0; i < this.maxSparks; i++) {
      const s = this.sparks[i];
      if (!s.alive) continue;
      s.life -= delta;
      if (s.life <= 0) {
        s.alive = false;
        this.alphas[i] = 0;
        this.positions[i * 3 + 1] = -9999;
        continue;
      }
      s.vel.y += s.gravity * delta;
      s.vel.multiplyScalar(Math.pow(s.drag, delta * 60));
      this.positions[i * 3] += s.vel.x * delta;
      this.positions[i * 3 + 1] += s.vel.y * delta;
      this.positions[i * 3 + 2] += s.vel.z * delta;
      const k = s.life / s.maxLife;
      this.alphas[i] = k;
      this.sizes[i] = s.size * (0.4 + 0.6 * k);
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.alpha.needsUpdate = true;
    this.geometry.attributes.size.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;

    // Rings
    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= delta;
      const p = 1 - Math.max(0, r.life) / r.maxLife;
      const ease = 1 - Math.pow(1 - p, 3);
      r.mesh.scale.setScalar(0.2 + ease * r.maxScale);
      r.mesh.lookAt(this.camera.position);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.9;
      if (r.life <= 0) r.mesh.visible = false;
    }

    // Floating texts
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= delta;
      if (t.life <= 0) {
        t.el.remove();
        this.texts.splice(i, 1);
        continue;
      }
      const p = 1 - t.life / t.maxLife;
      this.tmp.copy(t.pos);
      this.tmp.y += p * t.rise;
      this.tmp.project(this.camera);
      if (this.tmp.z > 1) {
        t.el.style.opacity = '0';
        continue;
      }
      const x = (this.tmp.x * 0.5 + 0.5) * w;
      const y = (-this.tmp.y * 0.5 + 0.5) * h;
      const pop = p < 0.15 ? 0.6 + (p / 0.15) * 0.7 : 1.3 - Math.min(0.3, (p - 0.15) * 0.6);
      t.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${pop.toFixed(3)})`;
      t.el.style.opacity = `${Math.min(1, t.life / (t.maxLife * 0.35))}`;
    }
  }
}
