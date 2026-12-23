import { test, expect, type Page, type TestInfo } from '@playwright/test';

// GIMME-95: CinematicDirector, level intro flyover, Paper Rocket and the FOLDTALITY takedown.

async function boot(page: Page, introsSeen: boolean) {
  if (introsSeen) {
    await page.addInitScript(() => {
      try { localStorage.setItem('foldtality_intro_seen_v1', JSON.stringify(['backyard-blitz', 'terminal-one', 'skyline-express', 'one-more-thing'])); } catch { /* storage blocked */ }
    });
  }
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => !!(window as any).__foldtality_game), { timeout: 60_000 }).toBe(true);
  await page.locator('#intro-start-btn').click();
}

const director = (page: Page) => page.evaluate(() => {
  const d = (window as any).__foldtality_game.director;
  return { active: d.isActive as boolean, shot: d.currentShotId as string | null, labels: d.labels as string[] };
});

/** Seen intros as persisted in the campaign save v3 (GIMME-98). */
const introsInSave = (page: Page) => page.evaluate(() =>
  (JSON.parse(localStorage.getItem('foldtality_campaign_v3') || '{}').introSeen ?? []) as string[]);

async function shot(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await info.attach(name, { path, contentType: 'image/png' });
}

/** Fold one burst of 1 fold, released in the gold: a Perfect release. */
async function perfectRelease(page: Page) {
  await expect.poll(() => page.evaluate(() => {
    const g = (window as any).__foldtality_game;
    return !g.isBurstFolding && !g.isFoldHolding && g.phase !== 'flying';
  }), { timeout: 60_000 }).toBe(true);
  return page.evaluate(() => {
    const g = (window as any).__foldtality_game;
    const t0 = performance.now();
    if (!g.beginFoldHold(t0)) return null;
    const b = g.burst;
    const q = g.releaseFoldHold(t0 + b.beatMs * (b.perfectStart + (1 - b.perfectStart) / 2));
    return q ? g.crease.perfectReleases : null;
  });
}

async function armRocket(page: Page) {
  for (let i = 1; i <= 3; i++) expect(await perfectRelease(page)).toBe(i);
  await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.paper.rocketArmed), { timeout: 60_000 }).toBe(true);
}

test.describe('Foldtality - cinematics, Paper Rocket & FOLDTALITY takedown', () => {
  test('first visit plays the level intro flyover with bonus-target name plates; Space skips; no replay on revisit', async ({ page }, info) => {
    test.setTimeout(420_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await boot(page, false);

    const d = await director(page);
    expect(d.active).toBe(true);
    expect(d.shot).toBe('intro-backyard-blitz');
    // Name plates: level title, objective birds and the garden bonus targets.
    expect(d.labels[0]).toBe('Backyard Blitz');
    const specials = await page.evaluate(() => (window as any).__foldtality_game.environment.getSpecialTargets().map((s: any) => s.name));
    for (const name of specials.slice(0, 4)) expect(d.labels).toContain(name);
    await expect(page.locator('#cinematic-overlay')).toHaveClass(/active/);
    expect(await page.evaluate(() => document.body.classList.contains('cinematic-active'))).toBe(true);

    // Input is locked: F does not fold while the flyover runs.
    await page.keyboard.down('KeyF');
    expect(await page.evaluate(() => (window as any).__foldtality_game.isFoldHolding)).toBe(false);
    await page.keyboard.up('KeyF');

    // Let the camera reach a bonus-target stop, then capture the name plate.
    await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.director.keyframeIndex), { timeout: 90_000 }).toBeGreaterThanOrEqual(2);
    await expect(page.locator('#cinematic-plate')).toHaveClass(/show/);
    await shot(page, info, 'intro-flyover-nameplate');

    // Space skips at once, back on the table.
    await page.keyboard.press('Space');
    expect((await director(page)).active).toBe(false);
    expect(await page.evaluate(() => (window as any).__foldtality_game.phase)).toBe('folding');
    await expect(page.locator('#cinematic-overlay')).not.toHaveClass(/active/);
    expect(await introsInSave(page)).toContain('backyard-blitz');

    // A held F at level start doesn't eat the intro: it is only marked once it really plays.
    const held = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      const pm = (window as any).__foldtality_progress;
      pm.resetIntros();
      const holding = g.beginFoldHold(performance.now());
      const started = g.playLevelIntro();
      const seen = JSON.parse(localStorage.getItem('foldtality_campaign_v3') || '{}').introSeen ?? [];
      g.releaseFoldHold(performance.now());
      return { holding, started, seen };
    });
    expect(held).toEqual({ holding: true, started: false, seen: [] });
    await expect.poll(() => page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      return !g.isBurstFolding && !g.isFoldHolding;
    }), { timeout: 60_000 }).toBe(true);
    expect(await page.evaluate(() => (window as any).__foldtality_game.playLevelIntro())).toBe(true);
    expect((await director(page)).shot).toBe('intro-backyard-blitz');
    await page.keyboard.press('Space');
    expect((await director(page)).active).toBe(false);
    expect(await introsInSave(page)).toContain('backyard-blitz');

    // Revisit (reload, retry): no unasked replay.
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!(window as any).__foldtality_game)).toBe(true);
    await page.locator('#intro-start-btn').click();
    expect((await director(page)).active).toBe(false);
    await page.evaluate(() => (window as any).__foldtality_game.retryCurrentLevel());
    expect((await director(page)).active).toBe(false);

    // ...but it can be replayed on request from the menu.
    await page.keyboard.press('KeyM');
    await page.locator('#menu-replay-flyover-btn').click();
    expect((await director(page)).shot).toBe('intro-backyard-blitz');
    await page.keyboard.press('Escape');
    expect((await director(page)).active).toBe(false);
    expect(errors).toEqual([]);
  });

  test('3 Perfect releases in a row ignite the Paper Rocket: straight, piercing, once per sheet', async ({ page }) => {
    test.setTimeout(240_000);
    await boot(page, true);
    expect((await director(page)).active).toBe(false);

    // A non-perfect release breaks the streak (CreaseChain rules).
    const streak = await page.evaluate(() => {
      const c = (window as any).__foldtality_game.crease;
      const out = [c.registerRelease('perfect'), c.registerRelease('good'), c.perfectReleases];
      c.resetSheet();
      return out;
    });
    expect(streak).toEqual([false, false, 0]);

    await armRocket(page);
    const armed = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      return {
        archetype: g.paper.getStats().archetype,
        folds: g.paper.folds,
        dmgRocket: g.shotDamage(),
        dmgPaper: (() => { g.paper.rocketArmed = false; const d = g.shotDamage(); g.paper.rocketArmed = true; return d; })(),
        foldArchetype: g.paper.foldArchetype(),
        // Max once per sheet: more Perfect releases do not ignite again.
        again: [g.crease.registerRelease('perfect'), g.crease.registerRelease('perfect'), g.crease.registerRelease('perfect')].some(Boolean)
      };
    });
    expect(armed.archetype).toBe('rocket');
    expect(armed.folds).toBe(3);
    expect(armed.foldArchetype).toBe('glider');
    expect(armed.again).toBe(false);
    // Balance: the folds still set the damage, the rocket adds exactly +1.
    expect(armed.dmgRocket - armed.dmgPaper).toBe(1);
    await expect(page.locator('#archetype-title')).toHaveText('Paper Rocket');

    // Throw: dead-straight flight (no gravity, no wind), pierces the swarm.
    await page.evaluate(() => {
      const w = window as any;
      const g = w.__foldtality_game;
      g.enterAimingMode();
      g.setAim(55, 70); // up and left, clear of the objective birds
      g.launchPaper(true);
      w.__v0 = g.paper.velocity.clone();
    });
    await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.flightDuration), { timeout: 60_000 }).toBeGreaterThan(0.15);
    const flight = await page.evaluate(() => {
      const w = window as any;
      const g = w.__foldtality_game;
      const v1 = g.paper.velocity;
      return { rocket: g.rocketFlight, pierce: g.pierceLeft, angle: w.__v0.angleTo(v1), speedRatio: v1.length() / w.__v0.length() };
    });
    expect(flight.rocket).toBe(true);
    expect(flight.pierce).toBeGreaterThan(10);
    expect(flight.angle).toBeLessThan(0.01);
    expect(flight.speedRatio).toBeCloseTo(1, 3);

    // Next sheet: back to a normal paper sheet.
    await page.evaluate(() => (window as any).__foldtality_game.fastResetFlight());
    await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.paper.rocketArmed)).toBe(false);
    expect(await page.evaluate(() => (window as any).__foldtality_game.crease.perfectReleases)).toBe(0);
  });

  test('FOLDTALITY READY at 1-2 boss HP; the rocket triggers the slow-mo takedown into the hinge and the iPhone Duo folds shut', async ({ page }, info) => {
    test.setTimeout(300_000);
    await boot(page, true);
    await page.evaluate(() => {
      const w = window as any;
      w.__events = [];
      w.__shots = [];
      const g = w.__foldtality_game;
      const prevChange = g.director.onChange;
      g.director.onChange = (active: boolean, s: any) => { if (active) w.__shots.push(s.id); prevChange?.(active, s); };
      const prev = g.onEvent;
      g.onEvent = (e: any) => { w.__events.push(e.type === 'foldtality' || e.type === 'rocket' ? `${e.type}:${e.state}` : e.type); prev?.(e); };
      w.__foldtality_progress.unlockAll();
      g.startCampaignLevel('one-more-thing');
    });
    expect((await director(page)).active).toBe(false);

    // Not ready at full HP or at 3 HP.
    await page.evaluate(() => {
      const b = (window as any).__foldtality_game.boss;
      b.boss.health = 3;
      b.syncPhase();
    });
    await page.waitForTimeout(400);
    await expect(page.locator('#foldtality-ready')).toHaveClass(/hidden/);

    // 2 HP in phase 3 ("Overclocked"): the prompt shows.
    await page.evaluate(() => {
      const b = (window as any).__foldtality_game.boss;
      b.boss.health = 2;
      b.syncPhase();
      // Keep the Unfold Ray quiet so it cannot flatten the sheet while we fold.
      (window as any).__rayHold = setInterval(() => { b.rayCooldown = 99; }, 50);
    });
    await expect(page.locator('#foldtality-ready')).not.toHaveClass(/hidden/, { timeout: 30_000 });
    await expect(page.locator('#foldtality-ready')).toContainText('FOLDTALITY READY');
    expect(await page.evaluate(() => (window as any).__foldtality_game.boss.phase)).toBe(3);
    expect(await page.evaluate(() => (window as any).__events)).toContain('foldtality:ready');

    await armRocket(page);
    await expect(page.locator('#foldtality-ready-sub')).toContainText('Rocket armed');
    await shot(page, info, 'foldtality-ready');

    // Throw the rocket anywhere: the director takes over and flies it into the hinge.
    await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      g.enterAimingMode();
      g.setAim(35, 20);
      g.launchPaper(true);
    });
    const chase = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      return { shot: g.director.currentShotId, state: g.takedown.state, timeScale: g.clock.timeScale, skippable: g.director.skip() };
    });
    expect(chase.shot).toBe('foldtality-chase');
    expect(chase.state).toBe('chase');
    expect(chase.timeScale).toBeLessThan(0.5); // slow-mo
    expect(chase.skippable).toBe(false);
    await shot(page, info, 'foldtality-chase');

    // Impact in the hinge: boss down, collapse shot, the phone slams shut.
    await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.boss.alive), { timeout: 120_000 }).toBe(false);
    expect(await page.evaluate(() => (window as any).__shots)).toEqual(['foldtality-chase', 'foldtality-collapse']);
    await expect.poll(() => page.evaluate(() => (window as any).__events), { timeout: 60_000, intervals: [50] }).toContain('foldtality:impact');
    await shot(page, info, 'foldtality-collapse');
    await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.boss.boss.iphoneDuoModel.currentFoldAngle), { timeout: 60_000 }).toBeGreaterThan(1.3);
    await expect(page.locator('#faltality-title')).toHaveText('F O L D T A L I T Y');
    await expect(page.locator('#faltality-points')).toContainText('FOLDTALITY');

    // ...and the level completes as usual.
    await expect.poll(() => page.evaluate(() => (window as any).__events), { timeout: 90_000 }).toContain('level-complete');
    await page.evaluate(() => clearInterval((window as any).__rayHold));
  });
});
