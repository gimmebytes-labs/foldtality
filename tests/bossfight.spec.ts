import { test, expect, type Page, type TestInfo } from '@playwright/test';

// GIMME-99: Bossfight 2.0 — Stage 1 paper / foil → Stage 2 water bombs (IPX8) → Stage 3 sandblaster
// into the hinge → FOLDTALITY READY → Paper Rocket takedown.

async function boot(page: Page) {
  await page.addInitScript(() => {
    try { localStorage.setItem('foldtality_intro_seen_v1', JSON.stringify(['backyard-blitz', 'terminal-one', 'skyline-express', 'one-more-thing'])); } catch { /* storage blocked */ }
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => !!(window as any).__foldtality_game), { timeout: 60_000 }).toBe(true);
  await page.locator('#intro-start-btn').click();
}

async function startBoss(page: Page) {
  await page.evaluate(() => {
    const w = window as any;
    w.__events = [];
    w.__callouts = [];
    w.__banners = [];
    const g = w.__foldtality_game;
    const prev = g.onEvent;
    g.onEvent = (e: any) => {
      w.__events.push(e.type === 'foldtality' || e.type === 'rocket' ? `${e.type}:${e.state}` : e.type);
      if (e.type === 'boss-callout') w.__callouts.push(e.text);
      if (e.type === 'banner') w.__banners.push(e.title);
      prev?.(e);
    };
    w.__foldtality_progress.unlockAll();
    g.startCampaignLevel('one-more-thing');
    // Keep the Unfold Ray quiet so it cannot flatten a sheet mid-test.
    w.__rayHold = setInterval(() => { if (g.boss) g.boss.rayCooldown = 99; }, 50);
  });
  await expect(page.locator('#boss-hud')).not.toHaveClass(/hidden/);
}

async function shot(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await info.attach(name, { path, contentType: 'image/png' });
}

const onTable = (page: Page) => expect.poll(() => page.evaluate(() => {
  const g = (window as any).__foldtality_game;
  return g.phase !== 'flying' && !g.paper.isFlying && !g.isBurstFolding && !g.isFoldHolding && !g.director.isActive;
}), { timeout: 60_000 }).toBe(true);

const arsenal = (page: Page) => page.evaluate(() => {
  const g = (window as any).__foldtality_game;
  const a = g.encounter.arsenal;
  const m = g.boss?.boss.iphoneDuoModel;
  return {
    ammo: g.bossAmmo as string | null,
    flightAmmo: a.flightAmmo as string,
    stage: a.stage as number,
    hp: g.boss?.hp as number,
    phase: g.boss?.phase as number,
    particles: a.particles.count as number,
    wetness: m?.wetness as number,
    grit: m?.grit as number,
    fold: m?.currentFoldAngle as number
  };
});

/**
 * A real throw at the boss: Perfect Focus with the boss marked, aim searched so iAim locks
 * onto it, then the flight resolves through the normal contact test.
 */
async function throwAtBoss(page: Page) {
  // A flat sheet doesn't reach the boss 30 m up the sky: fold it with Good releases first
  // (Good, not Perfect, so the Paper Rocket streak never ignites).
  for (let i = 0; i < 6; i++) {
    await onTable(page);
    const folds = await page.evaluate(() => (window as any).__foldtality_game.paper.folds);
    if (folds >= 5) break;
    await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      const t0 = performance.now();
      if (!g.beginFoldHold(t0)) return;
      const b = g.burst;
      g.releaseFoldHold(t0 + b.beatMs * (b.goodStart + (b.perfectStart - b.goodStart) / 2));
    });
  }
  await onTable(page);
  return page.evaluate(() => {
    const g = (window as any).__foldtality_game;
    g.enterAimingMode();
    g.adjustPower(100);
    const target = g.getAllTargets().find((t: any) => t.bird?.type === 'iphone_duo');
    g.selectTarget(target);
    g.lastShotPerfect = true;
    let aim: number[] | null = null;
    for (let p = 10; p <= 70 && !aim; p += 2.5) {
      for (let y = -60; y <= 60; y += 2.5) {
        g.setAim(p, y);
        if (g.pickHomingTarget()?.bird?.type === 'iphone_duo') { aim = [p, y]; break; }
      }
    }
    if (aim) g.setAim(aim[0], aim[1]);
    g.lastShotPerfect = true;
    g.lastShotAccuracy = 1;
    g.launchPaper(true);
    return {
      aim,
      flightAmmo: g.encounter.arsenal.flightAmmo as string,
      homing: g.homingTarget?.bird?.type ?? null,
      payload: g.scene.getObjectByName('boss-ammo-payload').visible as boolean
    };
  });
}

/** Throw away from the boss (a miss). */
async function throwAway(page: Page) {
  await onTable(page);
  return page.evaluate(() => {
    const g = (window as any).__foldtality_game;
    g.enterAimingMode();
    g.setAim(12, 60);
    g.launchPaper();
    return g.encounter.arsenal.flightAmmo as string;
  });
}

const setHp = (page: Page, hp: number) => page.evaluate((v) => {
  const b = (window as any).__foldtality_game.boss;
  b.boss.health = v;
  b.syncPhase();
}, hp);

/** Fold one burst of 1 fold, released in the gold: a Perfect release. */
async function perfectRelease(page: Page) {
  await onTable(page);
  return page.evaluate(() => {
    const g = (window as any).__foldtality_game;
    const t0 = performance.now();
    if (!g.beginFoldHold(t0)) return null;
    const b = g.burst;
    const q = g.releaseFoldHold(t0 + b.beatMs * (b.perfectStart + (1 - b.perfectStart) / 2));
    return q ? g.crease.perfectReleases : null;
  });
}

test.describe('Foldtality - Bossfight 2.0: paper / foil → water → sandblaster → FOLDTALITY', () => {
  test.afterEach(async ({ page }) => {
    await page.evaluate(() => clearInterval((window as any).__rayHold)).catch(() => {});
  });

  test('three stages with their own ammo, effects and HUD, ending in the Paper Rocket takedown', async ({ page }, info) => {
    test.setTimeout(420_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await boot(page);
    await startBoss(page);

    // ---- Stage 1: paper / foil against the Keynote Shield ----
    let a = await arsenal(page);
    expect(a).toMatchObject({ ammo: 'paper', stage: 1, phase: 1, hp: 12 });
    await expect(page.locator('#boss-phase-badge')).toHaveText('Stage 1 · Keynote Shield');
    await expect(page.locator('#boss-ammo')).toHaveText('📄 Paper');
    await expect(page.locator('#boss-stages span.active')).toHaveText('📄 Paper / Foil');
    // Foil counts as stage-1 ammo too.
    const foil = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      g.paper.materialType = 'foil';
      const ammo = g.bossAmmo;
      g.paper.materialType = 'paper';
      return ammo;
    });
    expect(foil).toBe('foil');

    let t = await throwAtBoss(page);
    expect(t.homing).toBe('iphone_duo');
    expect(t.flightAmmo).toBe('paper');
    await expect.poll(async () => (await arsenal(page)).hp, { timeout: 60_000 }).toBeLessThan(12);
    await page.waitForTimeout(420);
    await shot(page, info, 'stage1-keynote-shield');

    // ---- Stage 2: the hit that cracks the shield switches the arena to water bombs ----
    await onTable(page);
    await page.evaluate(() => { (window as any).__foldtality_game.boss.boss.health = 9; });
    await throwAtBoss(page);
    await expect.poll(async () => (await arsenal(page)).phase, { timeout: 60_000 }).toBe(2);
    a = await arsenal(page);
    expect(a.hp).toBeGreaterThanOrEqual(5); // one hit never skips the water stage
    expect(a.ammo).toBe('water');
    expect(await page.evaluate(() => (window as any).__callouts)).toContain('IPX8 WATER RESISTANT!');
    expect(await page.evaluate(() => (window as any).__banners)).toContain('💧 STAGE 2 · IPX8 WATER TEST');
    await expect(page.locator('#boss-callout')).toHaveText('IPX8 WATER RESISTANT!');
    await expect(page.locator('#boss-ammo')).toHaveText('💧 Water bomb');
    await expect(page.locator('#boss-stages span.active')).toHaveText('💧 Water');

    // Balance fixture: a light water bomb so the screenshot stays in stage 2 (weak spot ×2 = 2 damage).
    await onTable(page);
    await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      g.boss.boss.health = 8;
      g.shotDamage = () => 1;
    });
    const hp2 = 8;
    t = await throwAtBoss(page);
    expect(t.flightAmmo).toBe('water');
    expect(t.payload).toBe(true); // the water bomb rides with the sheet
    await expect.poll(async () => (await arsenal(page)).hp, { timeout: 60_000 }).toBeLessThan(hp2);
    a = await arsenal(page);
    expect(a.wetness).toBeGreaterThan(0.3); // display glitches: water on the screen
    expect(a.particles).toBeGreaterThan(50); // splash
    expect(a.phase).toBe(2);
    await page.waitForTimeout(420);
    await shot(page, info, 'stage2-water-ipx8');
    await page.evaluate(() => { delete (window as any).__foldtality_game.shotDamage; });

    // ---- Stage 3: sandblaster, sand in the hinge, hinge jams half open ----
    await onTable(page);
    await setHp(page, 4);
    a = await arsenal(page);
    expect(a).toMatchObject({ phase: 3, ammo: 'sand' });
    expect(await page.evaluate(() => (window as any).__callouts)).toContain('WARNING: PARTICLE IN HINGE — WARRANTY VOID!');
    await expect(page.locator('#boss-callout')).toHaveText('WARNING: PARTICLE IN HINGE — WARRANTY VOID!');
    await page.waitForTimeout(600);
    await shot(page, info, 'stage3-warranty-void-callout');
    await expect(page.locator('#boss-ammo')).toHaveText('⏳ Sandblaster');
    await expect(page.locator('#boss-stages span.active')).toHaveText('⏳ Sandblaster');
    // Half open: between flat (0) and pocket mode (~1.5).
    await expect.poll(async () => (await arsenal(page)).fold, { timeout: 30_000 }).toBeGreaterThan(0.55);
    a = await arsenal(page);
    expect(a.fold).toBeLessThan(0.9);

    // Balance fixture: a light sand cone so the hinge-panic screenshot stays in stage 3 (no FOLDTALITY overlay yet).
    await page.evaluate(() => { (window as any).__foldtality_game.shotDamage = () => 0.5; });
    t = await throwAtBoss(page);
    expect(t.flightAmmo).toBe('sand');
    expect(t.payload).toBe(true);
    await expect.poll(async () => (await arsenal(page)).hp, { timeout: 60_000 }).toBeLessThan(4);
    a = await arsenal(page);
    expect(a.grit).toBeGreaterThan(0.3);
    expect(a.particles).toBeGreaterThan(50);
    // The sandblaster never skips the finisher: at least 1 HP is left for FOLDTALITY.
    expect(a.hp).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as any).__foldtality_game.boss.alive)).toBe(true);
    await page.waitForTimeout(420);
    expect(a.hp).toBeGreaterThan(2);
    expect(a.ammo).toBe('sand');
    await shot(page, info, 'stage3-sandblaster-hinge-panic');
    await page.evaluate(() => { delete (window as any).__foldtality_game.shotDamage; });

    // ---- FOLDTALITY READY: back to paper for the Paper Rocket ----
    await onTable(page);
    if ((await arsenal(page)).hp > 2) await setHp(page, 2);
    await expect(page.locator('#foldtality-ready')).not.toHaveClass(/hidden/, { timeout: 30_000 });
    expect((await arsenal(page)).ammo).toBe('paper');
    await expect(page.locator('#boss-ammo')).toHaveText('📄 Paper');
    expect(await page.evaluate(() => (window as any).__callouts)).toContain('Back to paper. One Paper Rocket into the jammed hinge.');

    for (let i = 1; i <= 3; i++) expect(await perfectRelease(page)).toBe(i);
    await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.paper.rocketArmed), { timeout: 60_000 }).toBe(true);
    await shot(page, info, 'stage3-foldtality-ready');
    await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      g.enterAimingMode();
      g.setAim(35, 20);
      g.launchPaper(true);
    });
    expect(await page.evaluate(() => (window as any).__foldtality_game.encounter.arsenal.flightAmmo)).toBe('paper');
    expect(await page.evaluate(() => (window as any).__foldtality_game.takedown.state)).toBe('chase');
    await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.boss.alive), { timeout: 120_000 }).toBe(false);
    await expect.poll(() => page.evaluate(() => (window as any).__events), { timeout: 60_000, intervals: [50] }).toContain('foldtality:impact');
    await shot(page, info, 'foldtality-takedown');
    await expect(page.locator('#faltality-title')).toHaveText('F O L D T A L I T Y');
    await expect.poll(() => page.evaluate(() => (window as any).__events), { timeout: 90_000 }).toContain('level-complete');
    expect(errors).toEqual([]);
  });

  test('no softlocks: misses, stage changes mid-flight and restarts always hand the sheet back', async ({ page }) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await boot(page);
    await startBoss(page);

    // Missed water bomb: splash, MISS, back on the table with paper ammo state reset.
    await setHp(page, 8);
    expect((await arsenal(page)).ammo).toBe('water');
    const sheets0 = await page.evaluate(() => (window as any).__foldtality_game.levelSheetsRemaining);
    expect(await throwAway(page)).toBe('water');
    await onTable(page);
    let a = await arsenal(page);
    expect(a.flightAmmo).toBe('paper');
    expect(a.ammo).toBe('water');
    expect(await page.evaluate(() => (window as any).__foldtality_game.levelSheetsRemaining)).toBe(sheets0 - 1);
    expect(await page.evaluate(() => (window as any).__foldtality_game.scene.getObjectByName('boss-ammo-payload').visible)).toBe(false);

    // Stage change while a water bomb is in the air: the flight ends normally, next throw is sand.
    expect(await throwAway(page)).toBe('water');
    await setHp(page, 4);
    await onTable(page);
    a = await arsenal(page);
    expect(a).toMatchObject({ phase: 3, ammo: 'sand', flightAmmo: 'paper' });

    // Missed sandblast.
    expect(await throwAway(page)).toBe('sand');
    await onTable(page);
    expect((await arsenal(page)).flightAmmo).toBe('paper');

    // Fast reset mid-flight (R / skip).
    expect(await throwAway(page)).toBe('sand');
    await page.evaluate(() => (window as any).__foldtality_game.fastResetFlight());
    await onTable(page);
    expect(await page.evaluate(() => (window as any).__foldtality_game.scene.getObjectByName('boss-ammo-payload').visible)).toBe(false);

    // Restart: stage damage and particles are gone, stage 1 again.
    await page.evaluate(() => (window as any).__foldtality_game.retryCurrentLevel());
    await onTable(page);
    a = await arsenal(page);
    expect(a).toMatchObject({ phase: 1, ammo: 'paper', hp: 12, wetness: 0, grit: 0 });
    await expect(page.locator('#boss-stages span.active')).toHaveText('📄 Paper / Foil');
    expect(errors).toEqual([]);
  });

  test('normal levels keep plain paper: no boss ammo, payload or stage effects', async ({ page }) => {
    test.setTimeout(120_000);
    await boot(page);
    await page.evaluate(() => (window as any).__foldtality_game.startCampaignLevel('backyard-blitz'));
    await expect(page.locator('#boss-hud')).toHaveClass(/hidden/);
    expect((await arsenal(page)).ammo).toBeNull();
    expect(await throwAway(page)).toBe('paper');
    expect(await page.evaluate(() => (window as any).__foldtality_game.scene.getObjectByName('boss-ammo-payload').visible)).toBe(false);
    await onTable(page);
    expect((await arsenal(page)).particles).toBe(0);
  });
});
