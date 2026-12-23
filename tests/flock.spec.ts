import { test, expect, type Page } from '@playwright/test';

// GIMME-91: Flock-Frenzy, 1.4 s hit chain, Paper Storm and SpecialTarget combo.

async function start(page: Page) {
  // Level intro flyovers (GIMME-95) are covered in cinematic.spec.ts; mark them seen here.
  await page.addInitScript(() => {
    try { localStorage.setItem('foldtality_intro_seen_v1', JSON.stringify(['backyard-blitz', 'terminal-one', 'skyline-express', 'one-more-thing'])); } catch { /* storage blocked */ }
  });
  await page.goto('/');
  await page.locator('#intro-start-btn').click();
  await expect.poll(() => page.evaluate(() => !!(window as any).__foldtality_game)).toBe(true);
}

test.describe('Foldtality - Flock-Frenzy core loop', () => {
  test('L1 and L2 fly 12-20 instanced swarm birds with shader wing flaps; L3 has none', async ({ page }) => {
    await start(page);
    const read = () => page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      const m = g.flock.mesh;
      return {
        instanced: !!m.isInstancedMesh,
        count: m.count,
        birds: g.flock.birds.length,
        flying: g.flock.aliveCount,
        wingAttr: !!m.geometry.getAttribute('aWing'),
        phaseAttr: !!m.geometry.getAttribute('aPhase'),
        swarmMat: !!m.material.userData.swarm,
        inScene: m.parent === g.scene
      };
    });
    const l1 = await read();
    expect(l1.instanced).toBe(true);
    expect(l1.count).toBeGreaterThanOrEqual(12);
    expect(l1.count).toBeLessThanOrEqual(20);
    expect(l1.flying).toBe(l1.birds);
    expect(l1).toMatchObject({ wingAttr: true, phaseAttr: true, swarmMat: true, inScene: true });

    await page.evaluate(() => {
      (window as any).__foldtality_progress.unlockAll();
      (window as any).__foldtality_game.startCampaignLevel('skyline-express');
    });
    const l2 = await read();
    expect(l2.count).toBeGreaterThanOrEqual(12);
    expect(l2.count).toBeLessThanOrEqual(20);

    await page.evaluate(() => (window as any).__foldtality_game.startCampaignLevel('one-more-thing'));
    expect((await read()).count).toBe(0);
  });

  test('chain reaction: a falling bird drags neighbours within ~1.5 m down, not the far ones', async ({ page }) => {
    await start(page);
    const r = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      const f = g.flock;
      // Freeze the game loop so only our manual steps move the flock.
      g.clock.freeze(30);
      const cluster = f.birds.filter((b: any) => b.cluster === 1);
      const [a, near, far] = cluster;
      f.update(0);
      // Move the slots so that, at this exact wobble, near sits 0.9 m and far 7 m from a.
      const place = (b: any, dx: number) => {
        b.offset.add(a.pos.clone().sub(b.pos)).add({ x: dx, y: 0, z: 0 });
      };
      place(near, 0.9);
      place(far, 7);
      f.update(0);
      const scoreBefore = g.state.score;
      g.hitChain.reset();
      g.hitSwarmBird(a, 'dart', a.pos.clone().set(0, 0, -20));
      for (let i = 0; i < 30; i++) f.update(1 / 60);
      return {
        a: a.state, near: near.state, far: far.state,
        chain: g.hitChain.count,
        scored: g.state.score - scoreBefore
      };
    });
    expect(r.a).toBe('falling');
    expect(r.near).toBe('falling');
    expect(r.far).toBe('flying');
    expect(r.chain).toBeGreaterThanOrEqual(2);
    expect(r.scored).toBeGreaterThan(0);
  });

  test('1.4 s hit chain raises the multiplier and drops after the window', async ({ page }) => {
    await start(page);
    const r = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      const c = new g.hitChain.constructor();
      const m1 = c.hit();
      c.update(1.0);
      const m2 = c.hit();
      c.update(1.3);
      const m3 = c.hit();
      const expired = c.update(1.45);
      const m4 = c.hit();
      return { m1, m2, m3, expired, m4, best: c.best };
    });
    expect(r).toEqual({ m1: 1, m2: 1.5, m3: 2, expired: true, m4: 1, best: 3 });
  });

  test('score is decoupled from the fold meter; folds buy reach, pierce and boss damage', async ({ page }) => {
    await start(page);
    const r = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      const score = (folds: number) => {
        g.paper.folds = folds;
        g.hitChain.reset();
        g.lastShotPerfect = false;
        const before = g.state.score;
        g.scoreHit(g.paper.mesh.position.clone(), 100, 'target');
        return g.state.score - before;
      };
      const out = {
        p0: score(0), p9: score(9),
        reach0: g.chainRadius(0), reach9: g.chainRadius(9),
        pierce0: g.pierceCount(0), pierce9: g.pierceCount(9),
        dmg0: 0, dmg10: 0
      };
      g.paper.folds = 0;
      out.dmg0 = g.shotDamage();
      g.paper.folds = 10;
      out.dmg10 = g.shotDamage();
      g.paper.folds = 0;
      return out;
    });
    expect(r.p9).toBe(r.p0);
    expect(r.reach0).toBeCloseTo(1.5, 5);
    expect(r.reach9).toBeGreaterThan(r.reach0);
    expect(r.pierce9).toBeGreaterThan(r.pierce0);
    expect(r.dmg10).toBeGreaterThan(r.dmg0);
  });

  test('Paper Storm: hits charge it, it breaks in the aim view with auto-darts at x2 and blocks folding', async ({ page }) => {
    await start(page);
    const r = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      const pos = g.paper.mesh.position.clone();
      const charge0 = g.storm.charge;
      g.scoreHit(pos, 100, 'swarm');
      const charge1 = g.storm.charge;
      for (let i = 0; i < 4; i++) g.scoreHit(pos, 100, 'heavy');
      const ready = g.storm.state;
      // Breaks at the next aim view.
      g.enterAimingMode();
      const active = { state: g.storm.state, phase: g.phase };
      g.hitChain.reset();
      g.lastShotPerfect = false;
      const before = g.state.score;
      g.scoreHit(pos, 100, 'target', false);
      const stormPoints = g.state.score - before;
      const fold = g.beginFoldHold();
      const focus = g.startChargingShot();
      g.tickStorm(0.5);
      const darts = g.darts.activeCount;
      g.tickStorm(4);
      return { charge0, charge1, ready, active, stormPoints, fold, focus, darts, after: g.storm.state, phaseAfter: g.phase };
    });
    expect(r.charge0).toBe(0);
    expect(r.charge1).toBeGreaterThan(0);
    expect(r.ready).toBe('ready');
    expect(r.active).toEqual({ state: 'active', phase: 'aiming' });
    expect(r.stormPoints).toBe(200);
    expect(r.fold).toBe(false);
    expect(r.focus).toBe(false);
    expect(r.darts).toBeGreaterThanOrEqual(2);
    expect(r.after).toBe('charging');
    expect(r.phaseAfter).toBe('aiming');
    await expect(page.locator('#storm-badge')).toHaveAttribute('data-state', 'charging');
  });

  test('storm badge shows charge, ready and active states in the HUD', async ({ page }) => {
    await start(page);
    const badge = page.locator('#storm-badge');
    await expect(badge).toBeVisible();
    await expect(badge).toHaveAttribute('data-state', 'charging');
    await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      for (let i = 0; i < 3; i++) g.scoreHit(g.paper.mesh.position.clone(), 100, 'heavy');
    });
    await expect(badge).toHaveAttribute('data-state', 'ready');
    await expect(page.locator('#storm-label')).toHaveText(/ready/i);
    await page.evaluate(() => (window as any).__foldtality_game.enterAimingMode());
    await expect(badge).toHaveAttribute('data-state', 'active');
    await expect(page.locator('#prompt-text')).toContainText('PAPER STORM');
    await expect(page.locator('body')).toHaveClass(/storm-active/);
    // A level change mid-storm must not leave the storm frame on.
    await page.evaluate(() => (window as any).__foldtality_game.retryCurrentLevel());
    await expect(page.locator('body')).not.toHaveClass(/storm-active/);
    await expect(badge).toHaveAttribute('data-state', 'charging');
  });

  test('Biome.specialTargets feed hit chain, Paper Storm, camera kick and in-world points', async ({ page }) => {
    await start(page);
    const r = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      const out: any[] = [];
      for (const st of g.environment.getSpecialTargets()) {
        g.hitChain.reset();
        g.storm.reset();
        g.rig.trauma = 0;
        g.rig.fovKick = 0;
        const texts = document.querySelectorAll('#damage-layer .float-text').length;
        const pts = st.hit();
        if (pts <= 0) continue;
        const before = g.state.score;
        g.onSpecialHit(st, pts);
        out.push({
          id: st.id,
          chain: g.hitChain.count,
          charge: g.storm.charge,
          trauma: g.rig.trauma,
          fov: g.rig.fovKick,
          scored: g.state.score - before,
          popups: document.querySelectorAll('#damage-layer .float-text').length - texts
        });
      }
      return out;
    });
    expect(r.length).toBeGreaterThanOrEqual(2);
    for (const hit of r) {
      expect(hit.chain).toBe(1);
      expect(hit.charge).toBeGreaterThan(0.2);
      expect(hit.trauma).toBeGreaterThan(0.2);
      expect(hit.fov).toBeGreaterThan(2);
      expect(hit.scored).toBeGreaterThan(0);
      expect(hit.popups).toBeGreaterThanOrEqual(1);
    }
  });

  test('camera kick scales with target size: drone < goose < airliner', async ({ page }) => {
    await start(page);
    const r = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      const kick = (type: string) => {
        const bird = g.birdManager.spawnBird(type, 10, 0, -20);
        g.rig.trauma = 0;
        g.rig.fovKick = 0;
        g.paper.folds = 0;
        g.lastShotPerfect = false;
        g.birdManager.hitBird(bird, bird.mesh.position.clone().set(0, 0, -1), 1);
        g.onBirdHit(bird, false);
        return g.rig.fovKick;
      };
      return { drone: kick('drone'), goose: kick('goose'), airplane: kick('airplane') };
    });
    expect(r.drone).toBeLessThan(r.goose);
    expect(r.goose).toBeLessThan(r.airplane);
  });

  test('a thrown sheet punches through the swarm without stopping and scores every bird', async ({ page }) => {
    await start(page);
    const r = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      g.enterAimingMode();
      g.launchPaper(true);
      const pierce = g.pierceLeft;
      // Park one swarm bird right on the sheet and run one flight step.
      g.clock.freeze(30);
      const b = g.flock.birds[0];
      g.flock.update(0);
      g.paper.mesh.position.copy(b.pos);
      const before = g.state.birdsHitCount;
      g.updateFlight(1 / 60);
      const out = { pierce, state: b.state, hits: g.state.birdsHitCount - before, left: g.pierceLeft, flying: g.paper.isFlying };
      g.fastResetFlight();
      return out;
    });
    expect(r.pierce).toBe(1);
    expect(r.state).toBe('falling');
    expect(r.hits).toBeGreaterThanOrEqual(1);
    expect(r.left).toBe(0);
  });
});
