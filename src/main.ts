import './style.css';
import * as THREE from 'three';
import { FoldtalityGame, FOCUS_MAX_SCALE, FOCUS_PERFECT_SCALE, STORM } from './game';
import type { GameEvent } from './game';
import { sound } from './sound';
import * as registry from './levels';
import { CAMPAIGN_LEVELS, CampaignProgressManager, levelLabel, levelSubtitle, nextMainLevel, unlockedByLevel } from './levels';
import type { CampaignLevel, LevelProgress } from './levels';
import { BOSS_MAX_HP, PHASE_INFO } from './boss';
import { AMMO_INFO } from './game/bossArsenal';
import { modelLoader } from './assetLoader';
import { creditsUnlocked } from './creditsParade';
import { creditsMusic } from './audio/creditsMusic';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

window.addEventListener('DOMContentLoaded', () => {
  let introActive = true;
  const container = $('game-canvas');

  let game: FoldtalityGame;
  try {
    game = new FoldtalityGame(container);
    (window as any).__foldtality_game = game;
    (window as any).__foldtality_progress = CampaignProgressManager;
    (window as any).__foldtality_levels = CAMPAIGN_LEVELS;
    (window as any).__foldtality_registry = registry;
    (window as any).__foldtality_assets = modelLoader;
  } catch (err) {
    console.error('Failed to initialize WebGL:', err);
    const banner = document.createElement('div');
    banner.className = 'webgl-error';
    banner.innerHTML = '<h2>⚠️ WebGL unavailable</h2><p>FOLDTALITY needs hardware acceleration. Enable it in your browser settings and reload.</p>';
    document.querySelector('.intro-content')?.prepend(banner);
    return;
  }

  const el = {
    intro: $('intro-screen'),
    startBtn: $('intro-start-btn'),
    score: $('score-val'),
    hits: $('birds-hit-val'),
    combo: $('combo-val'),
    levelChip: $('mode-indicator-btn'),
    levelChipText: $('mode-pill-text'),
    ringFill: $('activity-ring-fill'),
    ringIcon: $('activity-ring-icon'),
    ringPercent: $('activity-ring-percent'),
    missionName: $('campaign-mission-name'),
    missionObjective: $('campaign-mission-objective'),
    ammo: $('campaign-ammo-icons'),
    starsHint: $('campaign-stars-hint'),
    stormBadge: $('storm-badge'),
    stormLabel: $('storm-label'),
    stormFill: $('storm-fill'),
    windArrow: $('wind-arrow'),
    windVal: $('wind-val'),
    folds: $('tower-folds-val'),
    archetype: $('archetype-badge'),
    archetypeIcon: $('archetype-icon'),
    archetypeTitle: $('archetype-title'),
    layers: $('tower-layers-val'),
    thickness: $('tower-thickness-val'),
    stressFill: $('stress-fill'),
    stressPreview: $('stress-preview'),
    chainVal: $('chain-val'),
    dmgPreview: $('damage-preview'),
    material: $('material-pill'),
    materialIcon: $('material-icon'),
    materialName: $('material-name'),
    materialNote: $('material-note'),
    bossHud: $('boss-hud'),
    bossPhase: $('boss-phase-badge'),
    bossFill: $('boss-hp-fill'),
    bossGhost: $('boss-hp-ghost'),
    bossSegments: $('boss-hp-segments'),
    bossHint: $('boss-hint'),
    bossAmmo: $('boss-ammo'),
    bossStages: $('boss-stages'),
    bossCallout: $('boss-callout'),
    rayWarning: $('ray-warning'),
    creaseHud: $('active-crease-hud'),
    creaseSweet: $('crease-sweetspot'),
    creaseGood: $('crease-goodzone'),
    creasePips: $('crease-pips'),
    aimHud: $('aim-hud'),
    powerFill: $('power-fill'),
    powerVal: $('power-val'),
    aimAngles: $('aim-angles'),
    creaseNeedle: $('crease-needle'),
    creaseRating: $('crease-rating'),
    creaseChain: $('crease-chain'),
    focusRing: $('focus-ring'),
    focusOuter: $('focus-outer'),
    focusLabel: $('focus-label'),
    targetLabel: $('target-label'),
    prompt: $('prompt-text'),
    foldBtn: $('fold-btn'),
    foldText: $('fold-main-text'),
    foldKbd: $('fold-kbd'),
    actionBtn: $('action-btn'),
    actionText: $('action-main-text'),
    actionKbd: $('action-kbd'),
    banner: $('faltality-banner'),
    bannerTitle: $('faltality-title'),
    bannerSub: $('faltality-subtitle'),
    bannerPoints: $('faltality-points'),
    drawer: $('menu-drawer-backdrop'),
    menuBtn: $('menu-toggle-btn'),
    soundBtn: $('menu-sound-btn'),
    levelModal: $('level-select-modal'),
    levelGrid: $('level-cards-grid'),
    bonusSection: $('bonus-level-section'),
    bonusGrid: $('bonus-cards-grid'),
    resultModal: $('level-result-modal'),
    keymapModal: $('keymap-modal'),
    foldtalityReady: $('foldtality-ready'),
    foldtalityReadySub: $('foldtality-ready-sub')
  };

  for (let i = 0; i < BOSS_MAX_HP; i++) el.bossSegments.appendChild(document.createElement('span'));

  // ---------------------------------------------------------------------------
  // Intro
  // ---------------------------------------------------------------------------
  const startGame = () => {
    if (!introActive) return;
    introActive = false;
    sound.playRetroStart();
    el.intro.classList.add('hidden');
    document.body.classList.add('in-game');
    // First visit of the level: automatic flyover (skippable with Space).
    game.playLevelIntro();
    updateUI();
  };
  const showIntro = () => {
    introActive = true;
    el.intro.classList.remove('hidden');
    document.body.classList.remove('in-game');
    closeAll();
  };
  el.startBtn.addEventListener('click', startGame);

  // ---------------------------------------------------------------------------
  // Modals
  // ---------------------------------------------------------------------------
  const isOpen = (m: HTMLElement) => !m.classList.contains('hidden');
  const anyModalOpen = () => [el.drawer, el.levelModal, el.resultModal, el.keymapModal].some(isOpen);
  const closeAll = () => [el.drawer, el.levelModal, el.keymapModal].forEach((m) => m.classList.add('hidden'));
  const toggle = (m: HTMLElement, show?: boolean) => {
    const s = show ?? !isOpen(m);
    if (s) closeAll();
    m.classList.toggle('hidden', !s);
  };

  el.menuBtn.addEventListener('click', () => toggle(el.drawer));
  $('menu-close-btn').addEventListener('click', () => toggle(el.drawer, false));
  el.drawer.addEventListener('click', (e) => { if (e.target === el.drawer) toggle(el.drawer, false); });
  $('menu-keymap-btn').addEventListener('click', () => toggle(el.keymapModal, true));
  $('keymap-close-btn').addEventListener('click', () => toggle(el.keymapModal, false));
  $('menu-replay-intro-btn').addEventListener('click', showIntro);
  $('menu-replay-flyover-btn').addEventListener('click', () => {
    toggle(el.drawer, false);
    game.playLevelIntro(true);
  });
  el.soundBtn.addEventListener('click', () => {
    sound.enabled = !sound.enabled;
    el.soundBtn.textContent = sound.enabled ? '🔊 Sound: ON' : '🔇 Sound: OFF';
  });

  const levelCard = (lvl: CampaignLevel, p: LevelProgress): HTMLElement => {
    const card = document.createElement('div');
    card.className = `level-card level-${lvl.biome} ${lvl.isBonus ? 'bonus' : ''} ${p.unlocked ? '' : 'locked'} ${game.currentLevel?.id === lvl.id ? 'active' : ''}`;
    card.dataset.levelId = lvl.id;
    const gate = unlockedByLevel(lvl);
    const lockedText = lvl.isBonus && gate ? `Clear ${gate.title} to unlock this bonus.` : 'Clear the previous level to unlock.';
    card.innerHTML = `
      <div class="level-card-art">${lvl.isBonus ? '<span class="bonus-badge">★ Bonus</span>' : ''}<span>${p.unlocked ? lvl.icon : '🔒'}</span></div>
      <div class="level-card-body">
        <div class="level-card-sub">${levelSubtitle(lvl)}</div>
        <div class="level-card-title">${lvl.title}</div>
        <div class="level-card-desc">${p.unlocked ? lvl.description : lockedText}</div>
        <div class="level-card-foot">
          <span class="level-stars">${'★'.repeat(p.stars)}${'☆'.repeat(3 - p.stars)}</span>
          <span class="level-best">${p.highscore > 0 ? `Best ${fmt(p.highscore)}` : ''}</span>
          <button class="btn btn-primary small level-play-btn" ${p.unlocked ? '' : 'disabled'}>${p.unlocked ? 'Play ▶' : 'Locked'}</button>
        </div>
      </div>`;
    if (p.unlocked) {
      card.addEventListener('click', () => {
        game.startCampaignLevel(lvl.id);
        toggle(el.levelModal, false);
        updateUI();
      });
    }
    return card;
  };
  const renderLevelCards = () => {
    const progress = CampaignProgressManager.loadProgress();
    const locked: LevelProgress = { stars: 0, highscore: 0, unlocked: false };
    el.levelGrid.innerHTML = '';
    el.bonusGrid.innerHTML = '';
    let bonusCount = 0;
    for (const lvl of CAMPAIGN_LEVELS) {
      const card = levelCard(lvl, progress[lvl.id] ?? locked);
      if (lvl.isBonus) bonusCount++;
      (lvl.isBonus ? el.bonusGrid : el.levelGrid).appendChild(card);
    }
    // The bonus shelf only shows up once the registry has bonus levels.
    el.bonusSection.classList.toggle('hidden', bonusCount === 0);
    // Credits replay (GIMME-111) once the finale has been cleared.
    const credits = creditsUnlocked();
    $('level-credits-btn').style.display = credits ? '' : 'none';
    if (credits) void creditsMusic.preload();
  };
  const openLevelSelect = () => {
    renderLevelCards();
    toggle(el.levelModal, true);
  };
  el.levelChip.addEventListener('click', openLevelSelect);
  $('drawer-level-select-btn').addEventListener('click', openLevelSelect);
  $('level-select-close-btn').addEventListener('click', () => toggle(el.levelModal, false));
  // Replay the credits from the menus; afterwards the level restarts and the level select comes back.
  const watchCredits = () => {
    closeAll();
    closeResult();
    if (!game.playCredits({ trigger: 'replay', onEnd: () => openLevelSelect() })) openLevelSelect();
    updateUI();
  };
  $('level-credits-btn').addEventListener('click', watchCredits);
  $('unlock-all-cheat-btn').addEventListener('click', () => { CampaignProgressManager.unlockAll(); renderLevelCards(); });
  $('reset-campaign-progress-btn').addEventListener('click', () => { CampaignProgressManager.resetProgress(); game.syncFoilUnlock(); renderLevelCards(); });

  const openResult = (level: CampaignLevel, stars: number, score: number, victory: boolean, reason = '') => {
    el.resultModal.classList.remove('hidden');
    $('result-icon-badge').textContent = victory ? (level.isFinale ? '👑' : '🏆') : '📄';
    $('result-title').textContent = victory ? (level.isFinale ? 'FOLDTALITY!' : 'Level Complete!') : 'Out of Paper';
    $('result-subtitle').textContent = victory
      ? `${level.title} cleared with ${stars} star${stars === 1 ? '' : 's'}.`
      : reason === 'no_sheets' ? 'No sheets left. Fold cleaner, focus harder, try again.' : 'Try again.';
    const starEls = [1, 2, 3].map((i) => $(`result-star-${i}`));
    starEls.forEach((s, i) => {
      s.classList.remove('earned');
      if (victory && i < stars) window.setTimeout(() => { s.classList.add('earned'); sound.playStarEarned(i); }, 300 + i * 260);
    });
    $('result-star-hints').innerHTML = level.starHints.map((h, i) => `<span class="${victory && i < stars ? 'got' : ''}">${i < stars && victory ? '★' : '☆'} ${h}</span>`).join('');
    $('result-score-val').textContent = fmt(score);
    $('result-sheets-val').textContent = `${game.levelSheetsUsed} / ${level.maxSheets}`;
    $('result-perfect-val').textContent = `×${game.bestChain}`;
    const hasNext = victory && Boolean(nextMainLevel(level));
    $('result-next-btn').style.display = hasNext ? '' : 'none';
    $('result-credits-btn').style.display = victory && level.isFinale && creditsUnlocked() ? '' : 'none';
  };
  const closeResult = () => el.resultModal.classList.add('hidden');
  $('result-credits-btn').addEventListener('click', () => watchCredits());
  $('result-next-btn').addEventListener('click', () => { closeResult(); game.nextLevel(); });
  $('result-retry-btn').addEventListener('click', () => { closeResult(); game.retryCurrentLevel(); });
  $('result-select-btn').addEventListener('click', () => { closeResult(); openLevelSelect(); });

  // ---------------------------------------------------------------------------
  // Banner
  // ---------------------------------------------------------------------------
  let bannerTimer: number | null = null;
  const showBanner = (title: string, sub: string, tone: string, points = '', duration = 2600) => {
    el.bannerTitle.textContent = title;
    el.bannerSub.textContent = sub;
    el.bannerPoints.textContent = points;
    el.banner.className = `banner tone-${tone}`;
    void el.banner.offsetWidth;
    el.banner.classList.add('show');
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = window.setTimeout(() => el.banner.classList.add('hidden'), duration);
  };

  // ---------------------------------------------------------------------------
  // Game events
  // ---------------------------------------------------------------------------
  let creaseTimer: number | null = null;
  let bossHpShown = BOSS_MAX_HP;
  let calloutTimer: number | null = null;
  game.onEvent = (e: GameEvent) => {
    switch (e.type) {
      case 'banner':
        showBanner(e.title, e.sub, e.tone, e.points, e.duration);
        break;
      case 'fold-hold':
        if (creaseTimer) clearTimeout(creaseTimer);
        el.creaseHud.classList.remove('hidden');
        el.creaseRating.className = 'crease-rating hidden';
        el.creaseGood.style.left = `${(e.goodStart * 100).toFixed(1)}%`;
        el.creaseGood.style.width = `${((e.perfectStart - e.goodStart) * 100).toFixed(1)}%`;
        el.creaseSweet.style.left = `${(e.perfectStart * 100).toFixed(1)}%`;
        el.creaseSweet.style.width = `${((1 - e.perfectStart) * 100).toFixed(1)}%`;
        el.creaseNeedle.style.left = '0%';
        el.creaseChain.textContent = game.chain > 0 ? `CHAIN ×${game.chain}` : '';
        break;
      case 'fold-burst': {
        const n = e.count > 1 ? ` · ${e.count} FOLDS` : '';
        const labels = { perfect: e.chain >= 2 ? `PERFECT ×${e.chain}${n}` : `PERFECT${n}`, good: `GOOD${n}`, imperfect: `SLOPPY${n} — CHAIN BROKEN` };
        el.creaseRating.className = `crease-rating rating-${e.quality}`;
        el.creaseRating.textContent = labels[e.quality];
        if (creaseTimer) clearTimeout(creaseTimer);
        creaseTimer = window.setTimeout(() => el.creaseHud.classList.add('hidden'), 900);
        break;
      }
      case 'crease-result':
        break;
      case 'tear':
        document.body.classList.add('tear-flash');
        window.setTimeout(() => document.body.classList.remove('tear-flash'), 400);
        break;
      case 'level-start':
        closeResult();
        bossHpShown = BOSS_MAX_HP;
        el.rayWarning.classList.add('hidden');
        el.bossCallout.classList.add('hidden');
        el.starsHint.textContent = `★ ${e.level.starHints[1]} · ★ ${e.level.starHints[2]}`;
        el.starsHint.classList.add('hint-visible');
        window.setTimeout(() => el.starsHint.classList.remove('hint-visible'), 6000);
        if (!introActive) showBanner(e.level.title.toUpperCase(), e.level.description, e.level.isFinale ? 'boss' : 'info', levelSubtitle(e.level).toUpperCase(), 3200);
        if (!introActive) game.playLevelIntro();
        break;
      case 'rocket':
        document.body.classList.toggle('rocket-armed', e.state === 'armed');
        break;
      case 'foldtality':
        el.foldtalityReady.classList.toggle('hidden', e.state !== 'ready');
        break;
      case 'level-complete': {
        // Finale won: the credits roll first, the crown screen comes after them (watched or skipped).
        const { level, stars, score } = e;
        if (level.isFinale) game.playCredits({ trigger: 'finale', onEnd: () => openResult(level, stars, score, true) });
        else openResult(level, stars, score, true);
        break;
      }
      case 'cinematic':
        break;
      case 'level-failed':
        openResult(e.level, 0, 0, false, e.reason);
        break;
      case 'boss-callout':
        el.bossCallout.textContent = e.text;
        el.bossCallout.dataset.tone = e.tone;
        el.bossCallout.classList.remove('hidden', 'pop');
        void el.bossCallout.offsetWidth;
        el.bossCallout.classList.add('pop');
        if (calloutTimer) clearTimeout(calloutTimer);
        calloutTimer = window.setTimeout(() => el.bossCallout.classList.add('hidden'), 3400);
        break;
      case 'boss-phase':
        el.bossHud.classList.add('phase-shift');
        window.setTimeout(() => el.bossHud.classList.remove('phase-shift'), 900);
        break;
      case 'ray-warning':
        el.rayWarning.classList.remove('hidden');
        break;
      case 'ray-fire':
        el.rayWarning.classList.add('hidden');
        break;
      case 'focus-release':
        break;
      case 'foil-unlocked':
        showBanner('🌯 FOIL UNLOCKED!', 'Press U or tap the foil pill: aluminium foil scores double, flies faster and shrugs off the wind.', 'gold', '×2 POINTS', 4500);
        el.material.classList.remove('pop');
        void el.material.offsetWidth;
        el.material.classList.add('pop');
        break;
      case 'storm':
        document.body.classList.toggle('storm-active', e.state === 'active');
        if (e.state !== 'active') el.stormBadge.classList.remove('pop');
        if (e.state === 'ready' || e.state === 'active') {
          void el.stormBadge.offsetWidth;
          el.stormBadge.classList.add('pop');
        }
        break;
    }
    updateUI();
  };

  // ---------------------------------------------------------------------------
  // HUD refresh (event-driven)
  // ---------------------------------------------------------------------------
  const updateUI = () => {
    const stats = game.paper.getStats();
    const rocket = game.paper.rocketArmed;
    document.body.classList.toggle('rocket-armed', rocket);
    el.foldtalityReadySub.innerHTML = rocket
      ? '🚀 Rocket armed · throw it into the hinge'
      : `<kbd>Hold F</kbd> 3 Perfect releases in a row · ${game.crease.perfectReleases}/3`;
    const lvl = game.currentLevel;
    el.score.textContent = fmt(game.state.score);
    el.hits.textContent = String(game.state.birdsHitCount);
    el.combo.textContent = `x${game.state.currentCombo}`;

    // Fold meter
    el.folds.textContent = String(stats.folds);
    el.archetype.className = `archetype arch-${stats.archetype}`;
    el.archetypeIcon.textContent = stats.archetypeIcon;
    el.archetypeTitle.textContent = stats.archetypeName;
    el.layers.textContent = `${fmt(stats.layers)} layer${stats.layers === 1 ? '' : 's'}`;
    const mm = stats.thicknessMm;
    el.thickness.textContent = mm >= 1000 ? `${(mm / 1000).toFixed(2)} m` : mm >= 10 ? `${(mm / 10).toFixed(1)} cm` : `${mm.toFixed(1)} mm`;
    const stress = Math.min(100, game.stress);
    el.stressFill.style.width = `${stress}%`;
    el.stressFill.classList.toggle('danger', stress > 65);
    // While F is held, the preview shows the whole pending burst (as a Good release).
    const add = game.previewBurstStress('good');
    el.stressPreview.style.left = `${stress}%`;
    el.stressPreview.style.width = `${Math.max(0, Math.min(100 - stress, add))}%`;
    el.stressPreview.classList.toggle('lethal', stress + add >= 100);
    // Folds buy punch, not points: chain-reaction reach and swarm birds pierced per throw.
    el.chainVal.textContent = game.chain > 0 ? `×${game.chain}` : '—';
    el.chainVal.classList.toggle('hot', game.chain >= 3);
    el.dmgPreview.textContent = game.boss
      ? `Boss damage ${game.shotDamage()}${game.chain >= 3 ? ' (chain bonus)' : ''}`
      : `Punch: pierces ${game.pierceCount()} · reach ${game.chainRadius().toFixed(1)} m`;
    el.dmgPreview.style.display = '';

    // Material pill: locked until 1,500 pts (persisted), then U / click swaps paper and foil.
    const foilOpen = game.isFoilUnlocked();
    const onFoil = game.paper.materialType === 'foil';
    el.material.dataset.state = !foilOpen ? 'locked' : onFoil ? 'foil' : 'paper';
    el.materialIcon.textContent = !foilOpen ? '🔒' : onFoil ? '🌯' : '📄';
    el.materialName.textContent = !foilOpen ? 'Foil locked' : onFoil ? 'Foil ×2' : 'Paper';
    el.materialNote.textContent = !foilOpen
      ? `${fmt(Math.max(0, FoldtalityGame.FOIL_UNLOCK_SCORE - game.state.score))} pts to go`
      : onFoil ? 'U → paper' : 'U → foil';
    el.material.title = !foilOpen
      ? `Aluminium foil unlocks at ${fmt(FoldtalityGame.FOIL_UNLOCK_SCORE)} pts`
      : 'Swap paper / aluminium foil [U]';

    // Mission
    if (lvl) {
      let cur = game.levelTargetsHit;
      let req = lvl.requiredTargetCount;
      if (lvl.targetAction === 'defeat_boss') {
        const hp = game.boss?.hp ?? BOSS_MAX_HP;
        cur = BOSS_MAX_HP - hp;
        req = BOSS_MAX_HP;
      }
      const progress = Math.min(1, req > 0 ? cur / req : 0);
      el.levelChipText.textContent = `${levelLabel(lvl)} · ${lvl.title}`;
      el.ringIcon.textContent = lvl.icon;
      el.ringPercent.textContent = `${Math.round(progress * 100)}%`;
      el.ringFill.style.strokeDashoffset = `${81.68 * (1 - progress)}px`;
      el.missionName.textContent = `${levelLabel(lvl)}: ${lvl.title}`;
      el.missionObjective.textContent = lvl.targetAction === 'defeat_boss'
        ? `${lvl.objective} · ${game.boss?.hp ?? BOSS_MAX_HP}/${BOSS_MAX_HP} HP`
        : `${lvl.objective} · ${Math.min(cur, req)}/${req}`;
      const rem = Math.max(0, game.levelSheetsRemaining);
      el.ammo.innerHTML = `<b>${rem}</b> sheet${rem === 1 ? '' : 's'} ${'<i></i>'.repeat(Math.min(rem, 14))}`;
      el.ammo.classList.toggle('low', rem <= 1);
    }

    // Boss
    const boss = game.boss;
    if (boss && lvl?.targetAction === 'defeat_boss') {
      el.bossHud.classList.remove('hidden');
      const hp = boss.hp;
      el.bossFill.style.width = `${(hp / BOSS_MAX_HP) * 100}%`;
      // The stage colours stay anchored to the full bar: sand · water · paper from left to right.
      el.bossFill.style.backgroundSize = `${(BOSS_MAX_HP / Math.max(hp, 0.25)) * 100}% 100%`;
      if (hp < bossHpShown) {
        el.bossHud.classList.remove('hit');
        void el.bossHud.offsetWidth;
        el.bossHud.classList.add('hit');
        window.setTimeout(() => { el.bossGhost.style.width = `${(hp / BOSS_MAX_HP) * 100}%`; }, 450);
        bossHpShown = hp;
      } else if (hp > bossHpShown || hp === BOSS_MAX_HP) {
        el.bossGhost.style.width = `${(hp / BOSS_MAX_HP) * 100}%`;
        bossHpShown = hp;
      }
      el.bossPhase.textContent = boss.alive ? PHASE_INFO[boss.phase].name : 'DEFEATED';
      el.bossHud.dataset.phase = String(boss.alive ? boss.phase : 0);
      el.bossHint.textContent = boss.alive ? PHASE_INFO[boss.phase].hint : 'Fold-tastic.';
      const ammo = game.bossAmmo ?? 'paper';
      el.bossAmmo.dataset.ammo = ammo;
      el.bossAmmo.textContent = `${AMMO_INFO[ammo].icon} ${AMMO_INFO[ammo].name}`;
      el.bossAmmo.classList.toggle('hidden', !boss.alive);
      el.bossStages.querySelectorAll<HTMLElement>('span').forEach((s) => {
        const n = Number(s.dataset.stage);
        s.classList.toggle('active', boss.alive && n === boss.phase);
        s.classList.toggle('done', !boss.alive || n < boss.phase);
      });
    } else {
      el.bossHud.classList.add('hidden');
      el.rayWarning.classList.add('hidden');
    }

    // Prompt + buttons: one verb per key. F = fold, Space = aim/throw/skip depending on the phase.
    const target = game.getTargetName();
    el.aimHud.classList.toggle('hidden', game.phase !== 'aiming');
    el.powerFill.style.width = `${game.powerPercent.toFixed(0)}%`;
    el.powerVal.textContent = `${game.powerPercent.toFixed(0)}%`;
    el.aimAngles.textContent = `${game.pitchDeg.toFixed(0)}° up · ${Math.abs(game.yawDeg).toFixed(0)}° ${game.yawDeg > 0.5 ? 'left' : game.yawDeg < -0.5 ? 'right' : ''}`.trim();
    if (game.phase === 'flying') {
      el.prompt.innerHTML = 'Follow the sheet… <kbd>Space</kbd> to skip';
      el.foldText.textContent = 'Fold';
      el.foldKbd.textContent = 'F';
      el.actionText.textContent = 'Skip';
    } else if (game.phase === 'aiming' && game.storm.isActive) {
      el.prompt.innerHTML = `🌪️ <b>PAPER STORM</b> · <kbd>Drag</kbd>/<kbd>←↑↓→</kbd> steer the volley · <b>×${STORM.scoreMult}</b> points`;
      el.foldText.textContent = 'Fold';
      el.foldKbd.textContent = 'F';
      el.actionText.textContent = 'Storm!';
    } else if (game.phase === 'aiming') {
      el.prompt.innerHTML = game.isCharging
        ? 'Release on the <b>inner circle</b> — Perfect Focus lets iAim steer'
        : `${rocket ? '🚀 <b>Paper Rocket</b> flies dead straight · ' : ''}<kbd>Drag</kbd>/<kbd>←↑↓→</kbd> aim · <kbd>Wheel</kbd>/<kbd>W</kbd><kbd>S</kbd> power · <kbd>Hold Space</kbd> focus & throw${target ? ` · marked: <b>${target}</b>` : ' · <kbd>T</kbd> mark target'}`;
      el.foldText.textContent = 'Fold more';
      el.foldKbd.textContent = 'F';
      el.actionText.textContent = game.isCharging ? 'Release!' : 'Throw';
    } else {
      el.prompt.innerHTML = game.isFoldHolding
        ? `Folding ×${game.foldPending}… release <kbd>F</kbd> in the <b>gold</b>!`
        : game.isBurstFolding
          ? 'Creasing…'
          : stats.folds === 0
            ? '<kbd>Hold F</kbd> to fold · every beat adds a fold · release in the gold'
            : `<kbd>Hold F</kbd> fold more (stress ${Math.round(game.stress)}%) · <kbd>Space</kbd> aim`;
      el.foldText.textContent = 'Fold';
      el.foldKbd.textContent = 'Hold F';
      el.actionText.textContent = 'Aim';
    }
    el.actionKbd.textContent = game.phase === 'aiming' ? (game.storm.isActive ? 'Auto' : 'Hold Space') : 'Space';
    if (game.director.isActive) {
      el.prompt.innerHTML = '<kbd>Space</kbd> skip';
      el.actionText.textContent = 'Skip';
      el.actionKbd.textContent = 'Space';
    }
    document.body.dataset.phase = game.phase;
  };

  game.onStatsChanged = updateUI;
  game.onPhaseChange = () => updateUI();

  // ---------------------------------------------------------------------------
  // Per-frame HUD (focus ring, crease needle, wind, target label)
  // ---------------------------------------------------------------------------
  const v = new THREE.Vector3();
  const frame = () => {
    requestAnimationFrame(frame);
    if (game.isFoldHolding) {
      el.creaseNeedle.style.left = `${(game.foldPhase * 100).toFixed(1)}%`;
      const n = game.foldPending;
      if (el.creasePips.childElementCount !== n) {
        el.creasePips.innerHTML = '<i></i>'.repeat(n);
        el.creaseChain.textContent = `×${n}`;
        el.creaseHud.classList.toggle('lethal', game.stress + game.previewBurstStress('good') >= 100);
      }
    }

    // Paper Storm badge: charge while hunting, countdown while the volley runs.
    const storm = game.storm;
    el.stormBadge.dataset.state = storm.state;
    el.stormFill.style.width = `${(storm.charge * 100).toFixed(1)}%`;
    el.stormLabel.textContent = storm.isActive
      ? `Storm ×${STORM.scoreMult} · ${Math.max(0, storm.timeLeft).toFixed(1)} s`
      : storm.isReady ? 'Storm ready!' : 'Paper Storm';

    const kmh = game.wind.x * 3.6;
    el.windArrow.style.transform = `rotate(${kmh >= 0 ? 0 : 180}deg) scale(${0.8 + Math.min(1, Math.abs(kmh) / 18) * 0.6})`;
    el.windVal.textContent = `${Math.abs(kmh).toFixed(0)} km/h`;

    const aiming = game.phase === 'aiming';
    const lock = aiming ? game.getLockPosition() : null;
    if (lock) {
      v.copy(lock).project(game.camera);
      const onScreen = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      const x = (v.x * 0.5 + 0.5) * window.innerWidth;
      const y = (-v.y * 0.5 + 0.5) * window.innerHeight;
      // The boss HUD already names the boss; a floating label would collide with it.
      el.targetLabel.classList.toggle('hidden', !onScreen || !!game.boss);
      el.targetLabel.textContent = game.getTargetName();
      el.targetLabel.style.transform = `translate(${x}px, ${y - 70}px) translate(-50%, -100%)`;
    } else {
      el.targetLabel.classList.add('hidden');
    }
    // Focus ring sits on the marked target, or on the aimed path when nothing is marked.
    const aimPoint = aiming && game.isCharging ? game.getAimPoint() : null;
    if (aimPoint) {
      v.copy(aimPoint).project(game.camera);
      const onScreen = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      const x = (v.x * 0.5 + 0.5) * window.innerWidth;
      const y = (-v.y * 0.5 + 0.5) * window.innerHeight;
      el.focusRing.classList.toggle('hidden', !onScreen);
      if (game.isCharging) {
        el.focusRing.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
        el.focusOuter.style.transform = `scale(${game.focusScale.toFixed(3)})`;
        const perfect = game.focusScale <= FOCUS_PERFECT_SCALE;
        el.focusRing.classList.toggle('perfect', perfect);
        const acc = 1 - (game.focusScale - 1) / (FOCUS_MAX_SCALE - 1);
        el.focusLabel.textContent = perfect ? 'NOW!' : `${Math.round(acc * 100)}%`;
      }
    } else {
      el.focusRing.classList.add('hidden');
    }
  };
  requestAnimationFrame(frame);

  // ---------------------------------------------------------------------------
  // Input
  // ---------------------------------------------------------------------------
  // Fold button: hold to fold (same as F). Action button: Aim / hold to focus & throw / Skip.
  const press = (btn: HTMLElement, down: () => void, up: () => void) => {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      // Cinematic: input is locked, any button just skips.
      if (game.director.isActive) { game.director.skip(); updateUI(); return; }
      try { btn.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
      down();
      updateUI();
    });
    btn.addEventListener('pointerup', () => { up(); updateUI(); });
    btn.addEventListener('pointercancel', () => { up(); updateUI(); });
  };
  press(el.foldBtn, () => game.beginFoldHold(), () => game.releaseFoldHold());
  press(el.actionBtn, () => {
    if (game.phase === 'flying') game.fastResetFlight();
    else if (game.phase === 'folding') game.enterAimingMode();
    else game.startChargingShot();
  }, () => { if (game.isCharging) game.releaseChargeShot(); });

  // Canvas: drag aims (mouse and touch), the wheel sets power. Presses never start a focus charge.
  const canvas = game.renderer.domElement;
  let drag: { id: number; x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (e: PointerEvent) => {
    if (introActive || anyModalOpen()) return;
    if (game.director.isActive) {
      if (e.pointerType !== 'mouse') game.director.skip();
      return;
    }
    if (game.phase === 'flying') {
      if (e.pointerType !== 'mouse') game.fastResetFlight();
      return;
    }
    if (game.phase !== 'aiming') return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    try { canvas.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
  });
  canvas.addEventListener('pointermove', (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    game.dragAim(e.clientX - drag.x, e.clientY - drag.y);
    drag.x = e.clientX;
    drag.y = e.clientY;
  });
  const endDrag = (e: PointerEvent) => { if (drag && e.pointerId === drag.id) drag = null; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('wheel', (e: WheelEvent) => {
    if (game.phase !== 'aiming') return;
    e.preventDefault();
    game.adjustPower(e.deltaY < 0 ? 5 : -5);
  }, { passive: false });

  // Material pill: same as U. Locked: a little nudge instead of a silent no-op.
  const swapMaterial = () => {
    if (!game.isFoilUnlocked()) {
      el.material.classList.remove('nudge');
      void el.material.offsetWidth;
      el.material.classList.add('nudge');
      return;
    }
    game.toggleMaterial();
  };
  // pointerdown keeps focus off the button, so Space never "clicks" it while aiming.
  el.material.addEventListener('pointerdown', (e) => e.preventDefault());
  el.material.addEventListener('click', () => { swapMaterial(); updateUI(); });

  let iAimTimer: number | undefined;
  const flashIAim = () => {
    let gag = document.getElementById('iaim-gag');
    if (!gag) {
      gag = document.createElement('div');
      gag.id = 'iaim-gag';
      gag.className = 'iaim-gag';
      document.body.appendChild(gag);
    }
    gag.textContent = 'iAim: OFF';
    gag.classList.add('visible');
    window.clearTimeout(iAimTimer);
    iAimTimer = window.setTimeout(() => {
      gag!.textContent = 'iAim: ON (it only helps on Perfect Focus, but it knows best)';
      iAimTimer = window.setTimeout(() => gag!.classList.remove('visible'), 700);
    }, 600);
  };

  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
      game.keysPressed[e.code] = true;
      return;
    }
    // Held modifiers for aiming (W/S power, Shift fine aim).
    if (['KeyW', 'KeyS', 'ShiftLeft', 'ShiftRight'].includes(e.code)) game.keysPressed[e.code] = true;
    if (introActive) {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        startGame();
      }
      return;
    }
    // Cinematic: input is locked. Space / Enter / Esc skip, everything else waits.
    if (game.director.isActive && !anyModalOpen()) {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        if (!e.repeat) game.director.skip();
        updateUI();
      } else if (e.code === 'KeyM' || e.code === 'KeyK') {
        toggle(e.code === 'KeyM' ? el.drawer : el.keymapModal);
      }
      return;
    }
    if (e.code === 'Escape') {
      if (anyModalOpen()) { closeAll(); return; }
      if (game.phase === 'flying') game.fastResetFlight();
      else if (game.isCharging) game.cancelChargingShot();
      else if (game.isFoldHolding) game.releaseFoldHold();
      else if (game.phase === 'aiming') game.enterFoldingMode();
      updateUI();
      return;
    }
    if (e.code === 'KeyM') { toggle(el.drawer); return; }
    if (e.code === 'KeyK') { toggle(el.keymapModal); return; }
    if (anyModalOpen()) return;

    switch (e.code) {
      // Space: table → aim view · aim view → hold to focus, release to throw · flight → skip.
      case 'Space':
        e.preventDefault();
        if (e.repeat) return;
        if (game.phase === 'flying') game.fastResetFlight();
        else if (game.phase === 'folding') game.enterAimingMode();
        else game.startChargingShot();
        break;
      // F: always "fold". Hold to stack folds on the beat, release to crease (see keyup).
      case 'KeyF':
        e.preventDefault();
        if (e.repeat) return;
        game.beginFoldHold();
        break;
      case 'KeyT':
        e.preventDefault();
        if (game.phase === 'folding') game.enterAimingMode();
        game.cycleTarget(1);
        break;
      case 'KeyR':
        e.preventDefault();
        game.retryCurrentLevel();
        break;
      case 'KeyC':
        game.resetCameraLook();
        break;
      case 'KeyU':
        swapMaterial();
        break;
      case 'KeyA':
        game.toggleAutoAim();
        flashIAim();
        break;
      case 'KeyB':
        game.summonBoss();
        break;
    }
    updateUI();
  });

  window.addEventListener('keyup', (e: KeyboardEvent) => {
    if (e.code in game.keysPressed) game.keysPressed[e.code] = false;
    if (e.code === 'KeyF' && game.isFoldHolding) {
      e.preventDefault();
      game.releaseFoldHold();
      updateUI();
    }
    if (e.code === 'Space' && game.isCharging) {
      e.preventDefault();
      game.releaseChargeShot();
      updateUI();
    }
  });

  // Losing focus mid-hold must not leave a key "stuck": release what is held.
  window.addEventListener('blur', () => {
    for (const k of Object.keys(game.keysPressed)) game.keysPressed[k] = false;
    if (game.isFoldHolding) game.releaseFoldHold();
    if (game.isCharging) game.cancelChargingShot();
    updateUI();
  });

  updateUI();
});
