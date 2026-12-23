import { test, expect, type Page } from '@playwright/test';
import { statSync } from 'node:fs';

// GIMME-110: credits soundtrack files + CreditsMusic player (preload, fades, mute, autoplay block).
// Runs on a blank same-origin page and imports the modules straight from the Vite dev server,
// so the game itself does not boot.

const MODULE = '/src/audio/creditsMusic.ts';
const SOUND = '/src/sound.ts';

async function blankPage(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/__credits-music-test', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>credits</title><body></body>' }));
  await page.goto('/__credits-music-test');
  await page.evaluate(() => {
    (window as any).__unhandled = [];
    window.addEventListener('unhandledrejection', (e) => (window as any).__unhandled.push(String(e.reason)));
  });
  // A click gives the page user activation, so Chromium allows play() with sound.
  await page.mouse.click(5, 5);
  return errors;
}

test.describe('Credits music', () => {
  test.describe.configure({ timeout: 60_000 });

  test('ships OGG/Opus + MP3, 55-60 s, together at most 2.5 MB', async ({ page }) => {
    const ogg = statSync('public/audio/credits-theme.ogg').size;
    const mp3 = statSync('public/audio/credits-theme.mp3').size;
    expect(ogg + mp3).toBeLessThanOrEqual(2.5 * 1024 * 1024);
    expect(ogg).toBeGreaterThan(600 * 1024);

    await blankPage(page);
    const durations = await page.evaluate(async () => {
      const probe = (src: string) => new Promise<number>((resolve, reject) => {
        const a = new Audio();
        a.preload = 'metadata';
        a.onloadedmetadata = () => resolve(a.duration);
        a.onerror = () => reject(new Error(`cannot load ${src}`));
        a.src = src;
      });
      return { ogg: await probe('/audio/credits-theme.ogg'), mp3: await probe('/audio/credits-theme.mp3') };
    });
    for (const d of [durations.ogg, durations.mp3]) {
      expect(d).toBeGreaterThanOrEqual(55);
      expect(d).toBeLessThanOrEqual(60);
    }
  });

  test('preload, play with fade-in, stop with fade-out', async ({ page }) => {
    const errors = await blankPage(page);
    await page.evaluate(async (mod) => {
      const { CreditsMusic } = await import(mod);
      (window as any).__music = new CreditsMusic({ volume: 0.7, fadeInMs: 400, fadeOutMs: 300 });
    }, MODULE);

    expect(await page.evaluate(() => (window as any).__music.preload())).toBe(true);
    expect(await page.evaluate(() => (window as any).__music.state)).toBe('ready');
    expect(await page.evaluate(() => (window as any).__music.src)).toMatch(/credits-theme\.(ogg|mp3)$/);

    expect(await page.evaluate(() => (window as any).__music.play())).toBe(true);
    // Fade-in starts at 0 and climbs to the target volume.
    const early = await page.evaluate(() => (window as any).__music.volume as number);
    expect(early).toBeLessThan(0.7);
    await expect.poll(() => page.evaluate(() => (window as any).__music.volume as number)).toBeCloseTo(0.7, 2);
    const t0 = await page.evaluate(() => (window as any).__music.currentTime as number);
    await expect.poll(() => page.evaluate(() => (window as any).__music.currentTime as number)).toBeGreaterThan(t0 + 0.2);
    expect(await page.evaluate(() => (window as any).__music.state)).toBe('playing');

    // Fade-out: halfway through the volume is between 0 and the target, then the element pauses.
    const stopped = page.evaluate(() => (window as any).__music.stop());
    await page.waitForTimeout(120);
    const mid = await page.evaluate(() => (window as any).__music.volume as number);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(0.7);
    await stopped;
    const after = await page.evaluate(() => {
      const m = (window as any).__music;
      return { state: m.state, volume: m.volume, paused: (m as any).audio.paused };
    });
    expect(after).toEqual({ state: 'ready', volume: 0, paused: true });

    // Restart from the top works after a stop.
    expect(await page.evaluate(() => (window as any).__music.play({ fadeInMs: 0 }))).toBe(true);
    expect(await page.evaluate(() => (window as any).__music.currentTime as number)).toBeLessThan(1);
    await page.evaluate(() => (window as any).__music.stop({ fadeOutMs: 0 }));
    expect(await page.evaluate(() => (window as any).__music.state)).toBe('ready');

    expect(errors).toEqual([]);
    expect(await page.evaluate(() => (window as any).__unhandled)).toEqual([]);
  });

  test('follows the game sound toggle, also while playing', async ({ page }) => {
    await blankPage(page);
    await page.evaluate(async ([mod, snd]) => {
      const { CreditsMusic } = await import(mod);
      const { sound } = await import(snd);
      (window as any).__sound = sound;
      sound.enabled = false;
      (window as any).__music = new CreditsMusic({ fadeInMs: 0 });
    }, [MODULE, SOUND]);

    expect(await page.evaluate(() => (window as any).__music.play())).toBe(true);
    expect(await page.evaluate(() => (window as any).__music.muted)).toBe(true);

    // Toggling the game sound reaches the running track without any extra call.
    await page.evaluate(() => { (window as any).__sound.enabled = true; });
    await expect.poll(() => page.evaluate(() => (window as any).__music.muted)).toBe(false);
    await page.evaluate(() => { (window as any).__sound.enabled = false; });
    await expect.poll(() => page.evaluate(() => (window as any).__music.muted)).toBe(true);

    await page.evaluate(() => (window as any).__music.dispose());
    expect(await page.evaluate(() => (window as any).__music.state)).toBe('idle');
  });

  test('blocked autoplay resolves false, never rejects, and retries on the next gesture', async ({ page }) => {
    const errors = await blankPage(page);
    await page.evaluate(async (mod) => {
      const realPlay = HTMLMediaElement.prototype.play;
      (window as any).__blockPlay = true;
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
        if ((window as any).__blockPlay) return Promise.reject(new DOMException('play() requires a user gesture', 'NotAllowedError'));
        return realPlay.call(this);
      };
      const { CreditsMusic } = await import(mod);
      (window as any).__music = new CreditsMusic({ fadeInMs: 0 });
    }, MODULE);

    expect(await page.evaluate(() => (window as any).__music.play())).toBe(false);
    expect(await page.evaluate(() => (window as any).__music.state)).toBe('blocked');

    await page.evaluate(() => { (window as any).__blockPlay = false; });
    await page.mouse.click(10, 10);
    await expect.poll(() => page.evaluate(() => (window as any).__music.state)).toBe('playing');

    // stop() while blocked must not leave a pending retry behind.
    await page.evaluate(async () => {
      const m = (window as any).__music;
      await m.stop({ fadeOutMs: 0 });
      (window as any).__blockPlay = true;
      await m.play();
      await m.stop();
      (window as any).__blockPlay = false;
    });
    await page.mouse.click(12, 12);
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => (window as any).__music.state)).toBe('ready');

    expect(errors).toEqual([]);
    expect(await page.evaluate(() => (window as any).__unhandled)).toEqual([]);
  });

  test('missing files end in state error without throwing', async ({ page }) => {
    const errors = await blankPage(page);
    const res = await page.evaluate(async (mod) => {
      const { CreditsMusic } = await import(mod);
      const m = new CreditsMusic({ sources: [{ src: '/audio/does-not-exist.ogg', type: 'audio/ogg; codecs=opus' }] });
      const played = await m.play();
      await m.stop();
      return { played, state: m.state };
    }, MODULE);
    expect(res).toEqual({ played: false, state: 'error' });
    expect(errors).toEqual([]);
    expect(await page.evaluate(() => (window as any).__unhandled)).toEqual([]);
  });
});
