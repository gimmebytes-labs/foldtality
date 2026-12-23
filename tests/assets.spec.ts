import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const allProps = JSON.parse(readFileSync(new URL('../public/assets/props/props.json', import.meta.url), 'utf8')).props as Record<string, { file: string; group: string }>;
/** Props for the upcoming worlds (GIMME-97) are not placed in any level yet; they get their own test below. */
const NEW_WORLD_GROUPS = ['terminal1', 'hype_lab', 'the_cloud'];
const props = Object.fromEntries(Object.entries(allProps).filter(([, p]) => !NEW_WORLD_GROUPS.includes(p.group)));
const newWorldProps = Object.entries(allProps).filter(([, p]) => NEW_WORLD_GROUPS.includes(p.group));
const HARD_SURFACE = ['iphone_duo', 'apple_park_ring', 'keynote_stage', 'skyline_kit', 'folding_table'].map((n) => `/assets/${n}.glb`);
const ALL_ASSETS = [...HARD_SURFACE, ...Object.values(props).map((p) => p.file)];

/** Animation / screen nodes the world set pieces must keep through gltf-transform optimize. */
const WORLD_NODES: Record<string, string[]> = {
  t1_gate_facade: ['gate_glass', 'gate_sign', 'jet_bridge'],
  t1_control_tower: ['tower_radar', 'tower_beacon', 'tower_glass'],
  t1_deck_railing: ['railing_segment', 'railing_end_post', 'deck_viewer_head'],
  t1_runway_lights: ['edge_light_lamp', 'taxi_light_lamp', 'approach_bar_lamps', 'papi_unit_lamps', 'runway_sign_face'],
  t1_suitcase_kit: ['suitcase_0', 'suitcase_1', 'suitcase_2', 'suitcase_3'],
  t1_pushback_tug: ['tug_body', 'tug_beacon', 'tug_wheel_0', 'tug_wheel_3'],
  hl_office_shell: ['office_floor', 'office_glass_wall', 'office_glass_door', 'office_ceiling_lights'],
  hl_desk_kit: ['workstation', 'monitor_screen_0', 'monitor_screen_1', 'chair'],
  hl_whiteboard: ['whiteboard_surface', 'whiteboard_headline'],
  hl_holo_projector: ['holo_emitter', 'holo_beam', 'holo_anchor'],
  cl_server_rack: ['rack_leds_teal', 'rack_leds_amber', 'rack_leds_coral', 'rack_door'],
  cl_cooling_pod: ['cooling_fan', 'cooling_glow'],
  cl_cloud_island: ['island_deck', 'island_cloud', 'island_deck_lights']
};
const LEVEL_IDS = ['backyard-blitz', 'terminal-one', 'skyline-express', 'one-more-thing'];

/** Collects page errors, console errors and failed requests (404s etc.). */
function watch(page: Page) {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`http ${r.status()}: ${r.url()}`); });
  page.on('requestfailed', (r) => problems.push(`failed: ${r.url()}`));
  return problems;
}

async function start(page: Page) {
  // Level intro flyovers (GIMME-95) are covered in cinematic.spec.ts; mark them seen here.
  await page.addInitScript(() => {
    try { localStorage.setItem('foldtality_intro_seen_v1', JSON.stringify(['backyard-blitz', 'terminal-one', 'skyline-express', 'one-more-thing'])); } catch { /* storage blocked */ }
  });
  await page.goto('/');
  await page.locator('#intro-start-btn').click();
  await expect.poll(() => page.evaluate(() => !!(window as any).__foldtality_game)).toBe(true);
}

const settle = (page: Page) => page.evaluate(async () => {
  const a = (window as any).__foldtality_assets;
  await a.settled();
  return a.report() as Record<string, string>;
});

test.describe('Foldtality - 3D assets (Draco GLBs) & soft horizon', () => {
  test('all 25 GLBs load via DRACOLoader in all 3 levels without 404s or console errors', async ({ page }) => {
    test.setTimeout(150_000);
    expect(ALL_ASSETS).toHaveLength(25);
    const problems = watch(page);
    await start(page);
    for (const level of LEVEL_IDS) {
      if (level !== LEVEL_IDS[0]) {
        await page.evaluate((l) => {
          (window as any).__foldtality_progress.unlockAll();
          (window as any).__foldtality_game.startCampaignLevel(l);
        }, level);
      }
      const report = await settle(page);
      expect(Object.entries(report).filter(([, s]) => s !== 'loaded')).toEqual([]);
      await page.waitForTimeout(300);
    }
    const report = await settle(page);
    const loaded = Object.keys(report).map((u) => new URL(u, 'http://x').pathname);
    for (const asset of ALL_ASSETS) expect(loaded, asset).toContain(asset);
    expect(problems).toEqual([]);
  });

  test('new-world set pieces and props (Terminal 1, Hype Lab, The Cloud) load via the asset loader with their nodes', async ({ page }) => {
    test.setTimeout(120_000);
    const problems = watch(page);
    await start(page);
    const r = await page.evaluate(async (propFiles) => {
      const loader = (window as any).__foldtality_assets;
      const worldUrls = Object.values(loader.assets.worlds).flatMap((w: any) => Object.values(w)) as string[];
      const propUrls = propFiles.map((f) => (Object.values(loader.assets.props) as string[]).find((u) => u.endsWith(f)) ?? `missing:${f}`);
      const out: Record<string, { names: string[]; meshes: number }> = {};
      for (const url of [...worldUrls, ...propUrls]) {
        const model = await loader.load(url);
        const names: string[] = [];
        let meshes = 0;
        model.traverse((o: any) => { names.push(o.name); if (o.isMesh) meshes++; });
        out[url.split('/').pop()!.replace('.glb', '')] = { names, meshes };
      }
      return out;
    }, newWorldProps.map(([, p]) => p.file));
    for (const [asset, nodes] of Object.entries(WORLD_NODES)) {
      expect(r[asset], asset).toBeTruthy();
      for (const n of nodes) expect(r[asset].names, `${asset} > ${n}`).toContain(n);
    }
    expect(newWorldProps).toHaveLength(9);
    for (const [name] of newWorldProps) {
      expect(r[name], name).toBeTruthy();
      expect(r[name].meshes, name).toBeGreaterThan(0);
    }
    expect(problems).toEqual([]);
  });

  test('iPhone Duo GLB: hinge halves drive the fold, phase parts follow the boss phases', async ({ page }) => {
    await start(page);
    await page.evaluate(() => {
      (window as any).__foldtality_progress.unlockAll();
      (window as any).__foldtality_game.startCampaignLevel('one-more-thing');
    });
    await settle(page);
    const r = await page.evaluate(() => {
      const b = (window as any).__foldtality_game.boss;
      const m = b.boss.iphoneDuoModel;
      const names: string[] = [];
      m.rootGroup.traverse((o: any) => names.push(o.name));
      const out: any = {
        loaded: m.glbLoaded,
        names,
        p1: { shield: m.shield.visible, ring: m.weakRing.visible, fins: m.heatFins.visible },
        foldBefore: m.leftHalf.rotation.y
      };
      b.boss.health = 7; b.syncPhase();
      out.p2 = { shield: m.shield.visible, ring: m.weakRing.visible, fins: m.heatFins.visible, target: m.targetFoldAngle };
      b.boss.health = 3; b.syncPhase();
      out.p3 = { shield: m.shield.visible, ring: m.weakRing.visible, fins: m.heatFins.visible };
      for (let i = 0; i < 120; i++) m.update(1 / 30);
      out.foldAfter = m.leftHalf.rotation.y;
      return out;
    });
    expect(r.loaded).toBe(true);
    for (const n of ['half_left_body', 'half_right_body', 'hinge_core', 'phase3_heat_fins', 'phase2_weak_spot_ring', 'screen_left', 'screen_right']) {
      expect(r.names).toContain(n);
    }
    expect(r.p1).toEqual({ shield: true, ring: false, fins: false });
    expect(r.p2).toMatchObject({ shield: false, ring: true, fins: false, target: 0 });
    expect(r.p3).toEqual({ shield: false, ring: true, fins: true });
    expect(r.foldBefore).toBeGreaterThan(1);
    // GIMME-99: stage 3 (sandblaster) jams the hinge half open (HINGE_JAM_ANGLE = 0.72).
    expect(r.foldAfter).toBeGreaterThan(0.6);
    expect(r.foldAfter).toBeLessThan(0.85);
  });

  test('garden: kettle grill lid opens on its hinge, sheep faints onto its side', async ({ page }) => {
    await start(page);
    await settle(page);
    const r = await page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      const garden = g.environment.garden;
      const lid = g.scene.getObjectByName('kettle_grill_lid_hinge');
      const out: any = { hinge: !!lid, lidChild: lid?.children[0]?.name };
      garden.hitGrill();
      for (let i = 0; i < 20; i++) garden.update(1 / 30);
      out.lidOpen = lid.rotation.x;
      garden.triggerFaintingSheep();
      for (let i = 0; i < 12; i++) garden.update(1 / 30);
      const sheep = garden.sheepFlock[0];
      out.sheep = { state: sheep.state, roll: sheep.body.rotation.z, y: sheep.body.position.y, glb: sheep.body.children.length };
      return out;
    });
    expect(r.hinge).toBe(true);
    expect(r.lidChild).toBe('kettle_grill_lid');
    expect(r.lidOpen).toBeLessThan(-0.8);
    expect(r.sheep.state).toBe('down');
    expect(r.sheep.roll).toBeCloseTo(Math.PI / 2, 2);
    // Lying on its side: body centre at half the sheep's width, i.e. resting on the grass.
    expect(r.sheep.y).toBeCloseTo(0.43, 1);
    expect(r.sheep.glb).toBe(1);
  });

  test('every level has a soft layered horizon with mist', async ({ page }) => {
    await start(page);
    const count = async () => page.evaluate(() => {
      const g = (window as any).__foldtality_game;
      let layers = 0;
      let mist = 0;
      g.scene.traverse((o: any) => {
        if (!o.userData?.horizon) return;
        let v = true;
        for (let p = o; p; p = p.parent) v = v && p.visible;
        if (!v) return;
        if (o.name.startsWith('horizon_layer')) layers++;
        if (o.name.startsWith('horizon_mist')) mist++;
      });
      return { layers, mist };
    });
    for (const level of LEVEL_IDS) {
      if (level !== LEVEL_IDS[0]) {
        await page.evaluate((l) => {
          (window as any).__foldtality_progress.unlockAll();
          (window as any).__foldtality_game.startCampaignLevel(l);
        }, level);
      }
      const c = await count();
      expect(c.layers, `level ${level}`).toBeGreaterThanOrEqual(2);
      expect(c.mist, `level ${level}`).toBeGreaterThanOrEqual(2);
    }
  });
});
