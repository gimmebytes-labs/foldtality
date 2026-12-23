import * as THREE from 'three';

/** Small deterministic PRNG so procedural textures look the same every load. */
function mulberry(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D, rnd: () => number) => void, seed = 1, repeat = 1): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, mulberry(seed));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = 4;
  return tex;
}

const cache = new Map<string, THREE.Texture>();
function cached<T extends THREE.Texture>(key: string, make: () => T): T {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key) as T;
}

/** Mowed-lawn stripes with clover speckles. Tint comes from the material color. */
export function grassTexture(): THREE.CanvasTexture {
  return cached('grass', () => canvasTexture(512, (ctx, rnd) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0)' : 'rgba(40,70,20,0.10)';
      ctx.fillRect(i * 64, 0, 64, 512);
    }
    for (let i = 0; i < 2600; i++) {
      const x = rnd() * 512;
      const y = rnd() * 512;
      const g = rnd();
      ctx.fillStyle = g > 0.5 ? 'rgba(30,60,10,0.16)' : 'rgba(255,255,220,0.14)';
      ctx.fillRect(x, y, 2 + rnd() * 3, 1 + rnd() * 5);
    }
  }, 11, 18));
}

/** Honey-wood plank grain. */
export function woodTexture(): THREE.CanvasTexture {
  return cached('wood', () => canvasTexture(256, (ctx, rnd) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 2) {
      const a = 0.04 + 0.06 * Math.abs(Math.sin(y * 0.11 + rnd() * 0.6));
      ctx.fillStyle = `rgba(90,50,20,${a.toFixed(3)})`;
      ctx.fillRect(0, y, 256, 1 + rnd() * 1.5);
    }
    for (let k = 0; k < 4; k++) {
      const cx = rnd() * 256;
      const cy = rnd() * 256;
      for (let r = 10; r > 1; r -= 2) {
        ctx.strokeStyle = 'rgba(80,40,15,0.12)';
        ctx.beginPath();
        ctx.ellipse(cx, cy, r * 2.4, r * 0.7, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }, 5, 1));
}

/** Gravel roof surface for the skyline rooftop. */
export function gravelTexture(): THREE.CanvasTexture {
  return cached('gravel', () => canvasTexture(256, (ctx, rnd) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2200; i++) {
      const s = 1 + rnd() * 3;
      const v = Math.floor(150 + rnd() * 105);
      ctx.fillStyle = `rgba(${v},${v},${v - 10},0.55)`;
      ctx.fillRect(rnd() * 256, rnd() * 256, s, s);
    }
  }, 21, 10));
}

/**
 * Office tower facade: a grid of windows where a fraction is lit. Used as both the
 * color map and the emissive map so lit windows bloom at golden hour / night.
 */
export function facadeTexture(seed: number, litRatio: number, warm = true): THREE.CanvasTexture {
  return cached(`facade-${seed}-${litRatio}-${warm}`, () => canvasTexture(256, (ctx, rnd) => {
    ctx.fillStyle = '#20212c';
    ctx.fillRect(0, 0, 256, 256);
    const cols = 8;
    const rows = 16;
    const cw = 256 / cols;
    const rh = 256 / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const lit = rnd() < litRatio;
        if (lit) {
          const t = rnd();
          ctx.fillStyle = warm
            ? (t > 0.4 ? '#ffd08a' : '#ffe9b8')
            : (t > 0.5 ? '#9fe8ff' : '#e6f6ff');
        } else {
          ctx.fillStyle = rnd() > 0.5 ? '#3a4058' : '#2c3146';
        }
        ctx.fillRect(c * cw + 3, r * rh + 3, cw - 6, rh - 5);
      }
    }
  }, seed, 1));
}

/** Large soft radial glow sprite (stage lights, lens flares, sparks). */
export function glowTexture(): THREE.CanvasTexture {
  return cached('glow', () => {
    const tex = canvasTexture(128, (ctx) => {
      const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.25, 'rgba(255,255,255,0.65)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    });
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  });
}

/** Bold billboard texture with a parody ad. */
export function billboardTexture(lines: string[], bg: string, fg: string, accent: string): THREE.CanvasTexture {
  return cached(`bb-${lines.join('|')}`, () => {
    const tex = canvasTexture(512, (ctx) => {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 512, 512);
      ctx.fillStyle = accent;
      ctx.fillRect(0, 380, 512, 132);
      ctx.textAlign = 'center';
      ctx.fillStyle = fg;
      ctx.font = 'bold 92px Inter, Helvetica, Arial, sans-serif';
      ctx.fillText(lines[0] ?? '', 256, 170);
      ctx.font = 'bold 44px Inter, Helvetica, Arial, sans-serif';
      ctx.fillText(lines[1] ?? '', 256, 250);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 40px Inter, Helvetica, Arial, sans-serif';
      ctx.fillText(lines[2] ?? '', 256, 462);
    });
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  });
}
