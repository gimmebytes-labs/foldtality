import { test, expect, type Page } from '@playwright/test';

// GIMME-98: `?fast=1` drops shadows, IBL and post passes; everything else stays the same.

async function boot(page: Page, url: string) {
  await page.addInitScript(() => {
    try { localStorage.setItem('foldtality_intro_seen_v1', JSON.stringify(['backyard-blitz', 'terminal-one', 'skyline-express', 'one-more-thing'])); } catch { /* storage blocked */ }
  });
  await page.goto(url);
  await expect.poll(() => page.evaluate(() => !!(window as any).__foldtality_game), { timeout: 60_000 }).toBe(true);
  await page.locator('#intro-start-btn').click();
}

const renderState = (page: Page) => page.evaluate(() => {
  const g = (window as any).__foldtality_game;
  return {
    fast: g.fastRender as boolean,
    shadows: g.renderer.shadowMap.enabled as boolean,
    pixelRatio: g.renderer.getPixelRatio() as number,
    antialias: Boolean(g.renderer.getContextAttributes()?.antialias),
    postfx: g.postfx.enabled as boolean,
    ibl: g.scene.environment !== null,
    webgl2: g.renderer.capabilities.isWebGL2 as boolean,
    level: g.currentLevel?.id as string,
    phase: g.phase as string,
    hud: document.querySelector('#campaign-mission-name')?.textContent ?? ''
  };
});

test.describe('Foldtality - ?fast=1 render mode', () => {
  test.describe.configure({ timeout: 120_000 });

  test('?fast=1 turns off shadows, IBL, post passes and MSAA; game state is the same', async ({ page }) => {
    await boot(page, '/?fast=1');
    const r = await renderState(page);
    expect(r).toMatchObject({ fast: true, shadows: false, pixelRatio: 1, antialias: false, postfx: false, ibl: false });
    expect(r).toMatchObject({ level: 'backyard-blitz', phase: 'folding', hud: 'Level 1: Backyard Blitz' });
    // The frame loop keeps running on the plain renderer path.
    const frames = await page.evaluate(() => (window as any).__foldtality_game.renderer.info.render.frame as number);
    await expect.poll(() => page.evaluate(() => (window as any).__foldtality_game.renderer.info.render.frame as number)).toBeGreaterThan(frames);
  });

  test('without the flag the full render path stays on', async ({ page }) => {
    await boot(page, '/');
    const r = await renderState(page);
    expect(r.fast).toBe(false);
    expect(r.shadows).toBe(true);
    expect(r.antialias).toBe(true);
    expect(r.postfx).toBe(r.webgl2);
    expect(r).toMatchObject({ level: 'backyard-blitz', phase: 'folding', hud: 'Level 1: Backyard Blitz' });
  });
});
