#!/usr/bin/env node
// Far-LOD variants for props that only appear as distant set dressing (L1 suburb ring).
// public/assets/props/<name>.glb -> public/assets/props/<name>_far.glb
// weld -> simplify (meshopt) -> 512 px WebP textures -> Draco. No fal.ai calls, no cost.
// Usage: node scripts/assets/far-lod.mjs [name ...]
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROPS = join(ROOT, 'public', 'assets', 'props');
const TMP = join(ROOT, 'scripts', 'assets', '.fal-build', 'lod');
const GT = ['--yes', '@gltf-transform/cli@4.5.1'];

/** name -> [simplify ratio, max error]. Trees tolerate more error than facades. */
const TARGETS = {
  tree_round: [0.12, 0.03],
  tree_apple: [0.12, 0.03],
  tree_poplar: [0.3, 0.02],
  neighbor_cottage: [0.15, 0.015],
  suburb_townhouse: [0.2, 0.015]
};

const gt = (...args) => execFileSync('npx', [...GT, ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(TARGETS);
mkdirSync(TMP, { recursive: true });
for (const name of names) {
  const spec = TARGETS[name];
  if (!spec) throw new Error(`no far-LOD spec for ${name}`);
  const [ratio, error] = spec;
  const step = (s) => join(TMP, `${name}.${s}.glb`);
  gt('weld', join(PROPS, `${name}.glb`), step('w'));
  gt('simplify', step('w'), step('s'), '--ratio', String(ratio), '--error', String(error), '--lock-border', 'false');
  gt('resize', step('s'), step('r'), '--width', '512', '--height', '512');
  gt('webp', step('r'), step('p'));
  gt('draco', step('p'), join(PROPS, `${name}_far.glb`));
  console.log(`${name}_far.glb`);
}
