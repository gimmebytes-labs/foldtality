#!/usr/bin/env node
// GPU contact sheets for the new-world asset pack (GIMME-97): one PNG per world with every
// set piece and prop auto-framed in its own tile, lit in the world's mood (blue hour,
// office evening, neon night). Real hardware WebGL (ANGLE Metal), same flags as gpu-verify.mjs.
//
//   node scripts/world-sheets.mjs [--out screenshots/worlds] [--headed]
//
// Renders the optimised GLBs from public/assets/ directly (Draco + WebP), independent of src/.
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const OUT = resolve(ROOT, opt('out', 'screenshots/worlds'));
const GPU_ARGS = [
  '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist',
  '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--disable-background-timer-throttling', '--disable-gpu-vsync', '--disable-frame-rate-limit',
];

/** Tiles per world: [file under public/assets, label]. Moods: sky top/bottom, sun colour/intensity, env intensity. */
const WORLDS = [
  {
    name: 'terminal1', title: 'Terminal 1 · Blaue Stunde', cols: 5,
    mood: { top: '#5d7ea6', bottom: '#f2c3a0', sun: '#ffd9b0', sunI: 1.8, env: 0.75, fill: '#8fb0d8', ground: '#b9b0b3' },
    tiles: [
      ['t1_gate_facade.glb', 'gate facade + jet bridge'], ['t1_control_tower.glb', 'control tower (radar)'],
      ['t1_deck_railing.glb', 'deck railing kit'], ['t1_runway_lights.glb', 'runway light kit'],
      ['t1_suitcase_kit.glb', 'suitcase kit'], ['props/baggage_tug.glb', 'baggage tug · fal'],
      ['props/baggage_cart.glb', 'baggage cart · fal'], ['t1_pushback_tug.glb', 'pushback tug (bpy)'],
      ['props/follow_me_car.glb', 'follow-me car · fal'], ['props/catering_truck.glb', 'catering truck · fal'],
    ],
  },
  {
    name: 'hype-lab', title: 'Hype Lab · Großraumbüro am Abend', cols: 4,
    mood: { top: '#3c3550', bottom: '#f0b99a', sun: '#ffe6c4', sunI: 2.0, env: 0.85, fill: '#c9a6e8', ground: '#c7a98f' },
    tiles: [
      ['hl_office_shell.glb', 'office shell'], ['hl_desk_kit.glb', 'workstation kit'],
      ['hl_whiteboard.glb', 'whiteboard'], ['hl_holo_projector.glb', 'holo projector'],
      ['props/robot_vacuum.glb', 'robot vacuum · fal'], ['props/espresso_machine.glb', 'espresso machine · fal'],
      ['props/foosball_table.glb', 'foosball table · fal'],
    ],
  },
  {
    name: 'the-cloud', title: 'The Cloud · Neon-Nacht', cols: 3,
    mood: { top: '#1f2440', bottom: '#6b4d7a', sun: '#bfe6ff', sunI: 1.5, env: 0.7, fill: '#7fe6d6', ground: '#5d5a78' },
    tiles: [
      ['cl_server_rack.glb', 'server rack (LED groups)'], ['cl_cooling_pod.glb', 'cooling pod (fan)'],
      ['cl_cloud_island.glb', 'cloud island'], ['props/agi_core.glb', 'AGI core · fal'],
      ['props/maintenance_bot.glb', 'maintenance bot · fal'],
    ],
  },
];

const VIEWER_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;overflow:hidden;font-family:-apple-system,Helvetica,sans-serif}
#labels{position:absolute;inset:0;pointer-events:none}
.l{position:absolute;color:#fff8ee;font-size:15px;font-weight:600;text-shadow:0 1px 3px #0008;padding:8px 10px}
.t{position:absolute;right:14px;bottom:10px;color:#fff8ee;font-size:20px;font-weight:700;text-shadow:0 1px 4px #0009}
</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
</head><body><div id="labels"></div><script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight); renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.setScissorTest(true); renderer.autoClear = false;
document.body.appendChild(renderer.domElement);
const env = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('/three/examples/jsm/libs/draco/gltf/'));
function gradient(top, bottom) {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d'); const lg = g.createLinearGradient(0, 0, 0, 256);
  lg.addColorStop(0, top); lg.addColorStop(1, bottom); g.fillStyle = lg; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
window.renderSheet = async (world) => {
  const { mood, tiles, cols, title } = world;
  const rows = Math.ceil(tiles.length / cols);
  const tw = Math.floor(innerWidth / cols), th = Math.floor(innerHeight / rows);
  const labels = document.getElementById('labels'); labels.innerHTML = '';
  const info = [];
  renderer.setScissor(0, 0, innerWidth, innerHeight); renderer.setClearColor(mood.bottom); renderer.clear();
  for (let i = 0; i < tiles.length; i++) {
    const [file, label] = tiles[i];
    const scene = new THREE.Scene(); scene.background = gradient(mood.top, mood.bottom);
    scene.environment = env; scene.environmentIntensity = mood.env;
    const sun = new THREE.DirectionalLight(mood.sun, mood.sunI); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    const fill = new THREE.DirectionalLight(mood.fill, 0.6);
    scene.add(sun, sun.target, fill);
    const model = (await loader.loadAsync('/assets/' + file)).scene;
    let tris = 0; const names = [];
    model.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true;
      tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; names.push(o.name); } });
    scene.add(model);
    const box = new THREE.Box3().setFromObject(model); const size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3()); const r = size.length() / 2;
    const ground = new THREE.Mesh(new THREE.CircleGeometry(r * 1.6, 64), new THREE.MeshStandardMaterial({ color: mood.ground, roughness: 0.95 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = box.min.y - 0.001; ground.receiveShadow = true; scene.add(ground);
    const cam = new THREE.PerspectiveCamera(35, tw / th, r / 200, r * 30);
    const d = r / Math.sin(THREE.MathUtils.degToRad(17.5)) * 0.95;
    cam.position.set(c.x + d * 0.55, c.y + d * 0.38, c.z + d * 0.75); cam.lookAt(c);
    sun.position.set(c.x + r * 2, c.y + r * 3, c.z + r * 2.5); sun.target.position.copy(c);
    fill.position.set(c.x - r * 3, c.y + r, c.z - r);
    const sc = sun.shadow.camera; sc.left = sc.bottom = -r * 1.6; sc.right = sc.top = r * 1.6; sc.far = r * 10; sc.updateProjectionMatrix();
    const col = i % cols, row = Math.floor(i / cols);
    const x = col * tw, y = innerHeight - (row + 1) * th;
    renderer.setViewport(x, y, tw, th); renderer.setScissor(x, y, tw, th); renderer.clear();
    renderer.render(scene, cam);
    const el = document.createElement('div'); el.className = 'l'; el.style.left = x + 'px'; el.style.top = row * th + 'px';
    el.textContent = label + ' · ' + Math.round(tris) + ' tris'; labels.appendChild(el);
    info.push({ file, label, tris: Math.round(tris), meshes: names.length, size: size.toArray().map((v) => +v.toFixed(2)) });
  }
  const t = document.createElement('div'); t.className = 't'; t.textContent = title; labels.appendChild(t);
  return info;
};
window.viewerReady = true;
</script></body></html>`;

const MIME = { '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.html': 'text/html' };

mkdirSync(OUT, { recursive: true });
let browser;
let code = 0;
try {
  browser = await chromium.launch({ headless: !argv.includes('--headed'), args: GPU_ARGS });
  const page = await browser.newPage({ viewport: { width: 1600, height: 820 } });
  const host = 'http://world-sheets.local';
  await page.route(`${host}/**`, (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    let file = null;
    if (path === '/') return route.fulfill({ body: VIEWER_HTML, contentType: 'text/html' });
    if (path.startsWith('/three/')) file = join(ROOT, 'node_modules/three', path.slice(7));
    if (path.startsWith('/assets/')) file = join(ROOT, 'public/assets', path.slice(8));
    if (!file || path.includes('..') || !existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ body: readFileSync(file), contentType: MIME[extname(file)] ?? 'application/octet-stream' });
  });
  page.on('pageerror', (e) => console.error('  [viewer]', e.message));
  await page.goto(`${host}/`);
  await page.waitForFunction(() => window.viewerReady === true);
  const gpu = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  });
  console.log(`GPU: ${gpu}`);
  if (/swiftshader|llvmpipe|software/i.test(gpu)) throw new Error('software WebGL renderer detected');
  const report = { date: new Date().toISOString(), gpu, worlds: {} };
  for (const w of WORLDS) {
    report.worlds[w.name] = await page.evaluate((world) => window.renderSheet(world), w);
    await page.waitForTimeout(200);
    const file = join(OUT, `sheet-${w.name}.png`);
    await page.screenshot({ path: file });
    console.log(`  ${w.name}: ${w.tiles.length} assets → ${file}`);
  }
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
} catch (e) {
  console.error(`✖ ${e.message}`);
  code = 1;
} finally {
  await browser?.close();
}
process.exit(code);
