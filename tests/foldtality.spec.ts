import { test, expect, type Page } from '@playwright/test';

const game = (page: Page) => page.evaluate(() => !!(window as any).__foldtality_game);

async function start(page: Page) {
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

  test('mouse drag does not free-aim (pitch/yaw unchanged)', async ({ page }) => {
    await start(page);
    const before = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      if (g.phase !== 'aiming') g.enterAimingMode();
      // Isolate mouse input from the iAim tracking loop, which re-acquires targets every frame.
      g.autoAim = false;
      g.targetedBird = null;
      g.currentTarget = null;
      return { pitch: g.pitchDeg, yaw: g.yawDeg, phase: g.phase };
    });
    expect(before.phase).toBe('aiming');

    await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      g.targetedBird = null;
      g.currentTarget = null;
      const fire = (type: string, x: number, y: number) =>
        window.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }));
      fire('mousedown', 300, 300);
      for (let i = 0; i <= 10; i++) fire('mousemove', 300 + i * 60, 300 - i * 15);
      fire('mouseup', 200, 600);
    });
    const after = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      return { pitch: g.pitchDeg, yaw: g.yawDeg };
    });
    expect(after).toEqual({ pitch: before.pitch, yaw: before.yaw });
  });

  test('mouse press does not start a focus charge (touch-only; Space focuses)', async ({ page }) => {
    await start(page);
    await page.evaluate(() => (window as any).__foldtality_game.enterAimingMode());
    await page.locator('#game-canvas').dispatchEvent('pointerdown', {
      button: 0, pointerType: 'mouse', clientX: 400, clientY: 300,
    });
    await page.waitForTimeout(50);
    expect(await page.evaluate(() => (window as any).__foldtality_game.isCharging)).toBe(false);
    await expect(page.locator('#slingshot-drag-indicator')).toHaveClass(/hidden/);
  });

  test('trajectory line and beads stay hidden (arcade style)', async ({ page }) => {
    await start(page);
    await page.evaluate(() => (window as any).__foldtality_game.enterAimingMode());
    await page.waitForTimeout(150);
    const vis = await page.evaluate(() => {
      const p = (window as any).__foldtality_game.paper;
      return { line: p.trajectoryLine.visible, beads: p.trajectoryBeads.visible };
    });
    expect(vis).toEqual({ line: false, beads: false });
  });

  test('level select shows exactly the 3 campaign levels', async ({ page }) => {
    await start(page);
    await page.locator('#mode-indicator-btn').click();
    await expect(page.locator('#level-select-modal')).not.toHaveClass(/hidden/);
    const cards = page.locator('#level-cards-grid .level-card');
    await expect(cards).toHaveCount(3);
    await expect(cards.nth(0)).toContainText('Backyard Blitz');
    await expect(cards.nth(1)).toContainText('Skyline Express');
    await expect(cards.nth(2)).toContainText('One More Thing');
  });

  test('pressing F twice creases and folds the sheet', async ({ page }) => {
    await start(page);
    const folds = page.locator('#tower-folds-val');
    await expect(folds).toHaveText('0');
    await page.keyboard.press('KeyF'); // start crease
    await page.waitForTimeout(150);
    await page.keyboard.press('KeyF'); // commit crease
    await expect(folds).toHaveText('1', { timeout: 3000 });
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

  test('iPhone Duo boss: shield blocks weak shots, phases advance with HP', async ({ page }) => {
    await start(page);
    await page.evaluate(() => {
      (window as any).__foldtality_progress.unlockAll();
      (window as any).__foldtality_game.startCampaignLevel(3);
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
    const progress3 = () => page.evaluate(() => (window as any).__foldtality_progress.loadProgress()[3]);

    await page.evaluate(() => {
      const w = window as any;
      w.__foldtality_progress.resetProgress();
      w.__foldtality_progress.unlockAll();
      w.__foldtality_game.startCampaignLevel(3);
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
