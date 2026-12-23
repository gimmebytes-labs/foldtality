import { test, expect, type Page } from '@playwright/test';
import { APP_URL } from './appUrl';

async function start(page: Page) {
  // Level intro flyovers (GIMME-95) are covered in cinematic.spec.ts; mark them seen here.
  await page.addInitScript(() => {
    try { localStorage.setItem('foldtality_intro_seen_v1', JSON.stringify(['backyard-blitz', 'terminal-one', 'skyline-express', 'one-more-thing'])); } catch { /* storage blocked */ }
  });
  await page.goto(APP_URL);
  await page.locator('#intro-start-btn').click();
  await expect.poll(() => page.evaluate(() => !!(window as any).__foldtality_game)).toBe(true);
}

/** Give the player points through the real scoring path (hit chain, foil unlock check). */
const score = (page: Page, base: number) => page.evaluate((b) => {
  const g = (window as any).__foldtality_game;
  g.scoreHit(g.paper.mesh.position.clone(), b, 'target');
  g.stats(); // the hit handlers refresh the HUD after scoring
}, base);

const foilBoxVisible = (page: Page) => page.evaluate(() => {
  const env = (window as any).__foldtality_game.environment;
  return Boolean(env.foilBox?.visible && env.foilLip?.visible);
});

test.describe('Foldtality - campaign registry, save v3 & aluminium foil', () => {
  // Reloads and biome builds run on software WebGL in CI: give them room.
  test.describe.configure({ timeout: 120_000 });

  test('level registry: stable string ids, 5 main worlds, finale last, rooftop as bonus', async ({ page }) => {
    await start(page);
    const r = await page.evaluate(() => {
      const levels = (window as any).__foldtality_levels as any[];
      const reg = (window as any).__foldtality_registry;
      return {
        ids: levels.map((l) => l.id),
        biomes: levels.map((l) => l.biome),
        finales: levels.filter((l) => l.isFinale).map((l) => l.id),
        bonus: levels.filter((l) => l.isBonus).length,
        numbers: levels.map((l) => reg.levelNumber(l)),
        subtitles: levels.map((l) => reg.levelSubtitle(l)),
        next: levels.map((l) => reg.nextMainLevel(l)?.id ?? null)
      };
    });
    expect(r.ids).toEqual(['backyard-blitz', 'terminal-one', 'hype-lab', 'the-cloud', 'one-more-thing', 'skyline-express']);
    expect(new Set(r.ids).size).toBe(r.ids.length);
    expect(r.biomes).toEqual(['garden', 'terminal1', 'hypeLab', 'theCloud', 'applePark', 'skyline']);
    expect(r.finales).toEqual(['one-more-thing']);
    expect(r.bonus).toBe(1);
    expect(r.numbers).toEqual([1, 2, 3, 4, 5, null]);
    expect(r.subtitles).toEqual(['Level 1 · Suburban Garden', 'Level 2 · Terminal 1 Observation Deck', 'Level 3 · AI Start-up Office', 'Level 4 · The Cloud Data Centre', 'Level 5 · Apple Park HQ', 'Bonus · Downtown Rooftop']);
    expect(r.next).toEqual(['terminal-one', 'hype-lab', 'the-cloud', 'one-more-thing', null, null]);
  });

  test('bonus levels: no number, skipped by Next level, unlocked together with the next main level', async ({ page }) => {
    await start(page);
    const r = await page.evaluate(() => {
      const w = window as any;
      const levels = w.__foldtality_levels as any[];
      const reg = w.__foldtality_registry;
      // Simulate the planned layout: the rooftop as a bonus level between garden and a new main level.
      const bonus = { ...levels.find((l) => l.id === 'skyline-express'), id: 'test-bonus', isBonus: true };
      levels.splice(1, 0, bonus);
      w.__foldtality_progress.resetProgress();
      const res = w.__foldtality_progress.saveLevelCompletion('backyard-blitz', 1, 100);
      const p = w.__foldtality_progress.loadProgress();
      const out = {
        numbers: levels.map((l) => reg.levelNumber(l)),
        label: reg.levelSubtitle(bonus),
        nextOfGarden: reg.nextMainLevel(levels[0]).id,
        nextOfBonus: reg.nextMainLevel(bonus) ?? null,
        unlockedBy: reg.levelsUnlockedBy(levels[0]).map((l: any) => l.id),
        newlyUnlocked: res.newlyUnlockedLevel,
        bonusUnlocked: p['test-bonus'].unlocked,
        mainUnlocked: p['terminal-one'].unlocked,
        finaleUnlocked: p['one-more-thing'].unlocked
      };
      levels.splice(1, 1);
      w.__foldtality_progress.resetProgress();
      return out;
    });
    expect(r.numbers).toEqual([1, null, 2, 3, 4, 5, null]);
    expect(r.label).toBe('Bonus · Downtown Rooftop');
    expect(r.nextOfGarden).toBe('terminal-one');
    expect(r.nextOfBonus).toBeNull();
    expect(r.unlockedBy).toEqual(['test-bonus', 'terminal-one']);
    expect(r.newlyUnlocked).toBe('terminal-one');
    expect(r.bonusUnlocked).toBe(true);
    expect(r.mainUnlocked).toBe(true);
    expect(r.finaleUnlocked).toBe(false);
  });

  test('v2 saves migrate to v3 without data loss (v2 stays as backup, foil inferred from highscore)', async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.removeItem('foldtality_campaign_v3');
      localStorage.setItem('foldtality_campaign_v2', JSON.stringify({
        1: { stars: 3, highscore: 2400, unlocked: true },
        2: { stars: 1, highscore: 900, unlocked: true },
        3: { stars: 0, highscore: 0, unlocked: true }
      }));
    });
    await start(page);
    const r = await page.evaluate(() => ({
      progress: (window as any).__foldtality_progress.loadProgress(),
      foil: (window as any).__foldtality_progress.isFoilUnlocked(),
      v3: JSON.parse(localStorage.getItem('foldtality_campaign_v3') || 'null'),
      v2: localStorage.getItem('foldtality_campaign_v2')
    }));
    expect(r.progress['backyard-blitz']).toEqual({ stars: 3, highscore: 2400, unlocked: true });
    expect(r.progress['skyline-express']).toEqual({ stars: 1, highscore: 900, unlocked: true });
    expect(r.progress['one-more-thing']).toEqual({ stars: 0, highscore: 0, unlocked: true });
    // Terminal 1 did not exist in v2: it opens because a later main level is already unlocked.
    expect(r.progress['terminal-one']).toEqual({ stars: 0, highscore: 0, unlocked: true });
    expect(r.foil).toBe(true);
    expect(r.v3.version).toBe(3);
    expect(r.v3.foilUnlocked).toBe(true);
    // Levels added after v2 (Terminal 1, Hype Lab, The Cloud) get a fresh entry, unlocked because a later main level (the finale) already is.
    expect(Object.keys(r.v3.levels)).toEqual(['backyard-blitz', 'skyline-express', 'one-more-thing', 'terminal-one', 'hype-lab', 'the-cloud']);
    expect(r.progress['hype-lab']).toEqual({ stars: 0, highscore: 0, unlocked: true });
    expect(r.progress['the-cloud']).toEqual({ stars: 0, highscore: 0, unlocked: true });
    expect(r.v2).not.toBeNull();
    // Foil from the migrated save is live right away: pill open, box on the table.
    await expect(page.locator('#material-pill')).toHaveAttribute('data-state', 'paper');
    expect(await foilBoxVisible(page)).toBe(true);

    // A later v2 write (old tab) must not override v3 on the next load.
    await page.evaluate(() => localStorage.setItem('foldtality_campaign_v2', JSON.stringify({ 1: { stars: 0, highscore: 0, unlocked: true } })));
    await start(page); // navigates again = page reload
    const stars = await page.evaluate(() => (window as any).__foldtality_progress.loadProgress()['backyard-blitz'].stars);
    expect(stars).toBe(3);
  });

  test('v2 save below 1,500 pts migrates with foil still locked; corrupt saves start fresh', async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('foldtality_campaign_v2', JSON.stringify({ 1: { stars: 2, highscore: 800, unlocked: true }, 2: { unlocked: true } }));
    });
    await start(page);
    const r = await page.evaluate(() => ({
      p: (window as any).__foldtality_progress.loadProgress(),
      foil: (window as any).__foldtality_progress.isFoilUnlocked()
    }));
    expect(r.p['backyard-blitz']).toEqual({ stars: 2, highscore: 800, unlocked: true });
    expect(r.p['skyline-express']).toEqual({ stars: 0, highscore: 0, unlocked: true });
    expect(r.p['one-more-thing'].unlocked).toBe(false);
    expect(r.foil).toBe(false);
    await expect(page.locator('#material-pill')).toHaveAttribute('data-state', 'locked');

    const fresh = await page.evaluate(() => {
      const pm = (window as any).__foldtality_progress;
      localStorage.setItem('foldtality_campaign_v3', '{not json');
      localStorage.removeItem('foldtality_campaign_v2');
      pm.reloadFromStorage();
      return pm.loadProgress();
    });
    expect(fresh['backyard-blitz']).toEqual({ stars: 0, highscore: 0, unlocked: true });
    expect(fresh['skyline-express'].unlocked).toBe(false);
  });

  test('foil unlocks at 1,500 pts with banner, HUD pill and table box, swaps via U and click, survives reload', async ({ page }) => {
    await start(page);
    const pill = page.locator('#material-pill');
    await expect(pill).toHaveAttribute('data-state', 'locked');
    await expect(pill).toContainText('Foil locked');
    await expect(pill).toContainText('1,500 pts to go');
    expect(await foilBoxVisible(page)).toBe(false);

    // Locked: U is a no-op on the sheet.
    await page.keyboard.press('KeyU');
    expect(await page.evaluate(() => (window as any).__foldtality_game.paper.materialType)).toBe('paper');

    await score(page, 600);
    await expect(pill).toHaveAttribute('data-state', 'locked');
    await expect(pill).toContainText('900 pts to go');

    await page.evaluate(() => {
      const w = window as any;
      w.__ev = [];
      const prev = w.__foldtality_game.onEvent;
      w.__foldtality_game.onEvent = (e: any) => { w.__ev.push(e.type); prev?.(e); };
    });
    await score(page, 1000);
    expect(await page.evaluate(() => (window as any).__ev)).toContain('foil-unlocked');
    await expect(page.locator('#faltality-title')).toHaveText('🌯 FOIL UNLOCKED!');
    await expect(page.locator('#faltality-banner')).toHaveClass(/tone-gold show/);
    await expect(pill).toHaveAttribute('data-state', 'paper');
    expect(await foilBoxVisible(page)).toBe(true);
    expect(await page.evaluate(() => (window as any).__foldtality_progress.isFoilUnlocked())).toBe(true);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('foldtality_campaign_v3')!).foilUnlocked)).toBe(true);

    // More points: the unlock fires once.
    await score(page, 500);
    expect((await page.evaluate(() => (window as any).__ev)).filter((t: string) => t === 'foil-unlocked')).toHaveLength(1);

    await page.keyboard.press('KeyU');
    expect(await page.evaluate(() => (window as any).__foldtality_game.paper.materialType)).toBe('foil');
    await expect(pill).toHaveAttribute('data-state', 'foil');
    await expect(pill).toContainText('Foil ×2');

    await pill.click();
    expect(await page.evaluate(() => (window as any).__foldtality_game.paper.materialType)).toBe('paper');
    await expect(pill).toHaveAttribute('data-state', 'paper');
    await pill.click();
    expect(await page.evaluate(() => (window as any).__foldtality_game.paper.materialType)).toBe('foil');

    // Foil doubles the points of a hit.
    const doubled = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      g.hitChain.reset();
      const a = g.scoreHit(g.paper.mesh.position.clone(), 100, 'target');
      return a;
    });
    expect(doubled).toBe(200);

    // Reload: score is back to 0, foil stays unlocked.
    await start(page); // navigates again = page reload
    expect(await page.evaluate(() => (window as any).__foldtality_game.state.score)).toBe(0);
    await expect(pill).toHaveAttribute('data-state', 'paper');
    expect(await foilBoxVisible(page)).toBe(true);
    await page.keyboard.press('KeyU');
    expect(await page.evaluate(() => (window as any).__foldtality_game.paper.materialType)).toBe('foil');

    // Reset progress locks it again (score is below the threshold) and drops back to paper.
    await page.evaluate(() => {
      (window as any).__foldtality_progress.resetProgress();
      (window as any).__foldtality_game.syncFoilUnlock();
    });
    await expect(pill).toHaveAttribute('data-state', 'locked');
    expect(await page.evaluate(() => (window as any).__foldtality_game.paper.materialType)).toBe('paper');
    expect(await foilBoxVisible(page)).toBe(false);
  });

  test('biomes are built lazily on first entry', async ({ page }) => {
    await start(page);
    const built = () => page.evaluate(() => [...(window as any).__foldtality_game.environment.builtBiomes].sort());
    expect(await built()).toEqual(['garden']);
    await page.evaluate(() => {
      (window as any).__foldtality_progress.unlockAll();
      (window as any).__foldtality_game.startCampaignLevel('skyline-express');
    });
    expect(await built()).toEqual(['garden', 'skyline']);
    const vis = await page.evaluate(() => {
      const env = (window as any).__foldtality_game.environment;
      return { garden: env.peekBiome('garden').group.visible, skyline: env.peekBiome('skyline').group.visible, current: env.currentBiome };
    });
    expect(vis).toEqual({ garden: false, skyline: true, current: 'skyline' });
    // Back to a built biome: nothing new gets built.
    await page.evaluate(() => (window as any).__foldtality_game.startCampaignLevel('backyard-blitz'));
    expect(await built()).toEqual(['garden', 'skyline']);
    await page.evaluate(() => (window as any).__foldtality_game.startCampaignLevel('one-more-thing'));
    expect(await built()).toEqual(['applePark', 'garden', 'skyline']);
    await expect(page.locator('#boss-hud')).not.toHaveClass(/hidden/);
    await expect(page.locator('#campaign-mission-name')).toHaveText('Level 5: One More Thing');
  });

  test('introSeen lives in save v3: GIMME-95 helper key is merged once and removed', async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded-intro')) return;
      sessionStorage.setItem('seeded-intro', '1');
      localStorage.setItem('foldtality_campaign_v3', JSON.stringify({
        version: 3,
        levels: { 'backyard-blitz': { stars: 2, highscore: 700, unlocked: true } },
        foilUnlocked: false,
        introSeen: ['skyline-express']
      }));
      localStorage.setItem('foldtality_intro_seen_v1', JSON.stringify(['backyard-blitz', 'skyline-express', 7, { bad: true }]));
    });
    // Own boot instead of start(): start() would overwrite the helper key with all three levels.
    await page.goto(APP_URL);
    await expect.poll(() => page.evaluate(() => !!(window as any).__foldtality_game)).toBe(true);
    const read = () => page.evaluate(() => {
      const pm = (window as any).__foldtality_progress;
      return {
        v3: JSON.parse(localStorage.getItem('foldtality_campaign_v3') || 'null'),
        legacy: localStorage.getItem('foldtality_intro_seen_v1'),
        garden: pm.hasSeenIntro('backyard-blitz'),
        finale: pm.hasSeenIntro('one-more-thing')
      };
    });
    let r = await read();
    // Union of both, no duplicates; junk entries that are not ids are dropped.
    expect(r.v3.introSeen).toEqual(['skyline-express', 'backyard-blitz', '7']);
    expect(r.v3.levels['backyard-blitz']).toEqual({ stars: 2, highscore: 700, unlocked: true });
    expect(r.legacy).toBeNull();
    expect(r.garden).toBe(true);

    // Marking writes into v3 only; a reload reads it back without the helper key.
    await page.evaluate(() => (window as any).__foldtality_progress.markIntroSeen('one-more-thing'));
    await page.evaluate(() => (window as any).__foldtality_progress.reloadFromStorage());
    r = await read();
    expect(r.finale).toBe(true);
    expect(r.legacy).toBeNull();

    // Reset progress keeps the seen intros (no surprise flyovers), the levels are wiped.
    const after = await page.evaluate(() => {
      const pm = (window as any).__foldtality_progress;
      pm.resetProgress();
      pm.reloadFromStorage();
      return { garden: pm.hasSeenIntro('backyard-blitz'), stars: pm.loadProgress()['backyard-blitz'].stars };
    });
    expect(after).toEqual({ garden: true, stars: 0 });

    // A corrupt helper key is ignored and cleaned up.
    const corrupt = await page.evaluate(() => {
      const pm = (window as any).__foldtality_progress;
      localStorage.setItem('foldtality_intro_seen_v1', '{oops');
      pm.reloadFromStorage();
      return { seen: pm.hasSeenIntro('backyard-blitz'), legacy: localStorage.getItem('foldtality_intro_seen_v1') };
    });
    expect(corrupt).toEqual({ seen: true, legacy: null });
  });

  test('level select: 5 main worlds, rooftop on the bonus shelf, locked until the finale is cleared', async ({ page }, info) => {
    await start(page);
    const modal = page.locator('#level-select-modal');
    const main = page.locator('#level-cards-grid .level-card');
    const bonusSection = page.locator('#bonus-level-section');
    const bonus = page.locator('#bonus-cards-grid .level-card');

    // Fresh campaign: the rooftop (GIMME-109 bonus level) sits locked on the bonus shelf.
    await page.evaluate(() => (window as any).__foldtality_progress.resetProgress());
    await page.locator('#mode-indicator-btn').click();
    await expect(modal).not.toHaveClass(/hidden/);
    await expect(main).toHaveCount(5);
    const titles = ['Backyard Blitz', 'Final Boarding Call', 'Hype Lab', 'Cloud Nine', 'One More Thing'];
    for (let i = 0; i < titles.length; i++) await expect(main.nth(i)).toContainText(titles[i]);
    await expect(main.nth(4)).toContainText('Level 5 · Apple Park HQ');
    await expect(bonusSection).not.toHaveClass(/hidden/);
    await expect(bonusSection).toContainText('Bonus Levels');
    await expect(bonus).toHaveCount(1);
    await expect(bonus.first()).toHaveClass(/bonus/);
    await expect(bonus.first()).toHaveClass(/locked/);
    await expect(bonus.first().locator('.bonus-badge')).toHaveText('★ Bonus');
    await expect(bonus.first().locator('.level-card-sub')).toHaveText('Bonus · Downtown Rooftop');
    await expect(bonus.first()).toContainText('Clear One More Thing to unlock this bonus.');
    await expect(bonus.first().locator('.level-play-btn')).toBeDisabled();
    await expect(main.locator('.bonus-badge')).toHaveCount(0);

    // Clearing the finale unlocks the rooftop; it stays out of "Next level".
    const res = await page.evaluate(() => {
      const w = window as any;
      w.__foldtality_progress.unlockAll();
      const p = w.__foldtality_progress.loadProgress();
      p['skyline-express'].unlocked = false;
      const out = w.__foldtality_progress.saveLevelCompletion('one-more-thing', 2, 4200);
      return { ...out, next: w.__foldtality_registry.nextMainLevel(w.__foldtality_registry.finaleLevel()) ?? null };
    });
    expect(res.newlyUnlockedLevel).toBe('skyline-express');
    expect(res.next).toBeNull();
    await page.locator('#level-select-close-btn').click();
    await page.locator('#mode-indicator-btn').click();
    await expect(bonus.first()).not.toHaveClass(/locked/);
    await expect(bonus.first().locator('.level-play-btn')).toBeEnabled();
    await expect(bonus.first()).toContainText('Golden hour');
    await expect(page.locator('#level-select-modal .modal-sub')).toHaveText('Five worlds. One very foldable phone.');
    for (const [name, el] of [['level-select-5-worlds', main.first()], ['level-select-bonus-rooftop', bonusSection]] as const) {
      await el.scrollIntoViewIfNeeded();
      const path = info.outputPath(`${name}.png`);
      await page.screenshot({ path });
      await info.attach(name, { path, contentType: 'image/png' });
    }

    // Playing it starts the rooftop with the "Bonus" label in the HUD and its own biome.
    await bonus.first().click();
    await expect(modal).toHaveClass(/hidden/);
    await expect(page.locator('#campaign-mission-name')).toHaveText('Bonus: Skyline Express');
    const r = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      return { id: g.currentLevel.id, biome: g.environment.currentBiome, phase: g.phase };
    });
    expect(r).toMatchObject({ id: 'skyline-express', biome: 'skyline' });
  });
});
