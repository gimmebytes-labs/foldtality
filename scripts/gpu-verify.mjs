#!/usr/bin/env node
// Mac mini GPU verification: real hardware WebGL (ANGLE Metal) screenshots + FPS
// of the production build, optionally plus a three.js render of every GLB in public/assets.
//
//   node scripts/gpu-verify.mjs [--build] [--headed] [--assets] [--credits] [--levels 1,2,3 | --levels terminal-one,hype-lab]
//                               [--seconds 5] [--out screenshots/gpu-verify] [--allow-software]
//
// --credits plays the full in-game credits parade (GIMME-111) in real time: one screenshot per
// parade section plus the frame-time stats of the whole 56 s run.
//
// Expects `make build` (dist/) unless --build is passed. Serves dist/ with `vite preview`
// on a private port and stops it again. Exits 1 if the renderer is a software
// rasterizer (SwiftShader/llvmpipe), because those numbers say nothing about the real look.
import { chromium } from '@playwright/test';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const flag = (k) => argv.includes(`--${k}`);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };

const OUT = resolve(ROOT, opt('out', 'screenshots/gpu-verify'));
const SECONDS = Number(opt('seconds', '5'));
// Registry positions (1-based) or level ids; default: every level in the registry.
const LEVELS = opt('levels', '').split(',').filter(Boolean);
const PORT = Number(opt('port', '4199'));
const BASE = `http://127.0.0.1:${PORT}`;

// Hardware WebGL via ANGLE's Metal backend. Without the backgrounding/vsync/frame-limit
// flags Chromium throttles requestAnimationFrame to ~5-7 fps in automation, even headed.
const GPU_ARGS = [
  '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist',
  '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--disable-background-timer-throttling', '--disable-gpu-vsync', '--disable-frame-rate-limit',
];

mkdirSync(OUT, { recursive: true });

if (flag('build')) {
  const r = spawnSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
if (!existsSync(join(ROOT, 'dist/index.html'))) {
  console.error('✖ dist/ missing: run `make build` first (or pass --build)');
  process.exit(1);
}

const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
  { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });
const stopServer = () => { if (server.exitCode === null) server.kill('SIGTERM'); };
process.on('exit', stopServer);

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(BASE)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`vite preview did not start:\n${serverLog}`);
}

/** Frame-time stats from requestAnimationFrame over `seconds`. */
const measure = (page, seconds) => page.evaluate((s) => new Promise((done) => {
  const times = [];
  let last = performance.now();
  const end = last + s * 1000;
  const tick = (t) => {
    times.push(t - last);
    last = t;
    if (t < end) requestAnimationFrame(tick);
    else {
      const sorted = [...times].sort((a, b) => a - b);
      const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
      const avg = times.reduce((a, b) => a + b, 0) / times.length;
      done({ frames: times.length, fps: +(1000 / avg).toFixed(1), p50_ms: +q(0.5).toFixed(2),
        p95_ms: +q(0.95).toFixed(2), max_ms: +sorted[sorted.length - 1].toFixed(2) });
    }
  };
  requestAnimationFrame(tick);
}), seconds);

const rendererInfo = (page) => page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
  if (!gl) return { renderer: 'none', vendor: 'none' };
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
    renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
  };
});

async function verifyGame(page, report) {
  await page.goto(BASE);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: join(OUT, 'game-00-intro.png') });
  // Measure gameplay, not the first-visit flyovers (GIMME-95).
  await page.evaluate(() => window.__foldtality_levels.forEach((l) => window.__foldtality_progress.markIntroSeen(l.id)));
  await page.locator('#intro-start-btn').click();
  await page.waitForTimeout(800);
  // Since the v3 registry (GIMME-94) levels have string ids: numbers are registry positions.
  const ids = await page.evaluate((want) => {
    const all = window.__foldtality_levels.map((l) => l.id);
    if (!want.length) return all;
    return want.map((w) => (/^\d+$/.test(w) ? all[Number(w) - 1] : w)).filter((id) => all.includes(id));
  }, LEVELS);
  for (const id of ids) {
    await page.evaluate((lvl) => {
      window.__foldtality_progress.unlockAll();
      const levels = window.__foldtality_levels;
      window.__foldtality_game.startCampaignLevel(typeof lvl === 'number' ? levels[lvl - 1].id : lvl);
      // Measure the level itself, not its first-visit intro flyover.
      window.__foldtality_game.director.stop();
    }, id);
    await page.waitForTimeout(2600);
    const stats = await measure(page, SECONDS);
    const shot = `game-${id}-table.png`;
    await page.screenshot({ path: join(OUT, shot) });
    let aimShot = null;
    try {
      await page.evaluate(() => window.__foldtality_game.enterAimingMode());
      await page.waitForTimeout(1800);
      aimShot = `game-${id}-aim.png`;
      await page.screenshot({ path: join(OUT, aimShot) });
    } catch (e) {
      console.warn(`  (aim shot skipped: ${e.message.split('\n')[0]})`);
    }
    report.levels.push({ level: id, ...stats, screenshots: [shot, aimShot].filter(Boolean) });
    console.log(`  level ${id}: ${stats.fps} fps, p50 ${stats.p50_ms} ms, p95 ${stats.p95_ms} ms`);
  }
}

/** Credits parade (GIMME-111): real-time run, a screenshot in every section, FPS over the whole parade. */
async function verifyCredits(page, report) {
  await page.evaluate(() => {
    const g = window.__foldtality_game;
    window.__foldtality_progress.unlockAll();
    g.startCampaignLevel(window.__foldtality_levels.find((l) => l.isFinale).id);
    g.director.stop();
  });
  await page.waitForTimeout(1500);
  // Screenshot moments on the music clock: mid-move in every section, the finale card at the end.
  const moments = [
    ['garden', 4.8], ['terminal1', 17.6], ['hypeLab', 24.6], ['theCloud', 36.4],
    ['applePark', 45.2], ['applePark-closeup', 48.6], ['outro', 54.4],
  ];
  const started = await page.evaluate(() => window.__foldtality_game.playCredits({ trigger: 'replay' }));
  if (!started) throw new Error('credits did not start');
  const frames = page.evaluate((s) => new Promise((done) => {
    const times = [];
    let last = performance.now();
    const end = last + s * 1000;
    const tick = (t) => { times.push(t - last); last = t; if (t < end) requestAnimationFrame(tick); else done(times); };
    requestAnimationFrame(tick);
  }), 55.5);
  const shots = [];
  for (const [name, at] of moments) {
    await page.waitForFunction((t) => window.__foldtality_game.credits.paradeTime >= t || !window.__foldtality_game.credits.isActive, at, { timeout: 90_000, polling: 50 });
    const file = `credits-${String(shots.length + 1).padStart(2, '0')}-${name}.png`;
    await page.screenshot({ path: join(OUT, file) });
    const section = await page.evaluate(() => window.__foldtality_game.credits.section);
    shots.push({ file, section, at });
    console.log(`  credits ${name} @ ${at}s → ${file} (section ${section})`);
  }
  const times = await frames;
  const sorted = [...times].sort((a, b) => a - b);
  const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  const stats = { frames: times.length, fps: +(1000 / avg).toFixed(1), p50_ms: +q(0.5).toFixed(2), p95_ms: +q(0.95).toFixed(2), max_ms: +sorted.at(-1).toFixed(2) };
  await page.waitForFunction(() => !window.__foldtality_game.credits.isActive, null, { timeout: 30_000 });
  const visited = await page.evaluate(() => window.__foldtality_game.credits.visited);
  report.credits = { ...stats, visited, screenshots: shots };
  console.log(`  credits: ${stats.fps} fps, p50 ${stats.p50_ms} ms, p95 ${stats.p95_ms} ms, max ${stats.max_ms} ms · ${visited.join(' → ')}`);
}

// Minimal three.js viewer for the optimised GLBs (Draco + WebP), independent of src/.
const VIEWER_HTML = `<!doctype html><html><head><style>html,body{margin:0;height:100%;background:#cfe3ea}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
</head><body><script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight); renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xcfe3ea);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.8;
const sun = new THREE.DirectionalLight(0xfff0d8, 2.2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
scene.add(sun, sun.target);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0xf4e4c8, roughness: 0.95 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.01, 5000);
const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('/three/examples/jsm/libs/draco/gltf/'));
let current = null;
window.showAsset = async (url) => {
  if (current) scene.remove(current);
  const gltf = await loader.loadAsync(url);
  current = gltf.scene; scene.add(current);
  let meshes = 0, tris = 0; const names = [];
  current.traverse((o) => { if (o.isMesh) { meshes++; o.castShadow = o.receiveShadow = true;
    tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; names.push(o.name); } });
  const box = new THREE.Box3().setFromObject(current); const size = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3()); const r = size.length() / 2;
  ground.scale.setScalar(r * 30);
  const d = r / Math.sin(THREE.MathUtils.degToRad(20)) * 1.05;
  camera.position.set(c.x + d * 0.5, c.y + d * 0.35, c.z + d * 0.8); camera.lookAt(c);
  camera.near = d / 1000; camera.far = d * 20; camera.updateProjectionMatrix();
  sun.position.set(c.x + r * 2, c.y + r * 3, c.z + r * 2); sun.target.position.copy(c);
  const sc = sun.shadow.camera; sc.left = sc.bottom = -r * 1.5; sc.right = sc.top = r * 1.5; sc.far = r * 10; sc.updateProjectionMatrix();
  return { meshes, tris: Math.round(tris), size: size.toArray().map((v) => +v.toFixed(3)), names };
};
renderer.setAnimationLoop(() => renderer.render(scene, camera));
window.viewerReady = true;
</script></body></html>`;

const MIME = { '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.html': 'text/html' };

async function verifyAssets(context, report) {
  const page = await context.newPage();
  const host = 'http://gpu-verify.local';
  await page.route(`${host}/**`, (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    let file = null;
    if (path === '/') return route.fulfill({ body: VIEWER_HTML, contentType: 'text/html' });
    if (path.startsWith('/three/')) file = join(ROOT, 'node_modules/three', path.slice(7));
    if (path.startsWith('/assets/')) file = join(ROOT, 'public/assets', path.slice(8));
    if (!file || !existsSync(file) || file.includes('..')) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ body: readFileSync(file), contentType: MIME[extname(file)] ?? 'application/octet-stream' });
  });
  page.on('pageerror', (e) => console.error('  [viewer]', e.message));
  await page.goto(`${host}/`);
  await page.waitForFunction(() => window.viewerReady === true);
  const files = readdirSync(join(ROOT, 'public/assets')).filter((f) => f.endsWith('.glb')).sort();
  for (const f of files) {
    const info = await page.evaluate((u) => window.showAsset(u), `/assets/${f}`);
    await page.waitForTimeout(600);
    const stats = await measure(page, Math.min(SECONDS, 2));
    const shot = `asset-${f.replace('.glb', '')}.png`;
    await page.screenshot({ path: join(OUT, shot) });
    report.assets.push({ file: f, ...info, fps: stats.fps, p95_ms: stats.p95_ms, screenshot: shot });
    console.log(`  ${f}: ${info.meshes} meshes, ${info.tris} tris, ${stats.fps} fps`);
  }
  await page.close();
}

let exitCode = 0;
let browser;
try {
  await waitForServer();
  browser = await chromium.launch({ headless: !flag('headed'), args: GPU_ARGS });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error('  [pageerror]', e.message));
  await page.goto(BASE);
  const gpu = await rendererInfo(page);
  const software = /swiftshader|llvmpipe|software/i.test(gpu.renderer);
  console.log(`GPU: ${gpu.renderer} (${gpu.vendor})`);
  const report = {
    date: new Date().toISOString(), commit: spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim(),
    browser: `chromium ${browser.version()}`, headless: !flag('headed'), gpu, hardware: !software,
    measureSeconds: SECONDS, levels: [], assets: [],
  };
  if (software && !flag('allow-software')) {
    throw new Error('software WebGL renderer detected; this run would not show the real GPU look (use --allow-software to continue anyway)');
  }
  if (!flag('credits-only')) await verifyGame(page, report);
  else {
    await page.evaluate(() => window.__foldtality_levels.forEach((l) => window.__foldtality_progress.markIntroSeen(l.id)));
    await page.locator('#intro-start-btn').click();
    await page.waitForTimeout(800);
  }
  if (flag('credits') || flag('credits-only')) await verifyCredits(page, report);
  if (flag('assets')) await verifyAssets(context, report);
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`✔ report + screenshots in ${OUT}`);
} catch (e) {
  console.error(`✖ ${e.message}`);
  exitCode = 1;
} finally {
  await browser?.close();
  stopServer();
}
process.exit(exitCode);
