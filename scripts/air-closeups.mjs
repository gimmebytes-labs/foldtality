#!/usr/bin/env node
// Close-up GPU shots of the airborne set dressing (birds, drone, swarm, clouds, FL-404 contrails)
// for before/after comparisons. Same hardware-WebGL setup as gpu-verify.mjs.
//
//   node scripts/air-closeups.mjs [--out screenshots/air] [--port 4198] [--headed]
//
// Expects `make build` (dist/). Each shot freezes the target in place and renders the live
// scene from an extra camera right after the game's own frame (no post FX), so the framing
// stays identical between runs.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const OUT = resolve(ROOT, opt('out', 'screenshots/air'));
const PORT = Number(opt('port', '4198'));
const BASE = `http://127.0.0.1:${PORT}`;
const GPU_ARGS = [
  '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist',
  '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--disable-background-timer-throttling', '--disable-gpu-vsync', '--disable-frame-rate-limit',
];

/** level, target kind, camera offset from the target (world metres), file name. */
const SHOTS = [
  { level: 2, kind: 'drone', offset: [2.5, 1.2, 6.5], name: 'drone' },
  { level: 2, kind: 'seagull', offset: [2.2, 1.4, 6.0], name: 'seagull' },
  { level: 2, kind: 'swarm', offset: [3.0, 1.5, 8.0], name: 'swarm' },
  { level: 2, kind: 'airplane', offset: [0, 5, 30], back: 14, name: 'fl404-contrails' },
  { level: 2, kind: 'cloud', offset: [0, -6, 34], name: 'clouds-skyline' },
  { level: 1, kind: 'pigeon', offset: [2.0, 1.0, 5.0], name: 'pigeon' },
  { level: 1, kind: 'goose', offset: [2.6, 1.4, 6.5], name: 'crane' },
  { level: 1, kind: 'cloud', offset: [0, -6, 34], name: 'clouds-garden' },
];

if (!existsSync(join(ROOT, 'dist/index.html'))) {
  console.error('✖ dist/ missing: run `make build` first');
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });
const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
  { cwd: ROOT, stdio: 'ignore' });
const stop = () => { if (server.exitCode === null) server.kill('SIGTERM'); };
process.on('exit', stop);

let code = 0;
let browser;
try {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(BASE)).ok) break; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  browser = await chromium.launch({ headless: !argv.includes('--headed'), args: GPU_ARGS });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.error('  [pageerror]', e.message));
  await page.goto(BASE);
  await page.waitForTimeout(2500);
  await page.locator('#intro-start-btn').click();
  await page.waitForTimeout(800);
  let current = 0;
  for (const s of SHOTS) {
    if (s.level !== current) {
      await page.evaluate((lvl) => {
        window.__foldtality_progress.unlockAll();
        window.__foldtality_game.startCampaignLevel(lvl);
      }, s.level);
      await page.waitForTimeout(3000);
      current = s.level;
    }
    const ok = await page.evaluate(({ kind, offset, back }) => {
      const game = window.__foldtality_game;
      let target = null;
      if (kind === 'swarm') {
        const b = game.flock.birds[0];
        if (!b) return false;
        // Freeze every swarm anchor so the cluster holds still.
        for (const a of game.flock.anchors) a.speed = 0;
        target = () => b.pos;
      } else if (kind === 'cloud') {
        const clouds = game.atmosphere.clouds.clouds;
        for (const c of clouds) c.speed = 0;
        // Nearest cloud in front of the table.
        const c = [...clouds].sort((a, b) => Math.abs(a.obj.position.x) + Math.abs(a.obj.position.z + 90)
          - Math.abs(b.obj.position.x) - Math.abs(b.obj.position.z + 90))[0];
        target = () => c.obj.position;
      } else {
        const bird = game.birdManager.birds.find((x) => x.type === kind && x.alive);
        if (!bird) return false;
        bird.speed = 0;
        if (back) {
          // Frame the trail: look at a point `back` m behind the target along its local -Z.
          const p = bird.mesh.position.clone();
          const e = bird.mesh.matrixWorld.elements;
          const len = Math.hypot(e[8], e[9], e[10]);
          p.set(p.x - (e[8] / len) * back, p.y - (e[9] / len) * back, p.z - (e[10] / len) * back);
          target = () => p;
        } else {
          target = () => bird.mesh.position;
        }
      }
      const cam = game.camera.clone();
      cam.fov = 35;
      cam.near = 0.1;
      cam.far = 1500;
      cam.updateProjectionMatrix();
      window.__closeup?.stop();
      let on = true;
      const tick = () => {
        if (!on) return;
        const t = target();
        cam.position.set(t.x + offset[0], t.y + offset[1], t.z + offset[2]);
        cam.lookAt(t.x, t.y, t.z);
        game.renderer.setRenderTarget(null);
        game.renderer.render(game.scene, cam);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      window.__closeup = { stop: () => { on = false; } };
      return true;
    }, s);
    if (!ok) { console.warn(`  skipped ${s.name}: no ${s.kind} in level ${s.level}`); continue; }
    // Hide the DOM HUD so only the WebGL canvas is in the shot.
    await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      for (const el of document.querySelectorAll('body *')) {
        if (el !== canvas && !el.contains(canvas)) el.style.visibility = 'hidden';
      }
    });
    await page.waitForTimeout(900);
    await page.screenshot({ path: join(OUT, `air-${s.name}.png`) });
    console.log(`  ${s.name}`);
  }
  await page.evaluate(() => window.__closeup?.stop());
  console.log(`✔ close-ups in ${OUT}`);
} catch (e) {
  console.error(`✖ ${e.message}`);
  code = 1;
} finally {
  await browser?.close();
  stop();
}
process.exit(code);
