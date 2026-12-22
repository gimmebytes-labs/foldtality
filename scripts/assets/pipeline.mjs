#!/usr/bin/env node
// Foldtality asset pipeline: bpy model/finish -> gltf-transform optimize (Draco + WebP) -> validate.
//
//   node scripts/assets/pipeline.mjs build [name ...]       authored hero assets (manifest.json)
//   node scripts/assets/pipeline.mjs import <in.glb> --name <name> [--height <m>] [--budget <tris>] [--keep-nodes]
//                                                           Image->3D / third-party GLB through the same finish
//   node scripts/assets/pipeline.mjs preview [name ...]     EEVEE preview renders of the optimised GLBs
//
// Env: BLENDER=<path to blender binary> (default: `blender` on PATH, then ~/Applications/Blender.app).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const OUT_DIR = join(ROOT, 'public/assets');
const BUILD = join(HERE, '.build');
const GLTF_TRANSFORM = ['--yes', '@gltf-transform/cli@4.5.1'];
const manifest = JSON.parse(readFileSync(join(HERE, 'manifest.json'), 'utf8'));

function blenderBin() {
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
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  if (r.status !== 0) {
    console.error(out);
    throw new Error(`${basename(cmd)} ${args.slice(0, 4).join(' ')} … exited with ${r.status}`);
  }
  if (!quiet) process.stdout.write(out);
  else if (filter) out.split('\n').filter(filter).forEach((l) => console.log(`  ${l.trim()}`));
  return out;
}

const blender = (script, args) =>
  run(blenderBin(), ['-b', '--factory-startup', '--python', join(HERE, script), '--', ...args],
    { filter: (l) => /\[ftasset\]|\[preview\] WARN|Traceback|Error/.test(l) });

const npx = (args, opts) => run('npx', [...GLTF_TRANSFORM, ...args], opts);

/** Errors (severity 0) reported by the Khronos validator. */
function validate(file) {
  const csv = npx(['validate', file, '--format', 'csv']);
  const rows = csv.split('\n').slice(1).filter(Boolean).map((l) => l.split(','));
  return rows.filter((r) => r[2] === '0').map((r) => `${r[0]} ${r[3] ?? ''}`.trim());
}

function optimize(raw, out, flags) {
  mkdirSync(dirname(out), { recursive: true });
  npx(['optimize', raw, out, ...flags]);
  const errors = [...validate(raw).map((e) => `raw: ${e}`), ...validate(out).map((e) => `optimized: ${e}`)];
  if (errors.length) throw new Error(`glTF validation failed for ${basename(out)}:\n  ${errors.join('\n  ')}`);
}

const kb = (f) => `${(statSync(f).size / 1024).toFixed(1)} KB`;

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

function importAsset(argv) {
  const input = argv[0];
  const opt = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
  const name = opt('name');
  if (!input || !name) throw new Error('usage: import <in.glb> --name <name> [--height m] [--budget tris] [--keep-nodes]');
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error('--name must be snake_case [a-z0-9_]');
  const raw = join(BUILD, 'raw', `${name}.glb`);
  const report = join(BUILD, 'report', `${name}.json`);
  const out = join(OUT_DIR, `${name}.glb`);
  const args = ['--in', resolve(input), '--name', name, '--out', raw, '--report', report,
    '--budget', opt('budget') ?? '15000'];
  if (opt('height')) args.push('--height', opt('height'));
  console.log(`▸ import ${relative(ROOT, resolve(input))} → ${name}`);
  blender('finish_import.py', args);
  const flags = [...manifest.optimize.import];
  if (argv.includes('--keep-nodes')) flags.push('--flatten', 'false', '--join', 'false');
  optimize(raw, out, flags);
  console.log(`  ${relative(ROOT, out)}: ${kb(out)} (raw ${kb(raw)}), report ${relative(ROOT, report)}`);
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

const [cmd, ...rest] = process.argv.slice(2);
try {
  if (cmd === 'build') build(rest);
  else if (cmd === 'import') importAsset(rest);
  else if (cmd === 'preview') preview(rest);
  else {
    console.log('usage: pipeline.mjs build [name…] | import <in.glb> --name <n> [--height m] [--budget tris] [--keep-nodes] | preview [name…]');
    process.exit(cmd ? 1 : 0);
  }
} catch (e) {
  console.error(`✖ ${e.message}`);
  process.exit(1);
}
