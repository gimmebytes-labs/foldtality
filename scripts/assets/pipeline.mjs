#!/usr/bin/env node
// Foldtality asset pipeline: bpy model/finish -> gltf-transform optimize (Draco + WebP) -> validate.
//
//   node scripts/assets/pipeline.mjs build [name ...]       authored hero assets (manifest.json)
//   node scripts/assets/pipeline.mjs import <in.glb|obj> --name <name> [--height <m> | --fit height|max --size <m>]
//        [--budget <tris>] [--texture <px>] [--long-axis x|y] [--yaw <deg>] [--split-lid] [--keep-nodes] [--out <glb>]
//                                                           Image->3D / third-party GLB through the import finish
//   node scripts/assets/pipeline.mjs preview [name ...]     EEVEE preview renders of the optimised GLBs
//
// Env: BLENDER=<path to blender binary> (default: `blender` on PATH, then ~/Applications/Blender.app).
//
// This file is the only place that drives Blender and gltf-transform. fal-props.mjs imports
// finishImport()/blender() from here, so fal.ai props and manual imports share one finish.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const OUT_DIR = join(ROOT, 'public/assets');
const BUILD = join(HERE, '.build');
const GLTF_TRANSFORM = ['--yes', '@gltf-transform/cli@4.5.1'];
const manifest = JSON.parse(readFileSync(join(HERE, 'manifest.json'), 'utf8'));

export function blenderBin() {
  if (process.env.BLENDER) return process.env.BLENDER;
  const onPath = spawnSync('which', ['blender'], { encoding: 'utf8' });
  if (onPath.status === 0) return onPath.stdout.trim();
  for (const p of [join(homedir(), 'Applications/Blender.app/Contents/MacOS/Blender'),
    '/Applications/Blender.app/Contents/MacOS/Blender']) {
    if (existsSync(p)) return p;
  }
  throw new Error('Blender not found. Install it (brew install --cask blender) or set BLENDER=/path/to/blender');
}

function run(cmd, args, { quiet = true, filter } = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  if (r.status !== 0) {
    console.error(out.slice(-8000));
    throw new Error(`${basename(cmd)} ${args.slice(0, 4).join(' ')} … exited with ${r.status}`);
  }
  if (!quiet) process.stdout.write(out);
  else if (filter) out.split('\n').filter(filter).forEach((l) => console.log(`  ${l.trim()}`));
  return out;
}

/** Run a bpy script from scripts/assets headless. A Python exception fails the build (exit 3). */
export const blender = (script, args) =>
  run(blenderBin(), ['-b', '--factory-startup', '--python-exit-code', '3', '--python', join(HERE, script), '--', ...args],
    { filter: (l) => /\[ftasset\]|\[finish\]|\[fal-props\]|\[preview\] WARN|Traceback|Error/.test(l) });

const npx = (args, opts) => run('npx', [...GLTF_TRANSFORM, ...args], opts);

/** Errors (severity 0) reported by the Khronos validator. */
export function validate(file) {
  const csv = npx(['validate', file, '--format', 'csv']);
  const rows = csv.split('\n').slice(1).filter(Boolean).map((l) => l.split(','));
  return rows.filter((r) => r[2] === '0').map((r) => `${r[0]} ${r[3] ?? ''}`.trim());
}

export function optimize(raw, out, flags) {
  mkdirSync(dirname(out), { recursive: true });
  npx(['optimize', raw, out, ...flags]);
  const errors = [...validate(raw).map((e) => `raw: ${e}`), ...validate(out).map((e) => `optimized: ${e}`)];
  if (errors.length) throw new Error(`glTF validation failed for ${basename(out)}:\n  ${errors.join('\n  ')}`);
}

export const kb = (f) => `${(statSync(f).size / 1024).toFixed(1)} KB`;

function build(names) {
  const assets = manifest.assets.filter((a) => a.script && (!names.length || names.includes(a.name)));
  if (!assets.length) throw new Error(`no buildable assets match: ${names.join(', ')}`);
  const summary = [];
  for (const a of assets) {
    console.log(`▸ ${a.name}`);
    const raw = join(BUILD, 'raw', `${a.name}.glb`);
    const report = join(BUILD, 'report', `${a.name}.json`);
    const out = join(OUT_DIR, `${a.name}.glb`);
    blender(a.script, ['--out', raw, '--report', report, '--budget', String(a.budget ?? 0)]);
    optimize(raw, out, manifest.optimize.authored);
    const r = JSON.parse(readFileSync(report, 'utf8'));
    summary.push({ asset: a.name, tris: `${r.tris}/${a.budget}`, hardEdges: r.hard_edges,
      meshes: r.nodes.length, heightM: r.dimensions_m.z_height, raw: kb(raw), glb: kb(out),
      warnings: r.warnings.length });
  }
  console.table(summary);
  writeFileSync(join(BUILD, 'summary.json'), JSON.stringify(summary, null, 2));
}

/**
 * Import finish (finish_import.py) -> optimize -> validate. Shared by `import` and fal-props.mjs.
 * Returns the finish report ({ name, raw_tris, tris, nodes, dimensions_m, materials }).
 */
export function finishImport({ input, name, out = join(OUT_DIR, `${name}.glb`), raw = join(BUILD, 'raw', `${name}.glb`),
  report = join(BUILD, 'report', `${name}.json`), fit = 'height', size, budget = 15000, texture = 1024,
  roughness = [0.78, 0.85], metallic = 0, longAxis = 'none', yaw = 0, splitLid = false, keepNodes = false }) {
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error('name must be snake_case [a-z0-9_]');
  const args = ['--in', resolve(input), '--out', raw, '--report', report, '--name', name, '--fit', fit,
    '--budget', String(budget), '--texture', String(texture), '--roughness-min', String(roughness[0]),
    '--roughness-max', String(roughness[1]), '--metallic', String(metallic), '--long-axis', longAxis, '--yaw', String(yaw)];
  if (size) args.push('--size', String(size));
  if (splitLid) args.push('--split-lid');
  if (keepNodes) args.push('--keep-nodes');
  blender('finish_import.py', args);
  const flags = [...manifest.optimize.import, '--texture-size', String(texture)];
  if (splitLid || keepNodes) flags.push('--flatten', 'false', '--join', 'false');
  optimize(raw, out, flags);
  return JSON.parse(readFileSync(report, 'utf8'));
}

function importAsset(argv) {
  const input = argv[0];
  const opt = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
  const name = opt('name');
  if (!input || !name) throw new Error('usage: import <in.glb> --name <name> [--height m | --fit height|max --size m] [--budget tris] [--keep-nodes]');
  const height = opt('height');
  const out = opt('out') ? resolve(opt('out')) : undefined;
  console.log(`▸ import ${relative(ROOT, resolve(input))} → ${name}`);
  const r = finishImport({ input, name, out, fit: height ? 'height' : (opt('fit') ?? 'height'), size: height ?? opt('size'),
    budget: Number(opt('budget') ?? 15000), texture: Number(opt('texture') ?? 1024), longAxis: opt('long-axis') ?? 'none',
    yaw: Number(opt('yaw') ?? 0), splitLid: argv.includes('--split-lid'), keepNodes: argv.includes('--keep-nodes') });
  const glb = out ?? join(OUT_DIR, `${name}.glb`);
  console.log(`  ${relative(ROOT, glb)}: ${kb(glb)}, ${r.raw_tris} → ${r.tris} tris, nodes ${r.nodes.join(', ')}, `
    + `${r.dimensions_m.x}×${r.dimensions_m.y}×${r.dimensions_m.z} m (w×h×d)`);
}

function preview(names) {
  const items = manifest.assets.filter((a) => a.preview && (!names.length || names.includes(a.name) || names.includes(a.previewOf)));
  for (const a of items) {
    const src = join(OUT_DIR, `${a.previewOf ?? a.name}.glb`);
    if (!existsSync(src)) throw new Error(`${relative(ROOT, src)} missing, run build first`);
    const out = join(BUILD, 'preview', `${a.name}.png`);
    const p = a.preview;
    console.log(`▸ preview ${a.name}`);
    blender('render_preview.py', ['--in', src, '--out', out, '--yaw', String(p.yaw ?? -32),
      '--pitch', String(p.pitch ?? 20), '--zoom', String(p.zoom ?? 1), '--pose', JSON.stringify(p.pose ?? {})]);
    console.log(`  ${relative(ROOT, out)}`);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
const [cmd, ...rest] = isMain ? process.argv.slice(2) : [null];
if (isMain) try {
  if (cmd === 'build') build(rest);
  else if (cmd === 'import') importAsset(rest);
  else if (cmd === 'preview') preview(rest);
  else {
    console.log('usage: pipeline.mjs build [name…] | import <in.glb> --name <n> [--height m] [--budget tris] [--split-lid|--keep-nodes] … (see header) | preview [name…]');
    process.exit(cmd ? 1 : 0);
  }
} catch (e) {
  console.error(`✖ ${e.message}`);
  process.exit(1);
}
