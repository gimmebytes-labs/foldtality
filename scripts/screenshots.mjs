// Captures QA / marketing screenshots of every campaign level.
// Usage: node scripts/screenshots.mjs [baseUrl] [outDir]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const baseUrl = process.argv[2] || 'http://127.0.0.1:5193';
const outDir = process.argv[3] || 'screenshots';
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.error('[pageerror]', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error('[console]', m.text()); });

// JPEG keeps review images small (~150 KB); a failing shot must not abort the run.
const shot = async (name) => {
  try {
    await page.screenshot({ path: `${outDir}/${name}.jpg`, type: 'jpeg', quality: 72, timeout: 45000 });
  } catch (e) {
    console.error(`[shot] ${name} failed: ${e.message.split('\n')[0]}`);
  }
};
const game = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);

await page.goto(baseUrl);
await wait(2500);
await shot('00-intro');
await page.locator('#intro-start-btn').click();
await wait(800);

async function fold(n) {
  for (let i = 0; i < n; i++) {
    await page.waitForFunction(() => !window.__foldtality_game.paper.isFolding, null, { timeout: 30000 }).catch(() => {});
    await game(() => window.__foldtality_game.executeFold('perfect'));
    await wait(750);
  }
  await page.waitForFunction(() => !window.__foldtality_game.paper.isFolding, null, { timeout: 30000 }).catch(() => {});
}

async function focusShot() {
  await game(() => window.__foldtality_game.startChargingShot());
  // Wait until the ring is close to perfect (half a period ≈ 550 ms).
  await wait(520);
}

for (const id of [1, 2, 3]) {
  await game((lvl) => {
    window.__foldtality_progress.unlockAll();
    window.__foldtality_game.startCampaignLevel(lvl);
  }, id);
  await wait(2600);
  await shot(`l${id}-1-table`);

  await fold(id === 3 ? 5 : 3);
  await game(() => window.__foldtality_game.beginFoldHold());
  await wait(250);
  await shot(`l${id}-2-folding`);
  await game(() => window.__foldtality_game.releaseFoldHold());
  // Fold bursts animate on real frames; on software GL wait until the table is idle.
  await page.waitForFunction(() => !window.__foldtality_game.isBurstFolding, null, { timeout: 30000 }).catch(() => {});
  await wait(600);

  await game(() => window.__foldtality_game.enterAimingMode());
  await wait(1800);
  await shot(`l${id}-3-aim`);

  await focusShot();
  await shot(`l${id}-4-focus`);
  await game(() => window.__foldtality_game.releaseChargeShot());
  await wait(260);
  await shot(`l${id}-5-flight`);
  await wait(500);
  await shot(`l${id}-6-impact`);
  // Manga ink frame (normally ~0.12 s on Perfect Focus); held longer so the capture lands on it.
  await game(() => window.__foldtality_game.postfx.inkFrame(1.5));
  await wait(200);
  await shot(`l${id}-7-ink`);
  await wait(1800);
}

// Boss: phase 2 + Unfold Ray telegraph
await game(() => {
  const g = window.__foldtality_game;
  g.startCampaignLevel(3);
});
await wait(1500);
await game(() => {
  const g = window.__foldtality_game;
  g.boss.boss.health = 7;
  g.boss.syncPhase();
  g.boss.rayCooldown = 99;
});
await fold(4);
await game(() => window.__foldtality_game.enterAimingMode());
await wait(1200);
await game(() => { window.__foldtality_game.boss.rayCooldown = 0.1; });
await wait(900);
await shot('l3-8-boss-phase2-ray');
await wait(1400);
await shot('l3-9-ray-fired');

// Finale
await game(() => {
  const g = window.__foldtality_game;
  g.boss.boss.health = 1;
  g.boss.syncPhase();
  g.boss.rayCooldown = 99;
  g.enterAimingMode();
});
await wait(600);
await game(() => {
  const g = window.__foldtality_game;
  // Deterministic killing blow: launch, then resolve the hit directly (swiftshader frame
  // times make a real flight unreliable in CI).
  g.launchPaper(true);
  g.lastShotPerfect = true;
  g.encounter.onBossHit(g.boss.boss);
});
await wait(1300);
await shot('l3-10-finale');
await wait(2500);
await shot('l3-11-finale-orbit');
await wait(4000);
await shot('l3-12-result');

await browser.close();
console.log('done');
