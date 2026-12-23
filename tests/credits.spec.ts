import { test, expect, type Page, type TestInfo } from '@playwright/test';

// GIMME-111: Mario-style in-game credits. Trigger after the FOLDTALITY takedown, replay button,
// the parade through all five dioramas, gag overlay, CreditsMusic and a clean skip.

const FINALE = 'one-more-thing';

async function boot(page: Page) {
  await page.addInitScript(() => {
    try { localStorage.setItem('foldtality_intro_seen_v1', JSON.stringify(['backyard-blitz', 'terminal-one', 'hype-lab', 'the-cloud', 'skyline-express', 'one-more-thing'])); } catch { /* storage blocked */ }
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => !!(window as any).__foldtality_game), { timeout: 60_000 }).toBe(true);
  await page.locator('#intro-start-btn').click();
  await expect(page.locator('#intro-screen')).toHaveClass(/hidden/);
}

async function shot(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await info.attach(name, { path, contentType: 'image/png' });
}

const credits = (page: Page) => page.evaluate(() => {
  const g = (window as any).__foldtality_game;
  return {
    active: g.credits.isActive as boolean,
    trigger: g.credits.trigger as string | null,
    section: g.credits.section as string | null,
    shot: g.director.currentShotId as string | null,
    director: g.director.isActive as boolean,
    music: g.credits.musicState as string,
    bodyClass: document.body.classList.contains('credits-active')
  };
});

/** No softlock: the table takes input again (fold hold starts and releases). */
async function expectPlayable(page: Page) {
  await expect.poll(() => page.evaluate(() => {
    const g = (window as any).__foldtality_game;
    return !g.director.isActive && !g.levelEnded && g.phase === 'folding';
  }), { timeout: 20_000 }).toBe(true);
  const folded = await page.evaluate(() => {
    const g = (window as any).__foldtality_game;
    const ok = g.beginFoldHold(performance.now());
    g.releaseFoldHold(performance.now() + g.burst.beatMs * 0.95);
    return ok;
  });
  expect(folded).toBe(true);
}

test.describe('Foldtality - in-game credits parade (GIMME-111)', () => {
  test('rolls right after the FOLDTALITY takedown; Esc skips cleanly to the crown screen', async ({ page }, info) => {
    test.setTimeout(180_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await boot(page);
    await page.evaluate((id) => {
      const w = window as any;
      w.__shots = [];
      w.__cine = [];
      const g = w.__foldtality_game;
      const prevChange = g.director.onChange;
      g.director.onChange = (active: boolean, s: any) => { if (active) w.__shots.push(s.id); prevChange?.(active, s); };
      const prev = g.onEvent;
      g.onEvent = (e: any) => { if (e.type === 'cinematic') w.__cine.push(`${e.state}:${e.shotId}`); prev?.(e); };
      w.__foldtality_progress.resetProgress();
      w.__foldtality_progress.unlockAll();
      g.startCampaignLevel(id);
    }, FINALE);

    // The rocket reaches the hinge (same call the takedown makes on impact).
    await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      const b = g.boss;
      b.boss.health = 1;
      b.syncPhase();
      g.finishBoss(b.weakSpotPosition() ?? b.boss.mesh.position.clone(), b.boss.mesh.position.clone().multiplyScalar(0));
      // ...and the rocket's flight ends there, as after a real takedown.
      g.handleFlightFinished();
    });
    await expect.poll(async () => (await credits(page)).active, { timeout: 60_000 }).toBe(true);
    let c = await credits(page);
    expect(c.trigger).toBe('finale');
    expect(c.shot).toBe('credits-garden');
    expect(c.bodyClass).toBe(true);
    // The crown screen waits for the credits.
    await expect(page.locator('#level-result-modal')).toHaveClass(/hidden/);
    await expect(page.locator('#credits-act')).toContainText('Suburban Garden');
    await page.waitForTimeout(1500);
    await shot(page, info, 'credits-after-takedown');

    await page.keyboard.press('Escape');
    c = await credits(page);
    expect(c.active).toBe(false);
    expect(c.director).toBe(false);
    expect(c.bodyClass).toBe(false);
    await expect(page.locator('#level-result-modal')).not.toHaveClass(/hidden/);
    await expect(page.locator('#result-title')).toHaveText('FOLDTALITY!');
    await expect(page.locator('#result-credits-btn')).toBeVisible();
    await expect(page.locator('#credits-overlay')).toBeHidden();
    // Music fades out (or never started without a gesture).
    await expect.poll(async () => (await credits(page)).music, { timeout: 5000 }).not.toBe('playing');
    // The world is back on the beaten finale, not stuck in a parade diorama.
    expect(await page.evaluate(() => (window as any).__foldtality_game.environment.currentBiome)).toBe('applePark');
    const cine = await page.evaluate(() => (window as any).__cine as string[]);
    expect(cine.at(-1)).toBe('end:credits-garden');

    // Retry: the finale starts again and plays normally.
    await page.locator('#result-retry-btn').click();
    await expectPlayable(page);
    expect(errors).toEqual([]);
  });

  test('"Watch the credits" in the level select replays them with music; Space skips back', async ({ page }, info) => {
    test.setTimeout(120_000);
    await boot(page);
    // Before the finale is cleared: no button.
    await page.evaluate(() => (window as any).__foldtality_progress.resetProgress());
    await page.locator('#mode-indicator-btn').click();
    await expect(page.locator('#level-credits-btn')).toBeHidden();
    await page.locator('#level-select-close-btn').click();

    await page.evaluate((id) => (window as any).__foldtality_progress.saveLevelCompletion(id, 1, 1000), FINALE);
    await page.locator('#mode-indicator-btn').click();
    await expect(page.locator('#level-credits-btn')).toBeVisible();
    const levelBefore = await page.evaluate(() => (window as any).__foldtality_game.currentLevel.id);
    await page.locator('#level-credits-btn').click();

    await expect.poll(async () => (await credits(page)).active).toBe(true);
    expect((await credits(page)).trigger).toBe('replay');
    await expect(page.locator('#level-select-modal')).toHaveClass(/hidden/);
    // CreditsMusic: playing after the click gesture, or blocked with the click-to-play hint.
    await expect.poll(async () => (await credits(page)).music, { timeout: 15_000 }).toMatch(/playing|blocked/);
    const music = await page.evaluate(() => (window as any).__foldtality_game.credits.musicState);
    if (music === 'blocked') await expect(page.locator('#credits-music-hint')).toBeVisible();
    else await expect(page.locator('#credits-music-hint')).toBeHidden();
    // Music and parade run on one clock.
    await page.waitForTimeout(2500);
    const sync = await page.evaluate(async () => {
      const { creditsMusic } = await import('/src/audio/creditsMusic.ts');
      const g = (window as any).__foldtality_game;
      return { music: creditsMusic.currentTime, parade: g.credits.paradeTime, state: creditsMusic.state };
    });
    if (sync.state === 'playing') expect(Math.abs(sync.music - sync.parade)).toBeLessThan(0.35);
    await shot(page, info, 'credits-replay');

    await page.keyboard.press('Space');
    expect((await credits(page)).active).toBe(false);
    await expect(page.locator('#level-select-modal')).not.toHaveClass(/hidden/);
    await expect.poll(async () => (await credits(page)).music, { timeout: 5000 }).not.toBe('playing');
    await page.locator('#level-select-close-btn').click();
    expect(await page.evaluate(() => (window as any).__foldtality_game.currentLevel.id)).toBe(levelBefore);
    await expectPlayable(page);
  });

  test('the parade runs through all five dioramas in order, with gags and the outro card', async ({ page }, info) => {
    test.setTimeout(180_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await boot(page);
    await page.evaluate(() => {
      const w = window as any;
      const g = w.__foldtality_game;
      w.__log = [];
      w.__phoneSeen = false;
      w.__hudHidden = true;
      w.__cardInside = true;
      w.__timer = setInterval(() => {
        const c = g.credits;
        if (!c.isActive) return;
        const last = w.__log.at(-1);
        const entry = `${c.section}@${g.environment.currentBiome}`;
        if (last !== entry) w.__log.push(entry);
        const phone = g.environment.applePark.group.getObjectByName('credits_stage_phone');
        if (c.section === 'applePark' && phone?.visible && g.environment.applePark.group.visible) w.__phoneSeen = true;
        // Gameplay HUD stays out of the way of the credit cards.
        for (const id of ['prompt-bar', 'campaign-hud', 'faltality-banner']) {
          const el = document.getElementById(id);
          if (el && getComputedStyle(el).opacity !== '0') w.__hudHidden = false;
        }
        const card = document.getElementById('credits-card')!;
        if (card.classList.contains('show')) {
          const r = card.getBoundingClientRect();
          const bar = innerHeight * 0.11;
          if (r.bottom > innerHeight - bar + 1 || r.top < bar) w.__cardInside = false;
        }
      }, 40);
      g.playCredits({ trigger: 'replay', rate: 4 });
    });

    const sections = ['garden', 'terminal1', 'hypeLab', 'theCloud', 'applePark', 'outro'];
    for (const s of sections) {
      await expect.poll(async () => (await credits(page)).section, { timeout: 30_000, intervals: [50] }).toBe(s);
      await page.waitForTimeout(s === 'outro' ? 900 : 1300);
      await shot(page, info, `parade-${s}`);
    }
    await expect.poll(async () => (await credits(page)).active, { timeout: 30_000 }).toBe(false);

    const r = await page.evaluate(() => {
      const w = window as any;
      clearInterval(w.__timer);
      return { log: w.__log, visited: w.__foldtality_game.credits.visited, cards: w.__foldtality_game.credits.shownCards,
        phone: w.__phoneSeen, hud: w.__hudHidden, cardInside: w.__cardInside };
    });
    expect(r.log).toEqual([
      'garden@garden', 'terminal1@terminal1', 'hypeLab@hypeLab', 'theCloud@theCloud', 'applePark@applePark', 'outro@applePark'
    ]);
    expect(r.visited).toEqual(['garden', 'terminal1', 'hypeLab', 'theCloud', 'applePark']);
    for (const gag of [
      'No sheep were harmed. Several fainted dramatically.',
      'Have you tried folding it off and on again?',
      'We disrupted paper with AI. Valuation: $4.2B (pre-crease).',
      'iAim™ cannot be disabled. This is courage.',
      'Powered by 0 GPUs, 1 Sheet of A4 & Espresso.',
      'IPX8 Water Resistant. IP00 Sandblaster Resistant. Warranty Void.',
      'THANK YOU FOR FOLDING!'
    ]) expect(r.cards).toContain(gag);
    expect(r.cards.some((c: string) => c.startsWith('One more thing…'))).toBe(true);
    expect(r.phone).toBe(true);
    expect(r.hud).toBe(true);
    expect(r.cardInside).toBe(true);

    // Watched to the end: the level is back, the stage phone is gone, input works.
    expect(await page.evaluate(() => !!(window as any).__foldtality_game.environment.applePark.group.getObjectByName('credits_stage_phone'))).toBe(false);
    await expectPlayable(page);
    expect(errors).toEqual([]);
  });
});
