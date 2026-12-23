import { test, expect, type Page, type TestInfo } from '@playwright/test';

// GIMME-104: Hype Lab, the closed AI start-up office world.

const HYPE_LAB_GLBS = [
  '/assets/hl_office_shell.glb', '/assets/hl_desk_kit.glb', '/assets/hl_whiteboard.glb', '/assets/hl_holo_projector.glb',
  '/assets/props/robot_vacuum.glb', '/assets/props/espresso_machine.glb', '/assets/props/foosball_table.glb',
  '/assets/courier_drone.glb'
];

/** Boot, enter the Hype Lab. `introSeen` = false keeps its first-visit flyover. */
async function enterHypeLab(page: Page, introSeen: boolean) {
  await page.addInitScript((seen) => {
    const ids = ['backyard-blitz', 'terminal-one', 'skyline-express', 'one-more-thing'];
    if (seen) ids.push('hype-lab');
    try { localStorage.setItem('foldtality_intro_seen_v1', JSON.stringify(ids)); } catch { /* storage blocked */ }
  }, introSeen);
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => !!(window as any).__foldtality_game), { timeout: 60_000 }).toBe(true);
  await page.locator('#intro-start-btn').click();
  await page.evaluate(() => {
    (window as any).__foldtality_progress.unlockAll();
    (window as any).__foldtality_game.startCampaignLevel('hype-lab');
  });
}

async function shot(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await info.attach(name, { path, contentType: 'image/png' });
}

test.describe('Foldtality - Hype Lab (AI start-up office)', () => {
  test.describe.configure({ timeout: 180_000 });

  test('registered as main level 4 before the finale, with its own biome and interior light', async ({ page }) => {
    await enterHypeLab(page, true);
    const r = await page.evaluate(() => {
      const w = window as any;
      const reg = w.__foldtality_registry;
      const lvl = reg.getLevel('hype-lab');
      const g = w.__foldtality_game;
      return {
        label: reg.levelSubtitle(lvl),
        next: reg.nextMainLevel(lvl)?.id,
        biome: lvl.biome, sky: lvl.sky, isFinale: lvl.isFinale, isBonus: lvl.isBonus,
        current: g.environment.currentBiome,
        visible: g.environment.peekBiome('hypeLab').group.visible,
        preset: g.atmosphere.preset === w.__foldtality_game.atmosphere.preset && g.preset.rim.color,
        mission: document.querySelector('#campaign-mission-name')?.textContent
      };
    });
    expect(r).toMatchObject({
      label: 'Level 4 · AI Start-up Office', next: 'one-more-thing', biome: 'hypeLab', sky: 'hypeLab',
      isFinale: false, isBonus: false, current: 'hypeLab', visible: true
    });
    expect(r.preset).toBe(0xbff5ee);
    await expect(page.locator('#campaign-mission-name')).toHaveText('Level 4: Hype Lab');
  });

  test('all Hype Lab GLBs load and are placed; drones, swarm and bonus targets sit inside the room', async ({ page }, info) => {
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
    page.on('response', (res) => { if (res.status() >= 400) problems.push(`http ${res.status()}: ${res.url()}`); });
    await enterHypeLab(page, true);
    const report = await page.evaluate(async () => {
      const a = (window as any).__foldtality_assets;
      await a.settled();
      return a.report() as Record<string, string>;
    });
    const loaded = Object.entries(report).filter(([, s]) => s === 'loaded').map(([u]) => new URL(u, 'http://x').pathname);
    for (const glb of HYPE_LAB_GLBS) expect(loaded, glb).toContain(glb);
    expect(Object.values(report).filter((s) => s !== 'loaded')).toEqual([]);

    const r = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      const biome = g.environment.peekBiome('hypeLab');
      const has = (n: string) => !!biome.group.getObjectByName(n);
      const inRoom = (p: any) => Math.abs(p.x) < 19.5 && p.z < 7 && p.z > -20 && p.y > 0 && p.y < 10.5;
      let pointLights = 0;
      biome.group.traverse((o: any) => { if (o.isLight) pointLights++; });
      return {
        nodes: ['office_floor', 'office_glass_wall', 'office_ceiling_lights', 'hype_lab_workstations', 'whiteboard_headline',
          'holo_anchor', 'agi_hologram', 'robot_vacuum', 'espresso_machine', 'foosball_table'].filter((n) => !has(n)),
        workstations: biome.group.getObjectByName('hype_lab_workstations').children[0].count,
        drones: g.birdManager.birds.filter((b: any) => b.type === 'drone').map((b: any) => inRoom(b.mesh.position)),
        swarm: g.flock.birds.length,
        specials: g.environment.getSpecialTargets().map((s: any) => ({ id: s.id, inRoom: inRoom(s.getPosition()), bonus: s.bonusSheet })),
        pointLights
      };
    });
    expect(r.nodes).toEqual([]);
    expect(r.workstations).toBe(10);
    expect(r.drones).toEqual([true, true, true]);
    expect(r.swarm).toBeGreaterThanOrEqual(12);
    expect(r.specials.map((s: any) => s.id)).toEqual(['special-agi-hologram', 'special-espresso', 'special-robot-vacuum', 'special-foosball']);
    for (const s of r.specials) expect(s, s.id).toMatchObject({ inRoom: true, bonus: true });
    // Neon and lamps are emissive + bloom: no extra lights (no shader recompiles, no FPS cost).
    expect(r.pointLights).toBe(0);

    await page.waitForTimeout(800);
    await shot(page, info, 'hype-lab-table');
    await page.evaluate(() => (window as any).__foldtality_game.enterAimingMode());
    await page.waitForTimeout(1500);
    await shot(page, info, 'hype-lab-aim');
    // FPS is measured by `make gpu-verify` (Playwright's default Chromium flags throttle rAF).
    expect(problems).toEqual([]);
  });

  test('office gags react to hits: AGI glitch, steam burst, vacuum spin-out, foosball ball; cooldown blocks double hits', async ({ page }, info) => {
    await enterHypeLab(page, true);
    await page.evaluate(() => (window as any).__foldtality_assets.settled());
    const hit = (id: string) => page.evaluate((sid) => {
      const g = (window as any).__foldtality_game;
      const st = g.environment.getSpecialTargets().find((s: any) => s.id === sid);
      const before = g.state.score;
      const sheets = g.levelSheetsRemaining;
      const pts = st.hit();
      if (pts > 0) g.onSpecialHit(st, pts);
      return { pts, again: st.hit(), scored: g.state.score - before, sheet: g.levelSheetsRemaining - sheets };
    }, id);
    const biome = () => page.evaluate(() => {
      const b = (window as any).__foldtality_game.environment.peekBiome('hypeLab');
      return { holo: b.holoHitTimer, steam: b.steam.activeCount, spin: b.vacuumSpin, ball: b.ballFlying };
    });

    const steamIdle = (await biome()).steam;
    for (const id of ['special-agi-hologram', 'special-espresso', 'special-robot-vacuum', 'special-foosball']) {
      const r = await hit(id);
      expect(r.pts, id).toBeGreaterThan(0);
      expect(r.again, `${id} cooldown`).toBe(0);
      expect(r.scored, id).toBeGreaterThan(0);
      expect(r.sheet, `${id} refunds a sheet`).toBe(1);
      if (id === 'special-espresso') await shot(page, info, 'hype-lab-espresso-steam');
    }
    const b = await biome();
    expect(b.holo).toBeGreaterThan(0);
    expect(b.steam).toBeGreaterThan(steamIdle + 10);
    expect(b.spin).toBeGreaterThan(5);
    expect(b.ball).toBe(true);
    // Everything settles back (slow-mo stretches the gags): the hologram reads "AGI" again, the vacuum drives on.
    await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.environment.peekBiome('hypeLab').holoHitTimer), { timeout: 20_000 }).toBeLessThanOrEqual(0);
    await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.environment.peekBiome('hypeLab').vacuumHitTimer), { timeout: 20_000 }).toBeLessThanOrEqual(0);
    const moved = await page.evaluate(() => {
      const b = (window as any).__foldtality_game.environment.peekBiome('hypeLab');
      const p0 = b.vacuum.position.clone();
      return new Promise<number>((done) => setTimeout(() => done(b.vacuum.position.distanceTo(p0)), 800));
    });
    expect(moved).toBeGreaterThan(0.1);
  });

  test('first visit plays the intro flyover past the office bonus targets with name plates; Space skips', async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await enterHypeLab(page, false);
    const director = () => page.evaluate(() => {
      const d = (window as any).__foldtality_game.director;
      return { active: d.isActive as boolean, shot: d.currentShotId as string | null, labels: d.labels as string[], index: d.keyframeIndex as number };
    });
    const d = await director();
    expect(d).toMatchObject({ active: true, shot: 'intro-hype-lab' });
    expect(d.labels[0]).toBe('Hype Lab');
    expect(d.labels).toContain('🛸 Courier Drone');
    for (const name of ['🧠 "AGI" Hologram', '☕ Espresso Machine', '🤖 Robot Vacuum', '⚽ Foosball Table']) expect(d.labels).toContain(name);

    // Capture a bonus-target stop with its name plate.
    await expect.poll(async () => (await director()).index, { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
    await expect(page.locator('#cinematic-plate')).toHaveClass(/show/);
    await page.waitForTimeout(700);
    await shot(page, info, 'hype-lab-intro-flyover');

    await page.keyboard.press('Space');
    expect((await director()).active).toBe(false);
    expect(await page.evaluate(() => (window as any).__foldtality_game.phase)).toBe('folding');
    expect(await page.evaluate(() => (window as any).__foldtality_progress.hasSeenIntro('hype-lab'))).toBe(true);
    // Retry: no unasked replay.
    await page.evaluate(() => (window as any).__foldtality_game.retryCurrentLevel());
    expect((await director()).active).toBe(false);
    expect(errors).toEqual([]);
  });
});
