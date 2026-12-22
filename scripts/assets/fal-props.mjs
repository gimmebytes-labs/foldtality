#!/usr/bin/env node
// Foldtality organic props via fal.ai: concept image (one shared style prompt) -> Image->3D -> bpy finish
// -> gltf-transform optimize (Draco + WebP) -> public/assets/props/.
//
//   node scripts/assets/fal-props.mjs compare                 mini test: compare.props x compare.endpoints
//   node scripts/assets/fal-props.mjs generate [name…]        concept + 3D model with the chosen endpoint
//   node scripts/assets/fal-props.mjs finish [name…]          bpy cleanup + optimize into public/assets/props/
//   node scripts/assets/fal-props.mjs preview [name…]         EEVEE renders + contact sheet (.fal-build/preview/)
//   node scripts/assets/fal-props.mjs all                     generate + finish + preview
//   node scripts/assets/fal-props.mjs cost                    show the spend ledger
//
// Flags: --endpoint <key>  override manifest.endpoint   --force   re-run paid steps even if cached
//        --dry-run         print what would be billed     --budget <usd>  override manifest.budgetUSD
//
// Secrets: FAL_KEY from the environment, otherwise `op read "$FAL_OP_REF"` (1Password CLI).
// The key is only ever sent as an HTTP header; it is never logged or written to disk.
// Costs are list-price estimates (fal.ai pricing pages) tracked in fal-props.lock.json; every paid
// request is refused up front if it would push the ledger past the budget.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const OUT_DIR = join(ROOT, 'public/assets/props');
const BUILD = join(HERE, '.fal-build');
const LOCK = join(HERE, 'fal-props.lock.json');
const GLTF_TRANSFORM = ['--yes', '@gltf-transform/cli@4.5.1'];
const DEFAULT_OP_REF = 'op://Agents/Fal.AI API Key/Anmeldedaten';

const manifest = JSON.parse(readFileSync(join(HERE, 'fal-props.json'), 'utf8'));
const argv = process.argv.slice(2);
const flag = (k) => argv.includes(`--${k}`);
const opt = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
const positional = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && ['--endpoint', '--budget'].includes(argv[i - 1])));
const [cmd, ...names] = positional;
const BUDGET = Number(opt('budget') ?? manifest.budgetUSD);
const DRY = flag('dry-run');
const FORCE = flag('force');

// ---------------------------------------------------------------------------
// lock file / ledger
// ---------------------------------------------------------------------------

function loadLock() {
  if (!existsSync(LOCK)) return { spentUSD: 0, ledger: [], concepts: {}, models: {} };
  return JSON.parse(readFileSync(LOCK, 'utf8'));
}
const lock = loadLock();
const saveLock = () => writeFileSync(LOCK, `${JSON.stringify(lock, null, 2)}\n`);
let dryTotal = 0;

function charge(what, usd, requestId) {
  lock.spentUSD = Math.round((lock.spentUSD + usd) * 1000) / 1000;
  lock.ledger.push({ at: new Date().toISOString(), what, usd, requestId });
  saveLock();
}

function ensureBudget(what, usd) {
  const projected = lock.spentUSD + dryTotal + usd;
  if (projected > BUDGET + 1e-9) {
    throw new Error(`budget guard: ${what} ($${usd.toFixed(3)}) would raise spend to $${projected.toFixed(3)} > $${BUDGET}`);
  }
  if (DRY) { dryTotal += usd; console.log(`  [dry-run] would bill ~$${usd.toFixed(3)} for ${what} (projected $${projected.toFixed(3)})`); }
}

// ---------------------------------------------------------------------------
// fal.ai queue API
// ---------------------------------------------------------------------------

let falKey;
function key() {
  if (falKey) return falKey;
  if (process.env.FAL_KEY) return (falKey = process.env.FAL_KEY.trim());
  const ref = process.env.FAL_OP_REF || DEFAULT_OP_REF;
  const r = spawnSync('op', ['read', ref], { encoding: 'utf8' });
  if (r.status !== 0 || !r.stdout.trim()) {
    throw new Error(`FAL_KEY not set and \`op read\` failed (${(r.stderr || '').trim().split('\n')[0] || r.error?.message}). `
      + 'Sign in to 1Password CLI or export FAL_KEY.');
  }
  return (falKey = r.stdout.trim());
}

async function falRequest(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { Authorization: `Key ${key()}`, 'Content-Type': 'application/json', ...init.headers } });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 500) }; }
  return { ok: res.ok, status: res.status, body };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Submit to the fal queue and wait for the result. Charges the ledger once the request is accepted. */
async function falRun(endpoint, input, { what, usd }) {
  ensureBudget(what, usd);
  if (DRY) return null;
  const sub = await falRequest(`https://queue.fal.run/${endpoint}`, { method: 'POST', body: JSON.stringify(input) });
  if (!sub.ok) throw new Error(`${endpoint} submit failed (${sub.status}): ${JSON.stringify(sub.body).slice(0, 400)}`);
  const { request_id: id, status_url: statusUrl, response_url: responseUrl } = sub.body;
  console.log(`  ↳ ${endpoint} request ${id}`);
  const started = Date.now();
  for (;;) {
    await sleep(4000);
    const st = await falRequest(statusUrl);
    const s = st.body.status;
    if (s === 'COMPLETED') break;
    if (!st.ok && st.status !== 202) throw new Error(`${endpoint} status ${st.status}: ${JSON.stringify(st.body).slice(0, 300)}`);
    if (Date.now() - started > 20 * 60 * 1000) throw new Error(`${endpoint} request ${id} timed out (still ${s})`);
  }
  const out = await falRequest(responseUrl);
  // fal bills completed requests only; failed ones are not charged, but we stay conservative.
  charge(what, usd, id);
  if (!out.ok || out.body.detail) throw new Error(`${endpoint} result failed (${out.status}): ${JSON.stringify(out.body).slice(0, 400)}`);
  return { id, data: out.body, seconds: Math.round((Date.now() - started) / 1000) };
}

async function download(url, file) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download ${url} failed: ${res.status}`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

// ---------------------------------------------------------------------------
// pipeline steps
// ---------------------------------------------------------------------------

const propByName = new Map(manifest.props.map((p) => [p.name, p]));
function selectProps(list) {
  if (!list.length) return manifest.props;
  return list.map((n) => propByName.get(n) ?? (() => { throw new Error(`unknown prop '${n}'`); })());
}

const conceptPrompt = (p) => `${p.subject}. ${manifest.style}, ${p.framing ?? manifest.framing}`;
const seedFor = (name) => parseInt(createHash('sha256').update(name).digest('hex').slice(0, 6), 16);
const conceptFile = (name) => join(BUILD, 'concepts', `${name}.png`);
const rawModelFile = (ep, name) => join(BUILD, 'models', ep, `${name}.glb`);

async function concept(p) {
  const prompt = conceptPrompt(p);
  const hash = createHash('sha256').update(prompt).digest('hex').slice(0, 12);
  const prev = lock.concepts[p.name];
  if (!FORCE && prev?.promptHash === hash && existsSync(conceptFile(p.name))) return prev;
  const seed = FORCE && prev ? prev.seed + 1 : seedFor(p.name);
  console.log(`▸ concept ${p.name} (seed ${seed})`);
  const r = await falRun(manifest.concept.endpoint, { prompt, seed, ...manifest.concept.input },
    { what: `concept ${p.name}`, usd: manifest.conceptCostUSD });
  if (!r) return { url: `dry-run://${p.name}` };
  const url = r.data.images?.[0]?.url;
  if (!url) throw new Error(`concept ${p.name}: no image in response`);
  await download(url, conceptFile(p.name));
  lock.concepts[p.name] = { endpoint: manifest.concept.endpoint, seed, promptHash: hash, prompt, url, requestId: r.id };
  saveLock();
  return lock.concepts[p.name];
}

/** Where the generator put the mesh. Hunyuan rapid answers with OBJ + MTL + texture instead of a GLB. */
function meshFiles(data) {
  const obj = data.model_urls?.obj?.url;
  if (obj && !data.model_urls?.glb?.url) {
    return { kind: 'obj', files: [[obj, 'model.obj'], [data.model_urls.mtl?.url, 'material.mtl'],
      [data.model_urls.texture?.url, basename(data.model_urls.texture?.file_name ?? 'texture.png')]].filter(([u]) => u) };
  }
  const url = data.model_mesh?.url ?? data.model_glb?.url ?? data.model_urls?.glb?.url ?? data.pbr_model?.url ?? data.base_model?.url;
  return url ? { kind: 'glb', files: [[url, null]] } : null;
}

/** Downloads a generator result into the cache; returns the local mesh path (.glb or .obj). */
async function storeResult(epKey, name, data) {
  const m = meshFiles(data);
  if (!m) throw new Error(`${epKey}/${name}: response has no mesh: ${JSON.stringify(data).slice(0, 300)}`);
  writeFileSync(join(BUILD, 'models', epKey, `${name}.response.json`), JSON.stringify(data, null, 2));
  if (m.kind === 'glb') return download(m.files[0][0], rawModelFile(epKey, name));
  const dir = join(BUILD, 'models', epKey, name);
  for (const [url, file] of m.files) await download(url, join(dir, file));
  return join(dir, 'model.obj');
}

/** Re-fetch a completed request (free) from the fal queue, e.g. after a cache loss or format change. */
async function refetch(endpoint, requestId) {
  const app = endpoint.split('/').slice(0, 2).join('/');
  const r = await falRequest(`https://queue.fal.run/${app}/requests/${requestId}`);
  if (!r.ok) throw new Error(`refetch ${endpoint} ${requestId} failed (${r.status})`);
  return r.body;
}

function cachedMesh(epKey, name) {
  const prev = lock.models[`${epKey}:${name}`];
  if (prev?.rawFile && existsSync(join(ROOT, prev.rawFile))) return join(ROOT, prev.rawFile);
  return null;
}

async function model(p, epKey) {
  const ep = manifest.endpoints[epKey];
  if (!ep) throw new Error(`unknown endpoint key '${epKey}' (have: ${Object.keys(manifest.endpoints).join(', ')})`);
  const lockKey = `${epKey}:${p.name}`;
  const c = await concept(p);
  const prev = lock.models[lockKey];
  if (!FORCE && prev?.conceptUrl === c.url) {
    const hit = cachedMesh(epKey, p.name);
    if (hit) { console.log(`  ✓ cached ${relative(ROOT, hit)}`); return hit; }
    if (prev.requestId && !DRY) {
      console.log(`  ↻ refetching ${epKey}/${p.name} (${prev.requestId})`);
      const file = await storeResult(epKey, p.name, await refetch(ep.id, prev.requestId));
      prev.rawFile = relative(ROOT, file);
      saveLock();
      return file;
    }
  }
  console.log(`▸ 3D ${p.name} via ${ep.id}`);
  const input = { ...ep.input, [ep.imageField]: ep.imageField.endsWith('s') ? [c.url] : c.url };
  const r = await falRun(ep.id, input, { what: `3d ${epKey} ${p.name}`, usd: ep.costUSD });
  if (!r) return rawModelFile(epKey, p.name);
  const file = await storeResult(epKey, p.name, r.data);
  lock.models[lockKey] = { endpoint: ep.id, conceptUrl: c.url, requestId: r.id, seconds: r.seconds,
    seed: r.data.seed ?? input.seed ?? null, rawFile: relative(ROOT, file), rawBytes: statSync(file).size };
  saveLock();
  console.log(`  ✓ ${relative(ROOT, file)} (${kb(file)}, ${r.seconds}s)`);
  return file;
}

// ---------------------------------------------------------------------------
// local finish (Blender + gltf-transform)
// ---------------------------------------------------------------------------

function blenderBin() {
  if (process.env.BLENDER) return process.env.BLENDER;
  const onPath = spawnSync('which', ['blender'], { encoding: 'utf8' });
  if (onPath.status === 0) return onPath.stdout.trim();
  for (const p of [join(homedir(), 'Applications/Blender.app/Contents/MacOS/Blender'), '/Applications/Blender.app/Contents/MacOS/Blender']) {
    if (existsSync(p)) return p;
  }
  throw new Error('Blender not found (brew install --cask blender, or set BLENDER=/path/to/blender)');
}

function run(bin, args, filter) {
  const r = spawnSync(bin, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  if (r.status !== 0) { console.error(out.slice(-4000)); throw new Error(`${basename(bin)} ${args.slice(0, 5).join(' ')} … exited ${r.status}`); }
  if (filter) out.split('\n').filter(filter).forEach((l) => console.log(`  ${l.trim()}`));
  return out;
}

const blender = (script, args) => run(blenderBin(), ['-b', '--factory-startup', '--python-exit-code', '3', '--python', join(HERE, script), '--', ...args],
  (l) => /\[fal-props\]|Traceback|Error:/.test(l));
const npx = (args) => run('npx', [...GLTF_TRANSFORM, ...args]);
const kb = (f) => `${(statSync(f).size / 1024).toFixed(1)} KB`;

function validate(file) {
  const csv = npx(['validate', file, '--format', 'csv']);
  return csv.split('\n').slice(1).filter(Boolean).map((l) => l.split(',')).filter((r) => r[2] === '0').map((r) => r.join(' '));
}

function finishOne(p, srcGlb, outGlb) {
  const tag = relative(ROOT, outGlb).includes('compare') ? 'compare_' : '';
  const report = join(BUILD, 'report', `${tag}${basename(outGlb, '.glb')}.json`);
  const cleaned = join(BUILD, 'clean', `${tag}${basename(outGlb)}`);
  const tex = p.texture ?? manifest.finish.texture;
  const [rLo, rHi] = manifest.finish.roughness;
  blender('fal-props-finish.py', ['--in', srcGlb, '--out', cleaned, '--report', report, '--name', p.name,
    '--fit', p.fit, '--size', String(p.size), '--budget', String(p.budget), '--texture', String(tex),
    '--roughness-min', String(rLo), '--roughness-max', String(rHi), '--metallic', String(manifest.finish.metallic),
    '--long-axis', p.longAxis ?? 'none', '--yaw', String(p.yaw ?? 0),
    ...(p.splitLid ? ['--split-lid'] : [])]);
  const flags = ['--compress', 'draco', '--texture-compress', 'webp', '--texture-size', String(tex), '--simplify', 'false'];
  if (p.splitLid) flags.push('--flatten', 'false', '--join', 'false');
  mkdirSync(dirname(outGlb), { recursive: true });
  npx(['optimize', cleaned, outGlb, ...flags]);
  const errors = validate(outGlb);
  if (errors.length) throw new Error(`glTF validation failed for ${basename(outGlb)}:\n  ${errors.join('\n  ')}`);
  return JSON.parse(readFileSync(report, 'utf8'));
}

function finish(list, epKey) {
  const rows = [];
  const index = existsSync(join(OUT_DIR, 'props.json')) ? JSON.parse(readFileSync(join(OUT_DIR, 'props.json'), 'utf8')) : { props: {} };
  for (const p of list) {
    const src = cachedMesh(epKey, p.name) ?? rawModelFile(epKey, p.name);
    if (!existsSync(src)) throw new Error(`${relative(ROOT, src)} missing, run generate first`);
    console.log(`▸ finish ${p.name}`);
    const out = join(OUT_DIR, `${p.name}.glb`);
    const r = finishOne(p, src, out);
    index.props[p.name] = { file: `/assets/props/${p.name}.glb`, group: p.group, nodes: r.nodes,
      dimensionsM: r.dimensions_m, tris: r.tris, source: manifest.endpoints[epKey]?.id ?? epKey };
    rows.push({ prop: p.name, tris: `${r.tris}/${p.budget}`, rawTris: r.raw_tris, nodes: r.nodes.join('+'),
      size: `${r.dimensions_m.x}×${r.dimensions_m.y}×${r.dimensions_m.z}`, glb: kb(out) });
  }
  index._doc = 'Generated by scripts/assets/fal-props.mjs. 1 unit = 1 m, pivot bottom-centre, front faces +Z.';
  index.props = Object.fromEntries(Object.entries(index.props).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(join(OUT_DIR, 'props.json'), `${JSON.stringify(index, null, 2)}\n`);
  console.table(rows);
}

function preview(files, sheetName, columns) {
  const renders = [];
  for (const { glb, label, liftLid } of files) {
    const png = join(BUILD, 'preview', sheetName, `${basename(glb, '.glb')}${liftLid ? '_open' : ''}.png`);
    blender('fal-props-preview.py', ['render', '--in', glb, '--out', png, '--label', label, ...(liftLid ? ['--lift-lid'] : [])]);
    renders.push(png);
  }
  const sheet = join(BUILD, 'preview', `${sheetName}.png`);
  blender('fal-props-preview.py', ['sheet', '--out', sheet, '--columns', String(columns), '--images', ...renders]);
  console.log(`  contact sheet: ${relative(ROOT, sheet)}`);
  return sheet;
}

// ---------------------------------------------------------------------------
// commands
// ---------------------------------------------------------------------------

async function compare() {
  const { props, endpoints } = manifest.compare;
  for (const name of props) for (const ep of endpoints) await model(propByName.get(name), ep);
  if (DRY) return;
  const files = [];
  for (const name of props) {
    for (const ep of endpoints) {
      const p = propByName.get(name);
      const out = join(BUILD, 'compare', `${ep}_${name}.glb`);
      console.log(`▸ finish ${ep}/${name}`);
      const r = finishOne(p, cachedMesh(ep, name), out);
      console.log(`  ${ep}/${name}: raw ${r.raw_tris} tris → ${r.tris}, ${kb(out)}`);
      files.push({ glb: out, label: `${ep} · ${name}` });
    }
  }
  preview(files, 'compare', endpoints.length);
}

async function generate(list, epKey) {
  for (const p of list) await model(p, epKey);
}

function propFiles(list) {
  return list.flatMap((p) => {
    const f = { glb: join(OUT_DIR, `${p.name}.glb`), label: p.name };
    return p.splitLid ? [f, { ...f, label: `${p.name} (lid lifted)`, liftLid: true }] : [f];
  });
}

async function main() {
  mkdirSync(BUILD, { recursive: true });
  if (!existsSync(join(BUILD, '.gitignore'))) writeFileSync(join(BUILD, '.gitignore'), '*\n');
  const epKey = opt('endpoint') ?? manifest.endpoint;
  const list = selectProps(names);
  switch (cmd) {
    case 'compare': await compare(); break;
    case 'generate': await generate(list, epKey); break;
    case 'finish': finish(list, epKey); break;
    case 'preview': preview(propFiles(list), 'props', 5); break;
    case 'all':
      await generate(list, epKey);
      if (!DRY) { finish(list, epKey); preview(propFiles(list), 'props', 5); }
      break;
    case 'cost': break;
    default:
      console.log('usage: fal-props.mjs compare | generate [name…] | finish [name…] | preview [name…] | all | cost  [--endpoint k] [--force] [--dry-run] [--budget usd]');
      process.exit(cmd ? 1 : 0);
  }
  console.log(`fal.ai spend (list-price estimate): $${lock.spentUSD.toFixed(3)} of $${BUDGET} budget`
    + (DRY ? `, dry-run would add $${dryTotal.toFixed(3)}` : ''));
}

main().catch((e) => { console.error(`✖ ${e.message}`); process.exit(1); });
