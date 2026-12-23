#!/usr/bin/env node
// Foldtality credits soundtrack via fal.ai: cheap ACE-Step style drafts -> final ElevenLabs Music track
// (composition_plan, one section per credits scene) -> web encode (OGG/Opus + MP3) into public/audio/.
//
//   node scripts/audio/credits-music.mjs drafts      ACE-Step drafts (scripts/audio/.build/drafts/*.mp3)
//   node scripts/audio/credits-music.mjs final       final track with fal-ai/elevenlabs/music
//   node scripts/audio/credits-music.mjs encode      loudness-normalise + encode into public/audio/
//   node scripts/audio/credits-music.mjs all         drafts + final + encode
//   node scripts/audio/credits-music.mjs cost        show the spend ledger
//
// Flags: --dry-run  print what would be billed   --force  re-run paid steps even if cached
//        --budget <usd>  override credits-music.json budgetUSD
//
// Secrets: FAL_KEY from the environment, otherwise `op read "$FAL_OP_REF"` (1Password CLI).
// The key is only sent as an HTTP header; it is never logged or written to disk.
// Costs are list-price estimates from the fal.ai pricing pages, tracked in credits-music.lock.json;
// a paid request is refused up front if it would push the ledger past the budget.
// Requires ffmpeg/ffprobe (libopus + libmp3lame) on PATH for `encode` (brew install ffmpeg).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const OUT_DIR = join(ROOT, 'public/audio');
const BUILD = join(HERE, '.build');
const LOCK = join(HERE, 'credits-music.lock.json');
const DEFAULT_OP_REF = 'op://Agents/Fal.AI API Key/Anmeldedaten';
const TRACK = 'credits-theme';

const cfg = JSON.parse(readFileSync(join(HERE, 'credits-music.json'), 'utf8'));
const argv = process.argv.slice(2);
const flag = (k) => argv.includes(`--${k}`);
const opt = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
const [cmd = 'help'] = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--budget');
const BUDGET = Number(opt('budget') ?? cfg.budgetUSD);
const DRY = flag('dry-run');
const FORCE = flag('force');

// ---------------------------------------------------------------------------
// ledger
// ---------------------------------------------------------------------------

const lock = existsSync(LOCK) ? JSON.parse(readFileSync(LOCK, 'utf8')) : { spentUSD: 0, ledger: [], drafts: {}, final: null };
const saveLock = () => writeFileSync(LOCK, `${JSON.stringify(lock, null, 2)}\n`);
let dryTotal = 0;

function ensureBudget(what, usd) {
  const projected = lock.spentUSD + dryTotal + usd;
  if (projected > BUDGET + 1e-9) {
    throw new Error(`budget guard: ${what} ($${usd.toFixed(3)}) would raise spend to $${projected.toFixed(3)} > $${BUDGET}`);
  }
  if (DRY) { dryTotal += usd; console.log(`  [dry-run] would bill ~$${usd.toFixed(3)} for ${what} (projected $${projected.toFixed(3)})`); }
}

function charge(what, usd, requestId) {
  lock.spentUSD = Math.round((lock.spentUSD + usd) * 10000) / 10000;
  lock.ledger.push({ at: new Date().toISOString(), what, usd, requestId });
  saveLock();
}

// ---------------------------------------------------------------------------
// fal.ai queue API
// ---------------------------------------------------------------------------

let falKey;
function key() {
  if (falKey) return falKey;
  if (process.env.FAL_KEY) return (falKey = process.env.FAL_KEY.trim());
  const r = spawnSync('op', ['read', process.env.FAL_OP_REF || DEFAULT_OP_REF], { encoding: 'utf8' });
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

/** Submit to the fal queue and wait for the result. Charges the ledger once the request completed. */
async function falRun(endpoint, input, { what, usd }) {
  ensureBudget(what, usd);
  if (DRY) return null;
  const sub = await falRequest(`https://queue.fal.run/${endpoint}`, { method: 'POST', body: JSON.stringify(input) });
  if (!sub.ok) {
    const err = new Error(`${endpoint} submit failed (${sub.status}): ${JSON.stringify(sub.body).slice(0, 400)}`);
    err.submitRejected = true;
    throw err;
  }
  const { request_id: id, status_url: statusUrl, response_url: responseUrl } = sub.body;
  console.log(`  ↳ ${endpoint} request ${id}`);
  const started = Date.now();
  for (;;) {
    await sleep(3000);
    const st = await falRequest(statusUrl);
    if (st.body.status === 'COMPLETED') break;
    if (!st.ok && st.status !== 202) throw new Error(`${endpoint} status ${st.status}: ${JSON.stringify(st.body).slice(0, 300)}`);
    if (Date.now() - started > 15 * 60 * 1000) throw new Error(`${endpoint} request ${id} timed out (still ${st.body.status})`);
  }
  const out = await falRequest(responseUrl);
  // fal bills completed requests only; we still book the cost before checking the payload (conservative).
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
// ffmpeg helpers
// ---------------------------------------------------------------------------

function run(bin, args) {
  const r = spawnSync(bin, args, { encoding: 'utf8' });
  if (r.error) throw new Error(`${bin} not runnable (${r.error.message}); install it with \`brew install ffmpeg\``);
  if (r.status !== 0) throw new Error(`${bin} ${args.join(' ')} failed:\n${(r.stderr || '').slice(-1200)}`);
  return r;
}

const probeDuration = (file) => Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).stdout.trim());
const kb = (bytes) => `${(bytes / 1024).toFixed(0)} KB`;
const rel = (p) => relative(ROOT, p);

/** Integrated loudness / true peak via ffmpeg's ebur128 meter. */
function loudness(file) {
  const r = run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const i = r.stderr.match(/I:\s+(-?[\d.]+) LUFS/g)?.pop()?.match(/-?[\d.]+/)?.[0];
  const tp = r.stderr.match(/Peak:\s+(-?[\d.]+) dBFS/g)?.pop()?.match(/-?[\d.]+/)?.[0];
  return { lufs: Number(i), truePeakDb: Number(tp) };
}

// ---------------------------------------------------------------------------
// steps
// ---------------------------------------------------------------------------

async function drafts() {
  const endpoint = 'fal-ai/ace-step/prompt-to-audio';
  for (const d of cfg.drafts) {
    const out = join(BUILD, 'drafts', `${d.name}.mp3`);
    if (lock.drafts[d.name] && existsSync(out) && !FORCE) { console.log(`• draft ${d.name}: cached`); continue; }
    console.log(`• draft ${d.name} (${d.duration}s, seed ${d.seed})`);
    const usd = d.duration * cfg.pricing[endpoint].usdPerSecond;
    const res = await falRun(endpoint, { prompt: d.prompt, instrumental: true, duration: d.duration, seed: d.seed }, { what: `ace-step draft ${d.name}`, usd });
    if (!res) continue;
    const wav = await download(res.data.audio.url, join(BUILD, 'drafts', `${d.name}.wav`));
    run('ffmpeg', ['-y', '-v', 'error', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '96k', out]);
    lock.drafts[d.name] = { requestId: res.id, seed: res.data.seed, tags: res.data.tags, lyrics: res.data.lyrics, seconds: probeDuration(wav) };
    saveLock();
    console.log(`  ✓ ${rel(out)} (${lock.drafts[d.name].seconds.toFixed(1)} s, tags: ${res.data.tags})`);
  }
}

async function final() {
  const f = cfg.final;
  const out = join(BUILD, `${TRACK}.source.mp3`);
  if (lock.final && existsSync(out) && !FORCE) { console.log(`• final: cached (${rel(out)})`); return; }
  const totalMs = f.composition_plan.sections.reduce((s, x) => s + x.duration_ms, 0);
  const usd = Math.ceil(totalMs / 60000) * cfg.pricing[f.endpoint].usdPerStartedMinute;
  console.log(`• final ${f.endpoint}: ${f.composition_plan.sections.length} sections, ${totalMs} ms`);
  let res = null;
  let format;
  for (format of f.outputFormats) {
    try {
      // composition_plan and prompt are mutually exclusive upstream; instrumental comes from empty
      // `lines` plus vocal styles in negative_global_styles (force_instrumental only applies to `prompt`).
      res = await falRun(f.endpoint, {
        composition_plan: f.composition_plan,
        respect_sections_durations: f.respect_sections_durations,
        output_format: format,
      }, { what: `elevenlabs final ${TRACK} (${format})`, usd });
      break;
    } catch (e) {
      if (!e.submitRejected) throw e;
      console.warn(`  ! ${format} rejected at submit (not billed), trying next format: ${e.message}`);
    }
  }
  if (!res) return;
  await download(res.data.audio.url, out);
  lock.final = { requestId: res.id, outputFormat: format, seconds: probeDuration(out), generatedIn: res.seconds };
  saveLock();
  console.log(`  ✓ ${rel(out)} (${lock.final.seconds.toFixed(1)} s, ${kb(statSync(out).size)})`);
}

function encode() {
  const src = join(BUILD, `${TRACK}.source.mp3`);
  if (!existsSync(src)) throw new Error(`missing ${rel(src)}; run \`final\` first`);
  const e = cfg.encode;
  // Cut trailing digital silence (keep a short tail) so `ended` fires right after the last chord.
  const srcDur = probeDuration(src);
  const sil = run('ffmpeg', ['-hide_banner', '-nostats', '-i', src, '-af', 'silencedetect=n=-50dB:d=0.8', '-f', 'null', '-']).stderr;
  const starts = [...sil.matchAll(/silence_start: ([\d.]+)/g)].map((x) => Number(x[1]));
  const ends = [...sil.matchAll(/silence_end: ([\d.]+)/g)].map((x) => Number(x[1]));
  const lastStart = starts.at(-1);
  const trailing = lastStart !== undefined && (ends.length < starts.length || ends.at(-1) >= srcDur - 0.15);
  const dur = trailing ? Math.min(srcDur, lastStart + e.tailSeconds) : srcDur;
  const fadeStart = Math.max(0, dur - e.fadeOutMs / 1000).toFixed(3);
  // Two-pass EBU R128 normalisation so every game build gets the same level.
  const m = run('ffmpeg', ['-hide_banner', '-i', src, '-af', `loudnorm=I=${e.loudnessLUFS}:TP=${e.truePeakDb}:LRA=11:print_format=json`, '-f', 'null', '-']).stderr;
  const j = JSON.parse(m.slice(m.lastIndexOf('{'), m.lastIndexOf('}') + 1));
  const af = [
    `loudnorm=I=${e.loudnessLUFS}:TP=${e.truePeakDb}:LRA=11:measured_I=${j.input_i}:measured_TP=${j.input_tp}`
      + `:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true`,
    `afade=t=out:st=${fadeStart}:d=${(e.fadeOutMs / 1000).toFixed(3)}`,
  ].join(',');
  console.log(`• encode ${rel(src)}: ${srcDur.toFixed(2)} s -> ${dur.toFixed(2)} s${trailing ? ' (trailing silence trimmed)' : ''}`);
  mkdirSync(OUT_DIR, { recursive: true });
  const ogg = join(OUT_DIR, `${TRACK}.ogg`);
  const mp3 = join(OUT_DIR, `${TRACK}.mp3`);
  const meta = ['-map_metadata', '-1', '-metadata', 'title=Foldtality - Credits Theme', '-metadata', 'artist=gimmebytes (fal.ai / ElevenLabs Music)'];
  run('ffmpeg', ['-y', '-v', 'error', '-i', src, '-t', dur.toFixed(3), '-af', af, '-ar', '48000', '-ac', '2', '-c:a', 'libopus', '-b:a', `${e.opusKbps}k`, '-vbr', 'on', '-application', 'audio', ...meta, ogg]);
  run('ffmpeg', ['-y', '-v', 'error', '-i', src, '-t', dur.toFixed(3), '-af', af, '-ar', '44100', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', `${e.mp3Kbps}k`, ...meta, mp3]);
  const total = statSync(ogg).size + statSync(mp3).size;
  for (const f of [ogg, mp3]) {
    const l = loudness(f);
    console.log(`  ✓ ${rel(f)}: ${kb(statSync(f).size)}, ${probeDuration(f).toFixed(2)} s, ${l.lufs} LUFS, true peak ${l.truePeakDb} dBFS`);
  }
  console.log(`  total ${kb(total)} (limit ${kb(e.maxTotalBytes)})`);
  if (total > e.maxTotalBytes) throw new Error(`encoded audio ${kb(total)} exceeds ${kb(e.maxTotalBytes)}`);
}

function cost() {
  for (const l of lock.ledger) console.log(`  ${l.at}  $${l.usd.toFixed(4)}  ${l.what}  ${l.requestId}`);
  console.log(`  spent $${lock.spentUSD.toFixed(4)} of $${BUDGET.toFixed(2)} budget`);
}

const steps = { drafts, final, encode, cost, all: async () => { await drafts(); await final(); encode(); cost(); } };
if (!steps[cmd]) {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 18).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(cmd === 'help' ? 0 : 1);
}
try {
  await steps[cmd]();
  if (DRY) console.log(`[dry-run] total ~$${dryTotal.toFixed(3)} (ledger $${lock.spentUSD.toFixed(3)})`);
} catch (e) {
  console.error(`✗ ${e.message}`);
  process.exit(1);
}
