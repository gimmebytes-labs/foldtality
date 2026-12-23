import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { APP_URL } from './appUrl';

// GIMME-109: The Cloud (data centre on floating cloud islands, neon night) as main level 4,
// plus the final 5-world campaign with the rooftop moved to the bonus shelf.

const OTHER_INTROS = ['backyard-blitz', 'terminal-one', 'hype-lab', 'skyline-express', 'one-more-thing'];
const CLOUD_GAGS = ['🔥 Server Rack', '❄️ Cooling Pod', '🤖 Maintenance Bot', '🧠 AGI Core'];

async function boot(page: Page, url = APP_URL) {
  await page.addInitScript((ids) => {
    try { localStorage.setItem('foldtality_intro_seen_v1', JSON.stringify(ids)); } catch { /* storage blocked */ }
  }, OTHER_INTROS);
  await page.goto(url);
  await expect.poll(() => page.evaluate(() => !!(window as any).__foldtality_game), { timeout: 60_000 }).toBe(true);
  await page.locator('#intro-start-btn').click();
}

async function startCloud(page: Page) {
  await page.evaluate(() => {
    (window as any).__foldtality_progress.unlockAll();
    (window as any).__foldtality_game.startCampaignLevel('the-cloud');
  });
}

async function shot(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await info.attach(name, { path, contentType: 'image/png' });
}

test.describe('Foldtality - The Cloud world & 5-world campaign', () => {
  test.describe.configure({ timeout: 180_000 });

  test('registry: The Cloud is level 4 before the finale, neon-night sky, own biome', async ({ page }) => {
    await boot(page);
    await startCloud(page);
    await page.evaluate(() => (window as any).__foldtality_game.director.stop());
    const r = await page.evaluate(() => {
      const w = window as any;
      const reg = w.__foldtality_registry;
      const lvl = reg.getLevel('the-cloud');
      const g = w.__foldtality_game;
      return {
        label: reg.levelSubtitle(lvl), next: reg.nextMainLevel(lvl)?.id,
        biome: lvl.biome, sky: lvl.sky, isFinale: lvl.isFinale, isBonus: lvl.isBonus,
        current: g.environment.currentBiome,
        visible: g.environment.peekBiome('theCloud').group.visible,
        rim: g.atmosphere.preset.rim.color
      };
    });
    expect(r).toEqual({
      label: 'Level 4 · The Cloud Data Centre', next: 'one-more-thing', biome: 'theCloud', sky: 'theCloud',
      isFinale: false, isBonus: false, current: 'theCloud', visible: true, rim: 0xa8f4ff
    });
    await expect(page.locator('#campaign-mission-name')).toHaveText('Level 4: Cloud Nine');
  });

  test('all The Cloud GLBs load, cooling fan spins, AGI core glows and islands float', async ({ page }, info) => {
    await boot(page, '/');
    await startCloud(page);
    await page.evaluate(() => (window as any).__foldtality_game.director.stop());
    await page.evaluate(() => (window as any).__foldtality_assets.settled());
    const status = await page.evaluate(() => {
      const a = (window as any).__foldtality_assets;
      const urls = [...Object.values(a.assets.worlds.cloud), a.assets.props.agi_core, a.assets.props.maintenance_bot, a.assets.birds.courierDrone] as string[];
      return urls.map((u) => [u.split('/').pop(), a.status.get(u)]);
    });
    expect(status.length).toBe(6);
    for (const [file, s] of status) expect(s, file as string).toBe('loaded');

    const sample = () => page.evaluate(() => {
      const g = (window as any).__foldtality_game.environment.peekBiome('theCloud').group;
      const core = g.getObjectByName('agi_core');
      let emissive = 0;
      core?.traverse((o: any) => { if (o.isMesh) emissive = Math.max(emissive, o.material.emissiveIntensity); });
      return {
        fan: g.getObjectByName('cooling_fan')?.rotation.y ?? null,
        racks: [0, 1, 2, 3].filter((i) => !!g.getObjectByName(`cl_rack_${i}`)).length,
        ledNodes: ['teal', 'amber', 'coral'].filter((k) => !!g.getObjectByName(`rack_leds_${k}`)).length,
        bot: !!g.getObjectByName('maintenance_bot'),
        halo: g.getObjectByName('agi_core_halo')?.material.opacity ?? 0,
        aura: g.getObjectByName('agi_core_particles')?.geometry.attributes.position.count ?? 0,
        emissive,
        islandY: g.getObjectByName('cl_island_core').position.y
      };
    });
    const a = await sample();
    await page.waitForTimeout(800);
    const b = await sample();
    expect(a.racks).toBe(4);
    expect(a.ledNodes).toBe(3);
    expect(a.bot).toBe(true);
    expect(a.fan).not.toBeNull();
    expect(b.fan).not.toBe(a.fan);
    expect(a.emissive).toBeGreaterThan(0.4);
    expect(a.halo).toBeGreaterThan(0.3);
    expect(a.aura).toBeGreaterThan(40);
    expect(b.islandY).not.toBe(a.islandY);

    await shot(page, info, 'the-cloud-table');
    await page.evaluate(() => (window as any).__foldtality_game.enterAimingMode());
    await page.waitForTimeout(1500);
    await shot(page, info, 'the-cloud-aim');
  });

  test('bonus gags react, feed the hit chain and refund a sheet; racks overheat, core overloads', async ({ page }) => {
    await boot(page);
    await startCloud(page);
    await page.evaluate(() => (window as any).__foldtality_game.director.stop());
    await page.evaluate(() => (window as any).__foldtality_assets.settled());
    const r = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      const biome = g.environment.peekBiome('theCloud');
      const out: any[] = [];
      for (const st of g.environment.getSpecialTargets()) {
        g.hitChain.reset();
        const sheets = g.levelSheetsRemaining;
        const score = g.state.score;
        const pts = st.hit();
        if (pts > 0) g.onSpecialHit(st, pts);
        out.push({ name: st.name, pts, again: st.hit(), chain: g.hitChain.count, scored: g.state.score - score, sheet: g.levelSheetsRemaining - sheets, y: st.getPosition().y });
      }
      return { out, hot: biome.racksOverheated, overload: biome.coreOverload };
    });
    expect(r.out.map((h) => h.name)).toEqual(CLOUD_GAGS);
    for (const h of r.out) {
      expect(h.pts, h.name).toBeGreaterThan(0);
      expect(h.again, `${h.name} cooldown`).toBe(0);
      expect(h.chain).toBe(1);
      expect(h.scored).toBeGreaterThan(0);
      expect(h.sheet).toBe(1);
      // The paper lands at y = 0.08: every gag must float above the home deck to be reachable.
      expect(h.y, `${h.name} reachable`).toBeGreaterThan(1);
    }
    expect(r.hot).toBe(true);
    expect(r.overload).toBeGreaterThan(0.9);
    // LEDs switch to coral while overheating, then calm down again.
    const led = () => page.evaluate(() => {
      const g = (window as any).__foldtality_game.environment.peekBiome('theCloud').group;
      return g.getObjectByName('cl_rack_0').getObjectByName('rack_leds_teal').material.emissive.getHex();
    });
    expect(await led()).toBe(0xff6b5e);
    await expect.poll(led, { timeout: 15_000 }).toBe(0x4fe3d0);
  });

  test('first visit: intro flyover visits the island gags with name plates, Space skips', async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await boot(page, '/');
    await startCloud(page);
    const d = await page.evaluate(() => {
      const dir = (window as any).__foldtality_game.director;
      return { active: dir.isActive, shot: dir.currentShotId, labels: dir.labels as string[] };
    });
    expect(d.active).toBe(true);
    expect(d.shot).toBe('intro-the-cloud');
    expect(d.labels[0]).toBe('Cloud Nine');
    for (const name of CLOUD_GAGS) expect(d.labels).toContain(name);

    // Title, 2 objective types (drone, crane), then the server rack stop.
    await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.director.keyframeIndex), { timeout: 120_000 }).toBeGreaterThanOrEqual(3);
    await expect(page.locator('#cinematic-plate')).toHaveClass(/show/);
    await shot(page, info, 'the-cloud-intro-flyover');
    // Hero stop: the AGI core.
    await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.director.keyframeIndex), { timeout: 120_000 }).toBeGreaterThanOrEqual(6);
    await shot(page, info, 'the-cloud-intro-agi-core');

    await page.keyboard.press('Space');
    expect(await page.evaluate(() => (window as any).__foldtality_game.director.isActive)).toBe(false);
    expect(await page.evaluate(() => (window as any).__foldtality_game.phase)).toBe('folding');
    expect(await page.evaluate(() => (window as any).__foldtality_progress.hasSeenIntro('the-cloud'))).toBe(true);
    expect(errors).toEqual([]);
  });

  test('old v3 saves: reordered campaign strands nobody, rooftop progress stays, no crash', async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      // A pre-GIMME-109 save: garden, Terminal 1 and the rooftop (then level 3) cleared,
      // Hype Lab (then level 4) unlocked but not played, finale still locked.
      localStorage.setItem('foldtality_campaign_v3', JSON.stringify({
        version: 3,
        foilUnlocked: false,
        introSeen: ['backyard-blitz', 'terminal-one', 'skyline-express', 'hype-lab', 'one-more-thing'],
        levels: {
          'backyard-blitz': { stars: 3, highscore: 1200, unlocked: true },
          'terminal-one': { stars: 2, highscore: 900, unlocked: true },
          'skyline-express': { stars: 1, highscore: 700, unlocked: true },
          'hype-lab': { stars: 0, highscore: 0, unlocked: true },
          'one-more-thing': { stars: 0, highscore: 0, unlocked: false }
        }
      }));
    });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await boot(page);
    const p = await page.evaluate(() => (window as any).__foldtality_progress.loadProgress());
    expect(p['skyline-express']).toEqual({ stars: 1, highscore: 700, unlocked: true });
    expect(p['hype-lab'].unlocked).toBe(true);
    expect(p['the-cloud']).toEqual({ stars: 0, highscore: 0, unlocked: false });
    expect(p['one-more-thing'].unlocked).toBe(false);

    // Clearing Hype Lab now opens The Cloud (not the finale).
    const res = await page.evaluate(() => (window as any).__foldtality_progress.saveLevelCompletion('hype-lab', 1, 500));
    expect(res.newlyUnlockedLevel).toBe('the-cloud');

    // A save where Terminal 1 was cleared but Hype Lab sat behind the rooftop (still locked) gets repaired.
    const repaired = await page.evaluate(() => {
      const w = window as any;
      localStorage.setItem('foldtality_campaign_v3', JSON.stringify({
        version: 3, foilUnlocked: false, introSeen: [],
        levels: {
          'backyard-blitz': { stars: 1, highscore: 300, unlocked: true },
          'terminal-one': { stars: 1, highscore: 400, unlocked: true },
          'skyline-express': { stars: 0, highscore: 0, unlocked: true },
          'hype-lab': { stars: 0, highscore: 0, unlocked: false },
          'one-more-thing': { stars: 0, highscore: 0, unlocked: false }
        }
      }));
      w.__foldtality_progress.reloadFromStorage();
      return w.__foldtality_progress.loadProgress();
    });
    expect(repaired['hype-lab'].unlocked).toBe(true);
    expect(repaired['the-cloud'].unlocked).toBe(false);
    expect(repaired['skyline-express'].unlocked).toBe(true);
    expect(errors).toEqual([]);
  });
});
