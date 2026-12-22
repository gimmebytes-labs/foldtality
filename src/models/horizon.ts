import * as THREE from 'three';

/**
 * Soft Tidepost horizon: layered silhouette rings (rolling hills or a distant city) with a
 * height-mist band at their feet. Each layer is a closed band around the play area, so the
 * edge of the ground plane is always hidden behind it. The scene's distance fog fades the
 * outer layers into the sky; the vertex gradient and the mist band add height fog.
 */
export interface HorizonLayer {
  radius: number;
  /** Average silhouette height above `baseY` in metres. */
  height: number;
  color: number;
  seed: number;
}

export interface HorizonOptions {
  center?: THREE.Vector3;
  baseY?: number;
  style: 'hills' | 'city';
  layers: HorizonLayer[];
  /** Haze colour at the feet of the layers (use the level's fog colour). */
  mistColor: number;
  /** Height of the mist band in metres. */
  mistHeight: number;
  /**
   * Optional partial ring [start, end] in radians (x = cos a, z = sin a; the view down -Z is
   * a = -PI/2). Silhouettes taper off towards both ends so the band never ends in a hard edge.
   */
  arc?: [number, number];
}

const SEGMENTS = 192;

function rng(seed: number) {
  let s = Math.max(1, Math.floor(seed * 9973) % 2147483647);
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** Silhouette height (0..1) around the ring. Integer frequencies keep the ring seamless. */
function profile(style: HorizonOptions['style'], seed: number): (a: number) => number {
  const r = rng(seed);
  if (style === 'hills') {
    const waves = [2, 3, 5, 9, 14].map((k, i) => ({ k, p: r() * Math.PI * 2, w: [0.45, 0.3, 0.18, 0.1, 0.05][i] }));
    return (a) => {
      let v = 0;
      for (const w of waves) v += Math.sin(a * w.k + w.p) * w.w;
      // Rounded, picture-book hill tops.
      return THREE.MathUtils.clamp(0.55 + v * 0.6, 0.08, 1);
    };
  }
  // City: stepped blocks of random width and height.
  const blocks: number[] = [];
  for (let i = 0; i < SEGMENTS; i++) {
    const run = 1 + Math.floor(r() * 4);
    const h = 0.25 + Math.pow(r(), 1.6) * 0.95;
    for (let k = 0; k < run && blocks.length < SEGMENTS; k++) blocks.push(h);
  }
  return (a) => blocks[Math.floor(((((a / (Math.PI * 2)) % 1) + 1) % 1) * SEGMENTS) % SEGMENTS];
}

function buildLayer(opts: HorizonOptions, layer: HorizonLayer): THREE.Mesh {
  const baseY = opts.baseY ?? 0;
  const shape = profile(opts.style, layer.seed);
  const top = new THREE.Color(layer.color);
  const foot = new THREE.Color(opts.mistColor);
  const sink = Math.max(8, layer.height * 0.6);

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  // Top keeps (most of) the layer colour, the foot dissolves into the mist.
  const crest = top.clone().lerp(foot, 0.25);
  const push = (a: number, h: number) => {
    const x = Math.cos(a) * layer.radius;
    const z = Math.sin(a) * layer.radius;
    positions.push(x, baseY + h, z, x, baseY - sink, z);
    colors.push(crest.r, crest.g, crest.b, foot.r, foot.g, foot.b);
  };
  const quad = (v: number) => indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
  const [a0, a1] = opts.arc ?? [0, Math.PI * 2];
  const segments = Math.max(8, Math.round((SEGMENTS * (a1 - a0)) / (Math.PI * 2)));
  const step = (a1 - a0) / segments;
  // Partial rings sink into the mist over the outer 18 % of their span.
  const taper = (a: number) => {
    if (!opts.arc) return 1;
    const t = Math.min(a - a0, a1 - a) / ((a1 - a0) * 0.18);
    return THREE.MathUtils.smoothstep(t, 0, 1);
  };
  if (opts.style === 'city') {
    // One flat quad per block, so the silhouette has crisp vertical steps.
    for (let i = 0; i < segments; i++) {
      const mid = a0 + (i + 0.5) * step;
      const h = layer.height * shape(mid) * taper(mid);
      push(a0 + i * step, h);
      push(a0 + (i + 1) * step, h);
      quad(i * 4);
    }
  } else {
    for (let i = 0; i <= segments; i++) {
      const a = a0 + i * step;
      push(a, layer.height * shape(a) * taper(a));
      if (i < segments) quad(i * 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `horizon_layer_${layer.radius}`;
  mesh.userData.horizon = true;
  return mesh;
}

/** Vertical haze curtain: opaque mist colour at the bottom, transparent at the top. */
function buildMist(opts: HorizonOptions, radius: number): THREE.Mesh {
  const baseY = opts.baseY ?? 0;
  // CylinderGeometry measures theta from +Z towards +X: theta = PI/2 - a.
  const [a0, a1] = opts.arc ?? [0, Math.PI * 2];
  const geo = new THREE.CylinderGeometry(radius, radius, opts.mistHeight + 10, SEGMENTS / 2, 4, true, Math.PI / 2 - a1, a1 - a0);
  geo.translate(0, baseY + (opts.mistHeight + 10) / 2 - 10, 0);
  const pos = geo.attributes.position;
  const c = new THREE.Color(opts.mistColor);
  const colors = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.clamp((pos.getY(i) - baseY) / opts.mistHeight, 0, 1);
    let edge = 1;
    if (opts.arc) {
      // Fade the curtain out towards the ends of a partial ring as well.
      let a = Math.atan2(pos.getZ(i), pos.getX(i));
      while (a < a0) a += Math.PI * 2;
      while (a > a1) a -= Math.PI * 2;
      edge = THREE.MathUtils.smoothstep(Math.min(a - a0, a1 - a) / ((a1 - a0) * 0.18), 0, 1);
    }
    colors.set([c.r, c.g, c.b, Math.pow(1 - t, 1.6) * 0.85 * edge], i * 4);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `horizon_mist_${radius}`;
  mesh.userData.horizon = true;
  mesh.renderOrder = 1;
  return mesh;
}

export function buildHorizon(opts: HorizonOptions): THREE.Group {
  const g = new THREE.Group();
  g.name = 'horizon';
  if (opts.center) g.position.copy(opts.center);
  const layers = [...opts.layers].sort((a, b) => b.radius - a.radius);
  layers.forEach((layer) => {
    g.add(buildLayer(opts, layer));
    // Mist just in front of every layer, so depth reads as soft haze bands.
    g.add(buildMist(opts, layer.radius - 4));
  });
  return g;
}
