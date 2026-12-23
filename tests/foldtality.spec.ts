import { test, expect, type Page } from '@playwright/test';

const game = (page: Page) => page.evaluate(() => !!(window as any).__foldtality_game);

async function start(page: Page) {
  // Level intro flyovers (GIMME-95) are covered in cinematic.spec.ts; mark them seen here.
  await page.addInitScript(() => {
    try { localStorage.setItem('foldtality_intro_seen_v1', JSON.stringify(['backyard-blitz', 'terminal-one', 'skyline-express', 'one-more-thing'])); } catch { /* storage blocked */ }
  });
  await page.goto('/');
  await page.locator('#intro-start-btn').click();
  await expect.poll(() => game(page)).toBe(true);
}

test.describe('Foldtality - core gameplay & browser compatibility', () => {
  test('starts cleanly without unhandled errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto('/');
    await expect(page.locator('#intro-screen')).toBeVisible();
    await expect(page.locator('#intro-title')).toHaveText(/FOLDTALITY/i);
    expect(errors).toEqual([]);
  });

  test('handles blocked localStorage (Vivaldi private window / web panel mode)', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get: () => {
          throw new DOMException('Access is denied for this document', 'SecurityError');
        },
      });
    });
    await page.goto('/');
    await expect(page.locator('#intro-screen')).toBeVisible();
    await page.locator('#intro-start-btn').click();
    await expect(page.locator('#mode-indicator-btn')).toContainText(/Level 1/i);
    expect(errors).toEqual([]);
  });

  test('can start the game and enter Level 1 (Backyard Blitz)', async ({ page }) => {
    await start(page);
    await expect(page.locator('#intro-screen')).toHaveClass(/hidden/);
    await expect(page.locator('#mode-indicator-btn')).toContainText(/Level 1/i);
    await expect(page.locator('#game-canvas')).toBeVisible();
  });

  test('the whole UI is English-only (no German strings left)', async ({ page }) => {
    await start(page);
    const text = await page.evaluate(() => document.body.innerText);
    expect(text).not.toMatch(/[äöüÄÖÜß]/);
    expect(text).not.toMatch(/\b(Blatt|Falten|Treffer|Ziel|Weiter|Zurück)\b/);
  });

  test('T cycles targets, including the garden special targets', async ({ page }) => {
    await start(page);
    const ids = await page.evaluate(() =>
      (window as any).__foldtality_game.getAllTargets().map((t: any) => t.id)
    );
    for (const id of ['special-cat', 'special-car', 'special-sheep', 'special-grill']) {
      expect(ids).toContain(id);
    }

    await page.evaluate(() => (window as any).__foldtality_game.enterAimingMode());
    const names = new Set<string>();
    // Four presses are enough to see two distinct targets; software rendering runs at ~1 fps here.
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('KeyT');
      await page.waitForTimeout(80);
      names.add(await page.evaluate(() => (window as any).__foldtality_game.getTargetName()));
    }
    expect(names.size).toBeGreaterThanOrEqual(2);
  });

  test('mouse drag free-aims the throw (drag right = aim right, drag up = aim higher)', async ({ page }) => {
    await start(page);
    const before = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      g.enterAimingMode();
      return { pitch: g.pitchDeg, yaw: g.yawDeg, phase: g.phase };
    });
    expect(before.phase).toBe('aiming');
    const canvas = page.locator('#game-canvas canvas');
    await canvas.dispatchEvent('pointerdown', { pointerId: 7, pointerType: 'mouse', clientX: 400, clientY: 400, button: 0 });
    for (let i = 1; i <= 5; i++) {
      await canvas.dispatchEvent('pointermove', { pointerId: 7, pointerType: 'mouse', clientX: 400 + i * 20, clientY: 400 - i * 10 });
    }
    await canvas.dispatchEvent('pointerup', { pointerId: 7, pointerType: 'mouse', clientX: 500, clientY: 350 });
    const after = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      return { pitch: g.pitchDeg, yaw: g.yawDeg };
    });
    // 100 px right, 50 px up at 0.12 deg/px.
    expect(after.yaw).toBeCloseTo(before.yaw - 12, 3);
    expect(after.pitch).toBeCloseTo(before.pitch + 6, 3);
  });

  test('mouse press on the canvas does not start a focus charge (Space / Throw button focus)', async ({ page }) => {
    await start(page);
    await page.evaluate(() => (window as any).__foldtality_game.enterAimingMode());
    await page.locator('#game-canvas canvas').dispatchEvent('pointerdown', {
      button: 0, pointerType: 'mouse', clientX: 400, clientY: 300,
    });
    await page.waitForTimeout(50);
    expect(await page.evaluate(() => (window as any).__foldtality_game.isCharging)).toBe(false);
    await expect(page.locator('#slingshot-drag-indicator')).toHaveClass(/hidden/);
  });

  test('aiming shows a flight-path preview that follows the aim; hidden on the table', async ({ page }) => {
    await start(page);
    expect(await page.evaluate(() => (window as any).__foldtality_game.paper.trajectoryBeads.visible)).toBe(false);
    const r = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      g.enterAimingMode();
      g.setAim(30, 0);
      g.paper.updateTrajectory(g.pitchDeg, g.yawDeg, g.powerPercent);
      const end0 = g.paper.trajectoryPoints.at(-1).clone();
      g.setAim(30, 40); // 40 deg to the left
      g.paper.updateTrajectory(g.pitchDeg, g.yawDeg, g.powerPercent);
      const end1 = g.paper.trajectoryPoints.at(-1).clone();
      return { visible: g.paper.trajectoryBeads.visible, x0: end0.x, x1: end1.x, n: g.paper.trajectoryPoints.length };
    });
    expect(r.visible).toBe(true);
    expect(r.n).toBeGreaterThan(5);
    expect(r.x1).toBeLessThan(r.x0 - 0.5);
    await page.evaluate(() => (window as any).__foldtality_game.enterFoldingMode());
    expect(await page.evaluate(() => (window as any).__foldtality_game.paper.trajectoryBeads.visible)).toBe(false);
  });

  test('throw power: mouse wheel and W/S change it within 30..100 %', async ({ page }) => {
    await start(page);
    await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      g.enterAimingMode();
      g.powerPercent = 60;
    });
    const canvas = page.locator('#game-canvas canvas');
    await canvas.dispatchEvent('wheel', { deltaY: -100 });
    expect(await page.evaluate(() => (window as any).__foldtality_game.powerPercent)).toBe(65);
    await canvas.dispatchEvent('wheel', { deltaY: 100 });
    await canvas.dispatchEvent('wheel', { deltaY: 100 });
    expect(await page.evaluate(() => (window as any).__foldtality_game.powerPercent)).toBe(55);
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(1500);
    await page.keyboard.up('KeyW');
    const p = await page.evaluate(() => (window as any).__foldtality_game.powerPercent);
    expect(p).toBeGreaterThan(55);
    expect(p).toBeLessThanOrEqual(100);
    const clamped = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      g.adjustPower(-500);
      const lo = g.powerPercent;
      g.adjustPower(500);
      return { lo, hi: g.powerPercent };
    });
    expect(clamped).toEqual({ lo: 30, hi: 100 });
    await expect(page.locator('#aim-hud')).not.toHaveClass(/hidden/);
    await expect(page.locator('#power-val')).toHaveText('100%');
  });

  test('no auto-lock: entering the aim view neither picks a target nor steers the aim', async ({ page }) => {
    await start(page);
    const before = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      g.enterAimingMode();
      return { pitch: g.pitchDeg, yaw: g.yawDeg, bird: !!g.targetedBird, target: !!g.currentTarget };
    });
    expect(before.bird).toBe(false);
    expect(before.target).toBe(false);
    await page.waitForTimeout(600);
    const after = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      return { pitch: g.pitchDeg, yaw: g.yawDeg, bird: !!g.targetedBird, target: !!g.currentTarget };
    });
    expect(after).toEqual(before);
  });

  test('iAim homing only engages on a Perfect Focus throw near the aimed path', async ({ page }) => {
    await start(page);
    const r = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      g.enterAimingMode();
      g.setAim(30, 0);
      g.paper.updateTrajectory(g.pitchDeg, g.yawDeg, g.powerPercent);
      const onPath = g.paper.trajectoryPoints[Math.floor(g.paper.trajectoryPoints.length * 0.7)].clone();
      const offPath = onPath.clone().add({ x: 25, y: 0, z: 0 });
      const fake = (id: string, pos: any) => ({
        id, kind: 'test', name: id, position: pos, speed: 0,
        special: { id, kind: 'test', name: id, radius: 1, getPosition: () => pos, hit: () => 0, bonusSheet: false, banner: { title: '', sub: '' } }
      });
      const realTargets = g.getAllTargets;
      g.getAllTargets = () => [fake('far', offPath), fake('near', onPath)];
      const picked = g.pickHomingTarget()?.id ?? null;
      g.getAllTargets = () => [fake('far', offPath)];
      const pickedFar = g.pickHomingTarget()?.id ?? null;

      g.getAllTargets = () => [fake('near', onPath)];
      g.lastShotAccuracy = 0.9;
      g.lastShotPerfect = false;
      g.launchPaper(true);
      const normal = { target: g.homingTarget?.id ?? null, strength: g.homingStrength() };
      g.fastResetFlight();
      g.enterAimingMode();
      g.lastShotPerfect = true;
      g.lastShotAccuracy = 1;
      g.launchPaper(true);
      const perfect = { target: g.homingTarget?.id ?? null, strength: g.homingStrength() };
      g.fastResetFlight();
      g.getAllTargets = realTargets;
      return { picked, pickedFar, normal, perfect, autoAim: g.autoAim };
    });
    expect(r.picked).toBe('near');
    expect(r.pickedFar).toBeNull();
    expect(r.normal).toEqual({ target: null, strength: 0 });
    expect(r.perfect.target).toBe('near');
    expect(r.perfect.strength).toBeGreaterThan(1);
    expect(r.autoAim).toBe(true); // the gag: iAim is always "on"
  });

  test('level select shows exactly the 5 campaign levels', async ({ page }) => {
    // Opening the modal renders a level card per biome; software WebGL needs ~35 s here.
    test.setTimeout(90_000);
    await start(page);
    await page.locator('#mode-indicator-btn').click();
    await expect(page.locator('#level-select-modal')).not.toHaveClass(/hidden/);
    const cards = page.locator('#level-cards-grid .level-card');
    await expect(cards).toHaveCount(5);
    await expect(cards.nth(0)).toContainText('Backyard Blitz');
    await expect(cards.nth(1)).toContainText('Final Boarding Call');
    await expect(cards.nth(2)).toContainText('Skyline Express');
    await expect(cards.nth(3)).toContainText('Hype Lab');
    await expect(cards.nth(4)).toContainText('One More Thing');
  });

  test('Fold Burst rules: beats stack folds, release timing grades the burst', async ({ page }) => {
    await start(page);
    const r = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      const b = new g.burst.constructor();
      b.begin(0, 12, 0, 1000);
      const beat = b.beatMs;
      const at = (beats: number, phase: number) => 1000 + (beats + phase) * beat;
      const out: any = {
        beat,
        p0: b.pending(at(0, 0.1)),
        p2: b.pending(at(2, 0.1)),
        perfect: b.gradeAt(0.9),
        good: b.gradeAt(b.perfectStart - 0.1),
        sloppy: b.gradeAt(0.05),
      };
      out.release = b.release(at(2, 0.9));
      out.holdingAfter = b.isHolding;
      // Near the fold limit the burst caps at the folds left.
      b.begin(10, 12, 0, 0);
      out.capped = b.pending(100000);
      return out;
    });
    expect(r.beat).toBeGreaterThan(300);
    expect(r.p0).toBe(1);
    expect(r.p2).toBe(3);
    expect([r.perfect, r.good, r.sloppy]).toEqual(['perfect', 'good', 'imperfect']);
    expect(r.release).toEqual({ count: 3, quality: 'perfect' });
    expect(r.holdingAfter).toBe(false);
    expect(r.capped).toBe(2);
  });

  test('holding F folds a burst of several folds in one go, then auto-switches to aiming', async ({ page }) => {
    test.setTimeout(90_000);
    await start(page);
    await page.evaluate(() => {
      const w = window as any;
      const g = w.__foldtality_game;
      w.__bursts = [];
      const prev = g.onEvent;
      g.onEvent = (e: any) => { if (e.type === 'fold-burst') w.__bursts.push(e); prev?.(e); };
    });
    const folds = page.locator('#tower-folds-val');
    await expect(folds).toHaveText('0');
    await page.keyboard.down('KeyF');
    await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.foldPending), { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
    await page.keyboard.up('KeyF');
    const burst = await page.evaluate(() => (window as any).__bursts[0]);
    expect(burst.count).toBeGreaterThanOrEqual(2);
    await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.paper.folds), { timeout: 30_000 }).toBe(burst.count);
    await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.phase), { timeout: 15_000 }).toBe('aiming');
  });

  test('Space has one job per phase; F always folds', async ({ page }) => {
    test.setTimeout(90_000);
    await start(page);
    const phase = () => page.evaluate(() => (window as any).__foldtality_game.phase);
    expect(await phase()).toBe('folding');
    // Table: Space only switches to the aim view (no focus, no fold).
    await page.keyboard.press('Space');
    expect(await phase()).toBe('aiming');
    expect(await page.evaluate(() => (window as any).__foldtality_game.isCharging)).toBe(false);
    // Aim view: hold Space = focus, release = throw.
    await page.keyboard.down('Space');
    expect(await page.evaluate(() => (window as any).__foldtality_game.isCharging)).toBe(true);
    await page.keyboard.up('Space');
    expect(await phase()).toBe('flying');
    // Flight: Space skips.
    await page.keyboard.press('Space');
    await expect.poll(phase).toBe('folding');
    // F from the aim view goes back to the table and starts a fold burst.
    await page.keyboard.press('Space');
    expect(await phase()).toBe('aiming');
    await page.keyboard.down('KeyF');
    const holding = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      return { phase: g.phase, holding: g.isFoldHolding };
    });
    expect(holding).toEqual({ phase: 'folding', holding: true });
    await page.keyboard.up('KeyF');
    await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.paper.folds), { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
  });

  test('perfect creases build a chain, sloppy ones break it', async ({ page }) => {
    await start(page);
    const fold = async (q: string) => {
      await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.paper.isFolding)).toBe(false);
      await page.evaluate((quality) => (window as any).__foldtality_game.executeFold(quality), q);
    };
    await fold('perfect');
    await fold('perfect');
    expect(await page.evaluate(() => (window as any).__foldtality_game.chain)).toBe(2);
    await expect(page.locator('#chain-val')).toContainText('×2');
    await fold('imperfect');
    expect(await page.evaluate(() => (window as any).__foldtality_game.chain)).toBe(0);
  });

  test('overfolding tears the sheet and costs one sheet', async ({ page }) => {
    await start(page);
    const r = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      const before = g.levelSheetsRemaining;
      g.stress = 99.5;
      g.executeFold('imperfect');
      return { before, after: g.levelSheetsRemaining, stress: g.stress, folds: g.paper.folds };
    });
    expect(r.after).toBe(r.before - 1);
    expect(r.stress).toBe(0);
    expect(r.folds).toBe(0);
  });

  test('campaign HUD shows objective, star hints and sheets', async ({ page }) => {
    await start(page);
    await expect(page.locator('#campaign-hud')).toBeVisible();
    await expect(page.locator('#campaign-mission-name')).toContainText('Backyard Blitz');
    await expect(page.locator('#campaign-mission-objective')).toContainText(/0\/3/);
    await expect(page.locator('#campaign-ammo-icons')).toContainText('6');
    await expect(page.locator('#activity-ring-wrap')).toBeVisible();
    await expect(page.locator('#activity-ring-percent')).toHaveText('0%');
  });

  test('renderer uses Soft Stylized PBR: no toon materials, rim-lit targets, no full-screen ink outlines', async ({ page }) => {
    await start(page);
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      let toon = 0;
      let standard = 0;
      let rimmed = 0;
      g.scene.traverse((o: any) => {
        if (!o.isMesh || !o.material) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (m.isMeshToonMaterial) toon++;
          if (m.isMeshStandardMaterial) standard++;
          if (m.userData?.rimBoost) rimmed++;
        }
      });
      const bird = g.birdManager.birds.find((b: any) => b.alive && b.type !== 'airplane');
      let birdRim = 0;
      bird.mesh.traverse((o: any) => {
        const m = o.material;
        if (m?.userData?.rimBoost) birdRim = Math.max(birdRim, m.userData.rimBoost.value);
      });
      return { toon, standard, rimmed, birdRim, ink: g.postfx.inkOutlinesActive, fx: g.postfx.enabled };
    });
    expect(r.toon).toBe(0);
    expect(r.standard).toBeGreaterThan(50);
    expect(r.rimmed).toBeGreaterThan(50);
    expect(r.birdRim).toBeGreaterThan(1);
    expect(r.ink).toBe(false);
  });

  test('iPhone Duo boss: shield blocks weak shots, phases advance with HP', async ({ page }) => {
    await start(page);
    await page.evaluate(() => {
      (window as any).__foldtality_progress.unlockAll();
      (window as any).__foldtality_game.startCampaignLevel('one-more-thing');
    });
    await expect(page.locator('#boss-hud')).not.toHaveClass(/hidden/);

    const r = await page.evaluate(() => {
      const b = (window as any).__foldtality_game.boss;
      const shot = (folds: number, focusPerfect: boolean) => ({
        baseDamage: 2, folds, focusPerfect, impactPos: b.boss.mesh.position.clone(), velocity: b.boss.mesh.position.clone(),
      });
      const out: any = { hp0: b.hp, phase0: b.phase };
      out.weak = b.resolveHit(shot(2, false));
      out.strong = b.resolveHit(shot(5, false));
      out.focus = b.resolveHit(shot(1, true));
      b.boss.health = 7;
      b.syncPhase();
      out.phase2 = b.phase;
      out.crit = b.resolveHit(shot(2, true));
      b.boss.health = 3;
      b.syncPhase();
      out.phase3 = b.phase;
      return out;
    });
    expect(r.hp0).toBe(12);
    expect(r.phase0).toBe(1);
    expect(r.weak.blocked).toBe(true);
    expect(r.weak.damage).toBe(0);
    expect(r.strong.blocked).toBe(false);
    expect(r.strong.damage).toBe(2);
    expect(r.focus.blocked).toBe(false);
    expect(r.phase2).toBe(2);
    expect(r.crit.weakSpot).toBe(true);
    expect(r.crit.damage).toBe(4);
    expect(r.phase3).toBe(3);
  });

  test('restarting during the boss finale drops the pending victory (no stale level timers)', async ({ page }) => {
    test.setTimeout(90_000);
    await start(page);
    // Defeat the boss deterministically, end the flight, then restart before the finale timer fires.
    const killBoss = () => page.evaluate(() => {
      const w = window as any;
      const g = w.__foldtality_game;
      w.__events = [];
      if (!w.__eventsHooked) {
        const prev = g.onEvent;
        g.onEvent = (e: any) => { w.__events.push(e.type); prev?.(e); };
        w.__eventsHooked = true;
      }
      g.boss.boss.health = 1;
      g.boss.syncPhase();
      g.enterAimingMode();
      g.launchPaper(true);
      g.lastShotPerfect = true;
      g.encounter.onBossHit(g.boss.boss);
      g.fastResetFlight();
      return { met: g.levelObjectiveMet, ended: g.levelEnded, pending: g.clock.pending };
    });
    const progress3 = () => page.evaluate(() => (window as any).__foldtality_progress.loadProgress()['one-more-thing']);

    await page.evaluate(() => {
      const w = window as any;
      w.__foldtality_progress.resetProgress();
      w.__foldtality_progress.unlockAll();
      w.__foldtality_game.startCampaignLevel('one-more-thing');
    });
    const killed = await killBoss();
    expect(killed.met).toBe(true);
    expect(killed.ended).toBe(true); // completeLevel is now scheduled
    expect(killed.pending).toBeGreaterThan(0);

    await page.evaluate(() => (window as any).__foldtality_game.retryCurrentLevel());
    expect(await page.evaluate(() => (window as any).__foldtality_game.clock.pending)).toBe(0);
    await page.waitForTimeout(6500); // longer than the 4.8 s finale delay
    expect(await page.evaluate(() => (window as any).__events)).not.toContain('level-complete');
    expect((await progress3()).stars).toBe(0);

    // Control: without a restart the same sequence does complete the level.
    await killBoss();
    await expect.poll(() => page.evaluate(() => (window as any).__events), { timeout: 15_000 }).toContain('level-complete');
    expect((await progress3()).stars).toBeGreaterThan(0);
  });
});
