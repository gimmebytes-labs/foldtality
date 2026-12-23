import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { APP_URL } from './appUrl';

// GIMME-103: Terminal 1 (airport observation deck, blue hour) as level 2 of the campaign.

const OTHER_INTROS = ['backyard-blitz', 'skyline-express', 'one-more-thing'];
const T1_GROUND = ['🧳 Baggage Train', '🚨 Follow-Me Car', '🥐 Catering Truck', '🚜 Pushback Tug'];

async function boot(page: Page, url = APP_URL) {
  await page.addInitScript((ids) => {
    try { localStorage.setItem('foldtality_intro_seen_v1', JSON.stringify(ids)); } catch { /* storage blocked */ }
  }, OTHER_INTROS);
  await page.goto(url);
  await expect.poll(() => page.evaluate(() => !!(window as any).__foldtality_game), { timeout: 60_000 }).toBe(true);
  await page.locator('#intro-start-btn').click();
}

async function startTerminal(page: Page) {
  await page.evaluate(() => {
    (window as any).__foldtality_progress.unlockAll();
    (window as any).__foldtality_game.startCampaignLevel('terminal-one');
  });
}

async function shot(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await info.attach(name, { path, contentType: 'image/png' });
}

test.describe('Foldtality - Terminal 1 world', () => {
  test('registry: Terminal 1 is level 2 right after the garden, blue-hour sky, own biome', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(() => {
      const w = window as any;
      const levels = w.__foldtality_levels as any[];
      const t1 = levels.find((l) => l.id === 'terminal-one');
      return {
        index: levels.indexOf(t1),
        biome: t1.biome,
        sky: t1.sky,
        bonus: t1.isBonus,
        finale: t1.isFinale,
        subtitle: w.__foldtality_registry.levelSubtitle(t1),
        nextOfGarden: w.__foldtality_registry.nextMainLevel(levels[0]).id,
        next: w.__foldtality_registry.nextMainLevel(t1).id
      };
    });
    expect(r).toEqual({
      index: 1, biome: 'terminal1', sky: 'terminal1', bonus: false, finale: false,
      subtitle: 'Level 2 · Terminal 1 Observation Deck', nextOfGarden: 'terminal-one', next: 'skyline-express'
    });
  });

  test('first visit: intro flyover visits the apron bonus targets with name plates, Space skips', async ({ page }, info) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await boot(page, '/');
    await startTerminal(page);

    const d = await page.evaluate(() => {
      const dir = (window as any).__foldtality_game.director;
      return { active: dir.isActive, shot: dir.currentShotId, labels: dir.labels as string[] };
    });
    expect(d.active).toBe(true);
    expect(d.shot).toBe('intro-terminal-one');
    expect(d.labels[0]).toBe('Final Boarding Call');
    for (const name of T1_GROUND) expect(d.labels).toContain(name);

    // Reach the first bonus-target stop (title, 2 objective types, then the baggage train).
    await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.director.keyframeIndex), { timeout: 120_000 }).toBeGreaterThanOrEqual(3);
    await expect(page.locator('#cinematic-plate')).toHaveClass(/show/);
    await shot(page, info, 't1-intro-flyover');

    await page.keyboard.press('Space');
    expect(await page.evaluate(() => (window as any).__foldtality_game.director.isActive)).toBe(false);
    expect(await page.evaluate(() => (window as any).__foldtality_game.phase)).toBe('folding');
    const seen = await page.evaluate(() => JSON.parse(localStorage.getItem('foldtality_campaign_v3') || '{}').introSeen ?? []);
    expect(seen).toContain('terminal-one');
    await shot(page, info, 't1-table');
    expect(errors).toEqual([]);
  });

  test('all Terminal 1 GLBs load, tower radar spins, jet bridge swings', async ({ page }) => {
    test.setTimeout(180_000);
    await boot(page);
    await startTerminal(page);
    await page.evaluate(() => (window as any).__foldtality_game.director.stop());
    await page.evaluate(() => (window as any).__foldtality_assets.settled());
    const status = await page.evaluate(() => {
      const a = (window as any).__foldtality_assets;
      const urls = [...Object.values(a.assets.worlds.terminal1),
        a.assets.props.baggage_tug, a.assets.props.baggage_cart, a.assets.props.follow_me_car,
        a.assets.props.catering_truck, a.assets.props.blimp] as string[];
      return urls.map((u) => [u.split('/').pop(), a.status.get(u)]);
    });
    for (const [file, s] of status) expect(s, file as string).toBe('loaded');

    const sample = () => page.evaluate(() => {
      const g = (window as any).__foldtality_game.environment.peekBiome('terminal1').group;
      return {
        radar: g.getObjectByName('tower_radar')?.rotation.y ?? null,
        bridge: g.getObjectByName('jet_bridge')?.rotation.y ?? null,
        suitcases: [0, 1, 2, 3].filter((i) => !!g.getObjectByName(`suitcase_${i}`)).length,
        visible: g.visible
      };
    });
    const a = await sample();
    await page.waitForTimeout(700);
    const b = await sample();
    expect(a.visible).toBe(true);
    expect(a.suitcases).toBe(4);
    expect(a.radar).not.toBeNull();
    expect(b.radar).not.toBe(a.radar);
    expect(b.bridge).not.toBe(a.bridge);
  });

  test('bonus targets react, feed the hit chain and refund a sheet; suitcases fly off the cart', async ({ page }) => {
    test.setTimeout(120_000);
    await boot(page);
    await startTerminal(page);
    await page.evaluate(() => (window as any).__foldtality_game.director.stop());
    await page.evaluate(() => (window as any).__foldtality_assets.settled());
    const r = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      const biome = g.environment.peekBiome('terminal1');
      const suitcase = biome.group.getObjectByName('suitcase_0');
      const before = suitcase.getWorldPosition(suitcase.position.clone());
      const out: any[] = [];
      for (const st of g.environment.getSpecialTargets()) {
        g.hitChain.reset();
        const sheets = g.levelSheetsRemaining;
        const score = g.state.score;
        const pts = st.hit();
        if (pts > 0) g.onSpecialHit(st, pts);
        out.push({ name: st.name, pts, again: st.hit(), chain: g.hitChain.count, scored: g.state.score - score, sheet: g.levelSheetsRemaining - sheets });
      }
      return { out, before: before.toArray(), parent: suitcase.parent.name };
    });
    expect(r.out.length).toBe(5);
    for (const h of r.out) {
      expect(h.pts, h.name).toBeGreaterThan(0);
      expect(h.again, `${h.name} cooldown`).toBe(0);
      expect(h.chain).toBe(1);
      expect(h.scored).toBeGreaterThan(0);
      expect(h.sheet).toBe(1);
    }
    // The suitcase left its cart and is airborne in the biome.
    expect(r.parent).toBe('terminal1_biome');
    // Hit-stop and slow motion from the hits delay the first frames: poll instead of a fixed wait.
    await expect.poll(() => page.evaluate((b) => {
      const s = (window as any).__foldtality_game.environment.peekBiome('terminal1').group.getObjectByName('suitcase_0');
      return s.parent.name === 'terminal1_biome' ? s.position.distanceTo(s.position.clone().fromArray(b)) : 99;
    }, r.before), { timeout: 10_000 }).toBeGreaterThan(0.5);
    // ...and the ground crew reloads it onto the cart.
    await expect.poll(() => page.evaluate(() =>
      (window as any).__foldtality_game.environment.peekBiome('terminal1').group.getObjectByName('suitcase_0').parent.name), { timeout: 15_000 }).toBe('t1_baggage_cart_0');
  });
});
