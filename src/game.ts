import * as THREE from 'three';
import confetti from 'canvas-confetti';
import { Environment } from './models/environment';
import { BirdManager } from './models/birds';
import type { BirdData } from './models/birds';
import { PaperSheet } from './models/paper';
import type { CreaseQuality, OrigamiArchetype } from './models/paper';
import type { SpecialTarget } from './models/biomes/types';
import { sound } from './sound';
import { CampaignProgressManager, finaleLevel, firstLevel, getLevel, nextMainLevel } from './levels';
import type { CampaignLevel } from './levels';
import { PostFX } from './postfx';
import { isFastRenderMode } from './renderQuality';
import { SKY_PRESETS } from './sky';
import type { SkyPreset } from './sky';
import { FXSystem } from './fx';
import type { BossController } from './boss';
import { GameClock } from './game/clock';
import { CameraRig } from './game/cameraRig';
import { CreaseChain, MAX_FOLDS } from './game/creaseChain';
import { FocusLock } from './game/focusLock';
import { BossEncounter } from './game/bossEncounter';
import type { BossAmmo } from './game/bossArsenal';
import { Atmosphere } from './game/atmosphere';
import { WindField } from './game/wind';
import { LockOnReticle } from './game/aim';
import { FoldBurst } from './game/foldBurst';
import { collectTargets, pickTargetAt, listenForTaps, findBirdContact, specialsInReach } from './game/targeting';
import type { ContactQuery } from './game/targeting';
import { FlockSwarm, SWARM_CHAIN_RADIUS } from './game/flock';
import type { SwarmBird } from './game/flock';
import { DartVolley, DART_RADIUS } from './game/autoDart';
import type { Dart } from './game/autoDart';
import { HitChain } from './game/hitChain';
import { PaperStorm, STORM } from './game/paperStorm';
import type { StormChargeSource } from './game/paperStorm';
import { birdWeight, specialWeight, foldPunch, SWARM_WEIGHT } from './game/juice';
import type { GamePhase, TargetItem, GameState, GameEvent } from './game/types';
import { CinematicDirector } from './cinematicDirector';
import { buildLevelIntro } from './game/levelIntro';
import { FoldtalityTakedown } from './game/foldtalityTakedown';
import { CreditsParade } from './creditsParade';
import type { CreditsOptions } from './creditsParade';
import { creditsMusic } from './audio/creditsMusic';

export { foldStress, STRESS_QUALITY_MULT, MAX_FOLDS } from './game/creaseChain';
export { FoldBurst } from './game/foldBurst';
export { FOCUS_PERIOD, FOCUS_MAX_SCALE, FOCUS_PERFECT_SCALE } from './game/focusLock';
export { HIT_CHAIN_WINDOW } from './game/hitChain';
export { STORM } from './game/paperStorm';

export type { GamePhase, TargetItem, GameState, BannerTone, GameEvent } from './game/types';

const ARCHETYPE_DAMAGE: Record<Exclude<OrigamiArchetype, 'rocket'>, number> = { sheet: 1, glider: 1, dart: 2, comet: 3 };
/** Paper Rocket (GIMME-95): extra boss damage on top of what the folds give. */
const ROCKET_DAMAGE_BONUS = 1;
/**
 * Solid targets (non-swarm birds, bonus targets) one rocket flight can hit: it hits up to 2 and
 * punches through 1; the last hit stops it. Swarm birds don't count against this budget.
 */
const ROCKET_SOLID_HITS = 2;
const ROCKET_MAX_FLIGHT = 2.2;

/** Manual aim limits and feel. */
export const AIM = {
  pitchMin: 5, pitchMax: 85, yawMax: 88,
  powerMin: 30, powerMax: 100,
  /** Degrees per dragged pixel. */
  dragSensitivity: 0.12,
  /** Degrees per second for arrow keys, percent per second for W/S. */
  keySpeed: 40, powerKeySpeed: 60
};

/** Perfect Focus homing: how far off the preview path (relative to target distance) iAim still catches a target. */
const HOMING_CONE_MARKED = 0.35;
const HOMING_CONE_ANY = 0.22;
const PERFECT_HOMING = 1.25;
/** Delay before the camera swings from the table to the aim view after a fold burst. */
const AUTO_AIM_DELAY_MS = 450;
/** Paper Storm auto-dart muzzle speed (m/s at 100 % power) and spread (degrees). */
const DART_SPEED = 36;
const DART_SPREAD_DEG = 2.6;
/** Every n-th auto-dart that reaches the boss chips off one point of damage. */
const DART_BOSS_CHIP = 3;

export class FoldtalityGame {
  private container: HTMLElement;
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;
  public rig: CameraRig;
  public clock = new GameClock();
  public renderer: THREE.WebGLRenderer;
  /** `?fast=1` test mode: no shadows, IBL or post passes (see renderQuality.ts). */
  public readonly fastRender = isFastRenderMode();
  public postfx: PostFX;
  public fx: FXSystem;
  public atmosphere: Atmosphere;
  public windField: WindField;
  get preset(): SkyPreset { return this.atmosphere.preset; }

  public environment: Environment;
  public birdManager: BirdManager;
  public paper: PaperSheet;
  /** Instanced ambient flock (L1/L2): chain reactions in the sky. */
  public readonly flock: FlockSwarm;
  /** Paper Storm auto-darts. */
  public readonly darts: DartVolley;
  /** 1.4 s hit chain: the score multiplier lives in the world, not in the fold meter. */
  public readonly hitChain = new HitChain();
  /** Paper Storm frenzy: hits charge it, full = 4 s of auto-darts at ×2. */
  public readonly storm = new PaperStorm();
  public readonly encounter: BossEncounter;
  /** Keyframed camera shots with letterbox and Space skip (level intro, FOLDTALITY takedown). */
  public readonly director: CinematicDirector;
  /** FOLDTALITY finisher: at 1-2 boss HP a Paper Rocket flies a slow-mo shot into the hinge. */
  public readonly takedown: FoldtalityTakedown;
  /** In-game credits (GIMME-111): the 5-world parade to the credits theme. */
  public readonly credits: CreditsParade;
  /** The current flight is a Paper Rocket. */
  public rocketFlight = false;
  /** Solid hits left on the current rocket flight; above 1 the rocket punches through. */
  private rocketSolidLeft = 0;
  private rocketHits = new Set<string>();
  /** Bossfight 2.0 (GIMME-99): ammo of the next throw at the boss (null outside the boss level). */
  get bossAmmo(): BossAmmo | null { return this.boss ? this.encounter.arsenal.ammo : null; }

  /** Active boss controller (null outside the boss level). */
  get boss(): BossController | null { return this.encounter.controller; }

  public phase: GamePhase = 'folding';
  /** iAim is a UI running gag now: always "on", it only steers on a Perfect Focus throw. */
  public autoAim = true;
  /** Target Perfect Focus homing steers to on the current throw (null = unassisted). */
  public homingTarget: TargetItem | null = null;
  public targetedBird: BirdData | null = null;
  public currentTarget: TargetItem | null = null;
  private reticle: LockOnReticle;

  public pitchDeg = 32;
  public yawDeg = 0;
  public powerPercent = 80;
  public keysPressed: Record<string, boolean> = {};
  public isManualAiming = false;
  public foldYawOffset = 0;
  public foldPitchOffset = 0;

  public isChaosSpectating = false;
  private trailTimer = 0;

  // Fold mechanics (Fold Burst timing, Crease Chain + tear stress) and fire mechanics (Focus Lock).
  public readonly crease = new CreaseChain();
  public readonly burst = new FoldBurst();
  private foldQueue = 0;
  private foldQueueQuality: CreaseQuality = 'good';
  private foldToken = 0;
  private autoAimTimer: number | null = null;
  private lastPending = 0;
  public readonly focus = new FocusLock();
  public lastShotAccuracy = 0.5;
  public lastShotPerfect = false;

  get wind(): THREE.Vector3 { return this.windField.wind; }

  // Flight bookkeeping
  public flightDuration = 0;
  private hitTargetThisFlight = false;
  /** A solid target (bird, special) stopped the sheet; no more contacts this flight. */
  private flightLocked = false;
  /** Swarm birds the current throw can still punch through. */
  public pierceLeft = 0;
  private bossDartHits = 0;
  private dartTrailFlip = false;
  private hitEndFlightTimer: number | null = null;
  private flightResetTimer: number | null = null;
  private isResettingCam = false;

  public state: GameState = { score: 0, birdsHitCount: 0, bestCombo: 0, currentCombo: 0, paperCount: 1 };

  // Campaign
  public currentLevel: CampaignLevel | null = null;
  public levelSheetsRemaining = 0;
  public levelSheetsUsed = 0;
  public levelTargetsHit = 0;
  public levelObjectiveMet = false;
  public levelMaxFoldsUsed = 0;
  public levelScoreStart = 0;
  public levelFocusPerfects = 0;
  public levelEnded = false;

  public static readonly FOIL_UNLOCK_SCORE = CampaignProgressManager.FOIL_UNLOCK_SCORE;
  /** Foil reached 1,500 pts once (persisted in the campaign save, survives reloads). */
  private foilUnlocked = false;

  public onStatsChanged?: () => void;
  public onPhaseChange?: (phase: GamePhase) => void;
  public onEvent?: (e: GameEvent) => void;

  private lastTime = 0;
  private focusY = 0.4;
  private inMist = false;

  // Facade accessors: the HUD and tests read and write these directly.
  /** F is held: a fold burst is stacking. */
  get isFoldHolding() { return this.burst.isHolding; }
  /** Folds a release right now would crease. */
  get foldPending() { return this.burst.pending(); }
  /** Position inside the current beat (0..1). */
  get foldPhase() { return this.burst.phase(); }
  /** A released burst is still creasing on the table. */
  get isBurstFolding() { return this.foldQueue > 0 || this.paper.isFolding; }
  get chain() { return this.crease.chain; }
  set chain(v: number) { this.crease.chain = v; }
  get bestChain() { return this.crease.bestChain; }
  get stress() { return this.crease.stress; }
  set stress(v: number) { this.crease.stress = v; }
  get isCharging() { return this.focus.isCharging; }
  get focusTime() { return this.focus.focusTime; }
  get focusScale() { return this.focus.focusScale; }

  constructor(container: HTMLElement) {
    this.container = container;
    this.scene = new THREE.Scene();

    this.rig = new CameraRig(window.innerWidth / window.innerHeight);
    this.camera = this.rig.camera;

    this.renderer = new THREE.WebGLRenderer({ antialias: !this.fastRender, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(this.fastRender ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.fastRender;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.container.appendChild(this.renderer.domElement);

    this.postfx = new PostFX(this.renderer, this.scene, this.camera);
    this.atmosphere = new Atmosphere(this.scene, this.renderer, this.postfx);
    this.fx = new FXSystem(this.scene, this.camera);

    this.environment = new Environment(this.scene);
    this.birdManager = new BirdManager(this.scene);
    this.paper = new PaperSheet(this.scene);
    this.flock = new FlockSwarm(this.scene);
    this.flock.onChainKnock = (bird) => this.onSwarmHit(bird, 'chain');
    this.darts = new DartVolley(this.scene);
    this.encounter = new BossEncounter(this);
    this.director = new CinematicDirector(this.rig);
    this.takedown = new FoldtalityTakedown(this);
    // Every listener (HUD, credits, tests) hears shot changes through the event bus.
    this.director.onChange = (active, shot) => this.emit({ type: 'cinematic', state: active ? 'start' : 'end', shotId: shot.id });
    this.credits = new CreditsParade(this);
    this.paper.onHeavyFold = (folds) => {
      this.addTrauma(folds >= 9 ? 0.5 : 0.3);
      this.environment.shakeMug(folds >= 9 ? 1.6 : 1.1);
    };

    this.reticle = new LockOnReticle(this.scene);
    this.windField = new WindField(this.scene);

    window.addEventListener('resize', this.onWindowResize.bind(this));
    // Short tap on a target marks it (reticle + preferred Perfect Focus target). Drags aim (see main.ts).
    listenForTaps(() => this.phase === 'aiming', (x, y) => {
      const t = pickTargetAt(this.getAllTargets(), this.camera, x, y);
      if (t) this.selectTarget(t);
    });
    this.syncFoilUnlock();
    this.startCampaignLevel(firstLevel().id);

    this.lastTime = performance.now();
    requestAnimationFrame(this.animate.bind(this));
  }

  // ---------------------------------------------------------------------------
  // Setup
  // ---------------------------------------------------------------------------

  /** @internal used by game modules */
  public emit(e: GameEvent) {
    this.onEvent?.(e);
  }

  /** @internal used by game modules */
  public stats() {
    this.onStatsChanged?.();
  }

  // ---------------------------------------------------------------------------
  // Juice helpers
  // ---------------------------------------------------------------------------

  public addTrauma(amount: number) {
    this.rig.addTrauma(amount);
  }

  /** @internal used by game modules */
  public freeze(seconds: number) {
    this.clock.freeze(seconds);
  }

  /** @internal used by game modules */
  public schedule(fn: () => void, ms: number): number {
    return this.clock.schedule(fn, ms);
  }

  /** @internal used by game modules */
  public slowMo(scale: number, seconds: number) {
    this.clock.slowMo(scale, seconds);
  }

  // ---------------------------------------------------------------------------
  // Targets
  // ---------------------------------------------------------------------------

  public getAllTargets(): TargetItem[] {
    return collectTargets(this.birdManager, this.environment);
  }

  public getTargetName(): string {
    if (this.currentTarget) return this.currentTarget.name;
    if (this.targetedBird) return this.targetedBird.title;
    return '';
  }

  public selectTarget(target: TargetItem) {
    this.currentTarget = target;
    this.targetedBird = target.bird ?? null;
    sound.playLockOn();
    this.stats();
  }

  public cycleTarget(direction = 1) {
    const targets = this.getAllTargets();
    if (targets.length === 0) return;
    let idx = -1;
    if (this.currentTarget) idx = targets.findIndex((t) => t.id === this.currentTarget!.id);
    else if (this.targetedBird) idx = targets.findIndex((t) => t.bird === this.targetedBird);
    this.selectTarget(targets[(idx + direction + targets.length) % targets.length]);
  }

  /** Current lock position (updates every frame for moving specials like the blimp). */
  public getLockPosition(): THREE.Vector3 | null {
    if (this.targetedBird && this.targetedBird.alive) {
      if (this.targetedBird.type === 'iphone_duo' && this.boss && this.boss.phase >= 2) return this.boss.weakSpotPosition();
      return this.targetedBird.mesh.position;
    }
    if (this.currentTarget?.special) return this.currentTarget.special.getPosition();
    return null;
  }

  // ---------------------------------------------------------------------------
  // Mode switching
  // ---------------------------------------------------------------------------

  /** Table → aim view. No auto-lock: the player aims; a marked target only gets the reticle. */
  public enterAimingMode() {
    if (this.director.isActive) return;
    if (this.phase === 'flying' || this.isBurstFolding || this.isFoldHolding || this.levelEnded) return;
    this.cancelAutoAim();
    this.isChaosSpectating = false;
    this.phase = 'aiming';
    this.isManualAiming = false;
    this.foldYawOffset = 0;
    this.foldPitchOffset = 0;

    if (!this.currentLevel?.isFinale && this.paper.folds >= 11) this.birdManager.ensureSatelliteSpawned();
    if (this.targetedBird && !this.targetedBird.alive) {
      this.targetedBird = null;
      this.currentTarget = null;
    }

    this.paper.setSlingshotVisible(true);
    this.paper.updateTrajectory(this.pitchDeg, this.yawDeg, this.powerPercent);
    this.onPhaseChange?.(this.phase);
    this.maybeBreakStorm();
    this.stats();
  }

  public enterFoldingMode() {
    if (this.phase === 'flying' || this.storm.isActive) return;
    this.cancelFocus();
    this.paper.hideTrajectory();
    this.isChaosSpectating = false;
    this.phase = 'folding';
    this.paper.setSlingshotVisible(false);
    this.reticle.hide();
    this.foldYawOffset = 0;
    this.foldPitchOffset = 0;
    this.isManualAiming = false;
    this.onPhaseChange?.(this.phase);
    this.stats();
  }

  public resetCameraLook() {
    this.foldYawOffset = 0;
    this.foldPitchOffset = 0;
    this.isManualAiming = false;
    this.isChaosSpectating = false;
    if (this.phase === 'aiming') this.enterFoldingMode();
    else this.stats();
  }

  /** iAim is a running gag: it can never be turned off, and it only ever helps on a Perfect Focus. */
  public toggleAutoAim(): boolean {
    this.autoAim = true;
    return true;
  }

  public isFoilUnlocked(): boolean {
    return this.foilUnlocked;
  }

  /** Re-read the persisted foil unlock (start-up, campaign reset) and show/hide the foil box. */
  public syncFoilUnlock() {
    this.foilUnlocked = CampaignProgressManager.isFoilUnlocked() || this.state.score >= FoldtalityGame.FOIL_UNLOCK_SCORE;
    if (this.foilUnlocked) CampaignProgressManager.unlockFoil();
    if (!this.foilUnlocked && this.paper.materialType === 'foil') {
      this.paper.materialType = 'paper';
      this.paper.rebuildMesh();
    }
    this.environment.setFoilUnlocked(this.foilUnlocked);
    this.stats();
  }

  /** First time the score reaches 1,500: unlock foil for good, reveal the box, tell the HUD. */
  private checkFoilUnlock() {
    if (this.foilUnlocked || this.state.score < FoldtalityGame.FOIL_UNLOCK_SCORE) return;
    this.foilUnlocked = true;
    CampaignProgressManager.unlockFoil();
    this.environment.setFoilUnlocked(true);
    sound.playFoilCrinkle(1);
    this.emit({ type: 'foil-unlocked' });
  }

  public toggleMaterial(): 'paper' | 'foil' {
    if (this.phase === 'flying' || this.paper.isFolding || !this.isFoilUnlocked()) return this.paper.materialType;
    this.paper.materialType = this.paper.materialType === 'paper' ? 'foil' : 'paper';
    this.paper.rebuildMesh();
    if (this.paper.materialType === 'foil') sound.playFoilCrinkle(this.paper.folds);
    else sound.playNewPaper();
    this.stats();
    return this.paper.materialType;
  }

  // ---------------------------------------------------------------------------
  // Folding: Crease Chain + tear risk
  // ---------------------------------------------------------------------------

  /**
   * F down: start a Fold Burst. From the aim view this goes back to the table first,
   * so F always means "fold".
   */
  public beginFoldHold(now = performance.now()): boolean {
    if (this.phase === 'flying' || this.paper.isFlying || this.levelEnded || this.director.isActive) return false;
    if (this.isBurstFolding || this.isFoldHolding) return false;
    // Paper Storm: no folding needed (or allowed) while the volley runs.
    if (this.storm.isActive) return false;
    if (this.phase === 'aiming') this.enterFoldingMode();
    if (this.paper.folds >= MAX_FOLDS) {
      this.emit({ type: 'banner', title: 'MAXIMUM DENSITY', sub: 'This sheet cannot physically fold any further. Throw it!', tone: 'info', duration: 1800 });
      return false;
    }
    this.cancelAutoAim();
    this.burst.begin(this.paper.folds, MAX_FOLDS, this.chain, now);
    this.lastPending = 1;
    sound.playPaperNoise(0.05, 0.12);
    this.emit({ type: 'fold-hold', beatMs: this.burst.beatMs, perfectStart: this.burst.perfectStart, goodStart: this.burst.goodStart });
    this.stats();
    return true;
  }

  /** F up: crease every pending fold of the burst with one graded quality. */
  public releaseFoldHold(now = performance.now()): boolean {
    if (!this.burst.isHolding) return false;
    const { count, quality } = this.burst.release(now);
    this.emit({ type: 'fold-burst', count, quality, chain: quality === 'perfect' ? this.chain + count : quality === 'imperfect' ? 0 : this.chain });
    // 3 Perfect releases in a row ignite the Paper Rocket once the burst has creased (max once per sheet).
    const ignite = this.crease.registerRelease(quality);
    this.runFoldBurst(count, quality, ignite);
    return true;
  }

  /** Stress the next fold would add for a given quality (for HUD previews). */
  public previewStress(quality: CreaseQuality = 'good'): number {
    return this.crease.preview(this.paper.folds, quality);
  }

  /** Stress the burst being held would add if released now as `quality`. */
  public previewBurstStress(quality: CreaseQuality = 'good'): number {
    const n = this.isFoldHolding ? this.foldPending : 1;
    return this.crease.previewBurst(this.paper.folds, n, quality);
  }

  private runFoldBurst(count: number, quality: CreaseQuality, ignite = false) {
    const token = ++this.foldToken;
    this.foldQueue = count;
    this.foldQueueQuality = quality;
    const next = () => {
      if (token !== this.foldToken) return;
      if (this.foldQueue <= 0) {
        if (ignite) this.igniteRocket();
        this.onBurstDone();
        return;
      }
      this.foldQueue--;
      const last = this.foldQueue === 0;
      const ok = this.executeFold(this.foldQueueQuality, next, count > 1 ? 0.6 : 1, !last);
      if (!ok) this.foldQueue = 0;
    };
    next();
  }

  /** Burst creased: swing to the aim view on its own unless the player starts another burst. */
  private onBurstDone() {
    this.stats();
    if (this.phase !== 'folding' || this.levelEnded || this.paper.folds === 0) return;
    this.cancelAutoAim();
    this.autoAimTimer = this.clock.schedule(() => {
      this.autoAimTimer = null;
      if (this.phase === 'folding' && !this.isFoldHolding && !this.isBurstFolding) this.enterAimingMode();
    }, AUTO_AIM_DELAY_MS);
  }

  /** Paper Rocket ignition on the table: smoke, flame, a sound punch. The next throw flies straight. */
  private igniteRocket() {
    if (this.paper.rocketArmed || this.paper.folds === 0) return;
    this.paper.rocketArmed = true;
    const pos = this.paper.mesh.position.clone().add(new THREE.Vector3(0, 0.12, 0));
    sound.playRocketIgnite();
    this.freeze(0.08);
    this.addTrauma(0.35);
    this.rig.setFovKick(5);
    this.postfx.flash(0xffb340, 0.28);
    this.postfx.inkFrame(0.14);
    this.fx.shockwave(pos, 0xff8a3d, 2.2, 0.45);
    this.fx.burst(pos, 0xff8a3d, 60, 3.2, 0.12);
    this.fx.burst(pos, 0xd9d2c6, 40, 1.6, 0.22);
    this.fx.floatText(pos.clone().add(new THREE.Vector3(0, 0.25, 0)), '🚀 ROCKET IGNITED', 'ft-gold ft-big', 1.2);
    this.emit({ type: 'rocket', state: 'armed' });
    this.emit({ type: 'banner', title: '🚀 PAPER ROCKET!', sub: '3 Perfect releases in a row. Next throw flies dead straight and pierces. Once per sheet.', tone: 'gold', duration: 2200 });
    this.stats();
  }

  private cancelAutoAim() {
    this.clock.cancel(this.autoAimTimer);
    this.autoAimTimer = null;
  }

  /** Drop a held or running burst (new sheet, Unfold Ray, restart). */
  private cancelFolding() {
    this.burst.cancel();
    this.foldQueue = 0;
    this.foldToken++;
    this.cancelAutoAim();
  }

  /**
   * One fold of the given quality (a burst runs this once per fold). Returns false when the
   * fold could not start or tore the sheet. `quiet` skips the float text (mid-burst folds).
   */
  public executeFold(quality: CreaseQuality = 'good', onDone?: () => void, durationScale = 1, quiet = false): boolean {
    if (this.paper.isFolding || this.paper.isFlying) return false;
    const outcome = this.crease.apply(quality, this.paper.folds);
    this.emit({ type: 'crease-result', quality, chain: outcome.chain });
    if (outcome.tear) {
      this.tearSheet();
      return false;
    }

    const paperPos = this.paper.mesh.position.clone().add(new THREE.Vector3(0, 0.08, 0));
    if (quality === 'perfect') {
      this.freeze(quiet ? 0.02 : 0.05);
      this.rig.setFovKick(quiet ? 1.2 : 2.5);
      this.fx.burst(paperPos, 0xffd34d, 18 + this.chain * 6, 2.2, 0.08);
      if (!quiet) this.fx.floatText(paperPos, this.chain >= 2 ? `PERFECT ×${this.chain}` : 'PERFECT', 'ft-gold', 0.9);
      sound.playChainNote(this.chain);
      if (!quiet && this.chain >= 3) this.postfx.inkFrame(0.07);
    } else if (quality === 'imperfect') {
      this.addTrauma(0.15);
      if (!quiet) this.fx.floatText(paperPos, 'SLOPPY', 'ft-bad', 0.8);
    }

    this.paper.fold(quality, () => {
      const folds = this.paper.folds;
      if (folds >= 11 && !this.currentLevel?.isFinale) {
        this.birdManager.ensureSatelliteSpawned();
        if (folds === 11) sound.playMacStartupChime();
      } else {
        this.birdManager.despawnSatellite();
      }
      this.fx.burst(this.paper.mesh.position.clone().add(new THREE.Vector3(0, 0.05, 0)), 0xffffff, 8 + folds * 2, 1.4, 0.05);
      this.stats();
      onDone?.();
    }, durationScale);
    return true;
  }

  /** Overfolded: the sheet rips apart. Costs a sheet in campaign levels. */
  private tearSheet() {
    const pos = this.paper.mesh.position.clone().add(new THREE.Vector3(0, 0.1, 0));
    sound.playTear();
    this.freeze(0.12);
    this.addTrauma(0.55);
    this.postfx.flash(0xffffff, 0.35);
    this.fx.burst(pos, 0xffffff, 90, 4, 0.12);
    this.birdManager.spawnPaperExplosion(pos, 'pigeon');
    this.cancelFolding();
    this.crease.resetSheet();
    if (this.currentLevel) {
      this.levelSheetsRemaining = Math.max(0, this.levelSheetsRemaining - 1);
      this.levelSheetsUsed++;
    }
    this.emit({ type: 'tear' });
    this.emit({ type: 'banner', title: 'RRRIP!', sub: 'Overfolded. The sheet tore under the stress. Fold cleaner to fold higher.', tone: 'fail', points: '−1 SHEET', duration: 2400 });
    this.paper.resetNewSheet();
    this.state.paperCount++;
    if (this.currentLevel && this.levelSheetsRemaining <= 0 && !this.levelObjectiveMet) {
      this.failLevel('no_sheets');
    }
    this.stats();
  }

  public resetNewSheet() {
    this.cancelFolding();
    this.crease.resetSheet();
    this.state.paperCount++;
    if (!this.isFoilUnlocked()) this.paper.materialType = 'paper';
    this.paper.resetNewSheet();
    this.birdManager.despawnSatellite();
    this.isChaosSpectating = false;
    this.hitTargetThisFlight = false;
    this.enterFoldingMode();
    this.stats();
  }

  // ---------------------------------------------------------------------------
  // Firing: Focus Lock
  // ---------------------------------------------------------------------------

  /** Accuracy 0..1 for a given ring scale. */
  public static accuracyForScale(scale: number): number {
    return FocusLock.accuracyForScale(scale);
  }

  /** Begin holding focus (Space down / touch down). */
  public startChargingShot(): boolean {
    if (this.paper.isFlying || this.paper.isFolding || this.levelEnded || this.director.isActive) return false;
    if (this.phase !== 'aiming' || this.storm.isActive) return false;
    this.focus.start();
    this.stats();
    return true;
  }

  /** Release focus and throw. */
  public releaseChargeShot(): boolean {
    if (!this.isCharging) return false;
    const { accuracy, perfect } = this.focus.release();
    this.lastShotAccuracy = accuracy;
    this.lastShotPerfect = perfect;
    if (perfect) {
      this.levelFocusPerfects++;
      sound.playFocusPerfect();
      this.freeze(0.06);
      this.rig.setFovKick(4);
      this.postfx.flash(0xfff3c4, 0.18);
      this.postfx.inkFrame(0.12);
    }
    sound.playSlingRelease();
    this.emit({ type: 'focus-release', accuracy: this.lastShotAccuracy, perfect });
    this.launchPaper(true);
    return true;
  }

  public cancelChargingShot() {
    this.focus.cancel();
    this.paper.setSlingshotPull(null, 0);
  }

  private cancelFocus() {
    if (this.isCharging) this.cancelChargingShot();
  }

  public resetAimState() {
    this.cancelFocus();
  }

  /**
   * Throw the sheet along the manual aim. Without a focus hold (e.g. the Throw button)
   * the throw uses a mid accuracy, so holding focus is always the better play.
   * Only a Perfect Focus lets iAim steer (homing) toward a target near the aimed path.
   */
  public launchPaper(fromFocus = false) {
    if (this.paper.isFlying || this.paper.isFolding || this.levelEnded || this.storm.isActive || this.director.isActive) return;
    if (this.phase === 'folding') {
      this.enterAimingMode();
      return;
    }
    if (!fromFocus) {
      this.lastShotAccuracy = 0.45;
      this.lastShotPerfect = false;
    }
    this.focus.isCharging = false;
    this.hitTargetThisFlight = false;
    this.flightLocked = false;
    this.pierceLeft = this.pierceCount();
    this.isChaosSpectating = false;
    this.phase = 'flying';
    this.flightDuration = 0;

    if (this.currentLevel) {
      this.levelSheetsRemaining = Math.max(0, this.levelSheetsRemaining - 1);
      this.levelSheetsUsed++;
      this.levelMaxFoldsUsed = Math.max(this.levelMaxFoldsUsed, this.paper.folds);
    }

    this.addTrauma(0.12 + this.paper.folds * 0.02);
    this.rig.kickFov(3);
    this.reticle.hide();
    this.rocketFlight = this.paper.rocketArmed;
    this.rocketHits.clear();
    // A rocket flies dead straight: no iAim homing. It punches through the swarm and up to 2 solid targets.
    this.homingTarget = this.lastShotPerfect && !this.rocketFlight ? this.pickHomingTarget() : null;
    if (this.homingTarget) {
      this.fx.floatText(this.paper.mesh.position.clone().add(new THREE.Vector3(0, 0.3, 0)), 'iAim™ ENGAGED', 'ft-gold', 0.9);
    }
    this.paper.hideTrajectory();
    this.paper.launch(this.pitchDeg, this.yawDeg, this.powerPercent);
    this.encounter.arsenal.onLaunch(this.rocketFlight);
    if (this.rocketFlight) {
      this.pierceLeft = 99;
      this.rocketSolidLeft = ROCKET_SOLID_HITS;
      sound.playRocketLaunch();
      this.rig.kickFov(6);
      this.addTrauma(0.3);
      this.fx.burst(this.paper.mesh.position.clone(), 0xff8a3d, 50, 4, 0.18);
      this.fx.burst(this.paper.mesh.position.clone(), 0xd9d2c6, 36, 2, 0.3);
      this.emit({ type: 'rocket', state: 'launched' });
      if (this.takedown.isReady) this.takedown.start();
    }
    this.onPhaseChange?.(this.phase);
    this.stats();
  }

  // ---------------------------------------------------------------------------
  // Hits & damage
  // ---------------------------------------------------------------------------

  /**
   * Fold power (GIMME-91): folds no longer multiply points. They buy punch instead:
   * a wider chain-reaction radius, more swarm birds pierced per throw and more boss damage.
   * Clean creases (crease chain) widen the radius a little too.
   */
  public chainRadius(folds = this.paper.folds): number {
    return Math.min(3.4, SWARM_CHAIN_RADIUS + folds * 0.14 + Math.min(3, this.chain) * 0.1);
  }

  /** Swarm birds one throw punches through before the sheet stops. */
  public pierceCount(folds = this.paper.folds): number {
    return 1 + Math.floor(folds / 3);
  }

  /** Base damage of the current throw against the boss (before shield / weak spot rules). */
  public shotDamage(): number {
    let dmg = ARCHETYPE_DAMAGE[this.paper.foldArchetype()];
    if (this.paper.rocketArmed) dmg += ROCKET_DAMAGE_BONUS;
    if (this.lastShotPerfect) dmg += 1;
    if (this.chain >= 3) dmg += 1;
    if (this.paper.folds >= 6) dmg += 1;
    if (this.paper.folds >= 10) dmg += 1;
    return dmg;
  }

  /**
   * Score one hit: 1.4 s hit chain × Perfect Focus × foil × Paper Storm. Spawns the
   * points (and the chain multiplier) right at the hit point and charges the frenzy.
   * @internal also used by the boss encounter
   */
  public scoreHit(pos: THREE.Vector3, base: number, source: StormChargeSource, fromPaper = true): number {
    const mult = this.hitChain.hit();
    const focus = fromPaper && this.lastShotPerfect ? 1.5 : 1;
    const foil = this.paper.materialType === 'foil' ? 2 : 1;
    const storm = this.storm.scoreMult;
    const points = Math.round(base * mult * focus * foil * storm);
    this.state.score += points;
    this.checkFoilUnlock();
    this.state.currentCombo++;
    this.state.bestCombo = Math.max(this.state.bestCombo, this.state.currentCombo);

    const n = this.hitChain.count;
    const big = n >= 4 || base >= 1000;
    // Chains land many popups on one spot: scatter them a little so every number reads.
    if (n >= 2) pos = pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.6, (Math.random() - 0.3) * 1.0, 0));
    const cls = storm > 1 ? 'ft-storm' : focus > 1 ? 'ft-gold' : 'ft-hit';
    this.fx.floatText(pos, `+${points.toLocaleString('en-US')}`, `${cls}${big ? ' ft-big' : ''}`, 1.1);
    if (n >= 2) {
      const label = `CHAIN ×${n}${storm > 1 ? ' · STORM ×2' : ''}`;
      this.fx.floatText(pos.clone().add(new THREE.Vector3(0, 1.2, 0)), label, n >= 5 ? 'ft-chain ft-chain-hot' : 'ft-chain', 0.95);
      sound.playChainNote(Math.min(9, n));
    }
    if (this.storm.add(source)) this.onStormReady(pos);
    return points;
  }

  /**
   * Hit-stop, camera shake, FOV punch, sparks and ring for a hit of the given weight.
   * `cinematic` also swings the impact camera to the hit (off during Paper Storm, so the
   * aim view stays put).
   * @internal used by game modules
   */
  public impactJuice(pos: THREE.Vector3, weight: number, color: number, cinematic = true) {
    this.freeze(0.04 + weight * 0.1);
    this.addTrauma(0.18 + weight * 0.5);
    this.rig.kickFov(2 + weight * 6);
    this.postfx.kick(0.4 + weight * 1.1);
    this.postfx.flash(0xffffff, 0.08 + weight * 0.22);
    this.fx.burst(pos, color, 40 + Math.round(weight * 90), 8 + weight * 16, 0.45 + weight * 0.45);
    this.fx.shockwave(pos, color, 3 + weight * 9, 0.5);
    sound.playImpact(weight);
    if (cinematic) this.rig.impact(pos, 0.45 + weight * 0.4);
  }

  /** Light tick for a swarm bird: tiny hit-stop, a kick that scales with the chain. */
  private swarmJuice(pos: THREE.Vector3, color: number, direct: boolean) {
    const n = this.hitChain.count;
    const w = SWARM_WEIGHT + Math.min(0.12, n * 0.015);
    if (direct) this.freeze(0.025 + w * 0.05);
    this.addTrauma(0.05 + w * 0.4);
    this.rig.kickFov(1 + w * 6);
    this.fx.burst(pos, color, 16 + n * 2, 5 + w * 10, 0.3);
    if (n >= 3) this.fx.shockwave(pos, 0xffd34d, 1.5 + Math.min(4, n * 0.4), 0.35);
    sound.playPaperNoise(0.06, 0.1 + w * 0.3);
  }

  /** A swarm bird goes down (direct paper / dart hit, or knocked by a falling neighbour). */
  private onSwarmHit(bird: SwarmBird, via: 'paper' | 'dart' | 'chain') {
    if (this.phase === 'flying') this.hitTargetThisFlight = true;
    this.state.birdsHitCount++;
    const pos = bird.pos.clone();
    const source: StormChargeSource = via === 'chain' ? 'swarmChain' : 'swarm';
    this.scoreHit(pos, this.flock.scoreValue, source, via === 'paper');
    this.swarmJuice(pos, via === 'chain' ? 0xffb340 : 0xffd34d, via !== 'chain');
    this.stats();
  }

  /** Knock a swarm bird down with the given chain radius and score it. Returns false if it was not flying. */
  public hitSwarmBird(bird: SwarmBird, via: 'paper' | 'dart', impact: THREE.Vector3, radius = via === 'paper' ? this.chainRadius() : SWARM_CHAIN_RADIUS): boolean {
    if (!this.flock.knock(bird, impact, radius)) return false;
    this.onSwarmHit(bird, via);
    return true;
  }

  /** Big hits shake the flock around them: every swarm bird within the chain radius falls too. */
  private knockSwarmAround(pos: THREE.Vector3, radius: number, impact: THREE.Vector3) {
    for (const b of this.flock.hitTest(pos, radius)) this.hitSwarmBird(b, 'paper', impact, radius * 0.8);
  }

  private onBirdHit(bird: BirdData, fromPaper = true) {
    if (fromPaper) this.hitTargetThisFlight = true;
    const pos = bird.mesh.position.clone();
    const weight = Math.min(1, birdWeight(bird.type) + (fromPaper ? foldPunch(this.paper.folds) : 0) + (fromPaper && this.lastShotPerfect ? 0.1 : 0));
    this.impactJuice(pos, weight, bird.type === 'airplane' ? 0x6fc3ff : 0xffd34d, fromPaper && !this.storm.isActive);
    if (fromPaper) this.slowMo(0.3, 0.9);

    const heavy = bird.type === 'airplane' || bird.type === 'satellite';
    this.state.birdsHitCount++;
    const points = this.scoreHit(pos, bird.scoreValue, heavy ? 'heavy' : 'target', fromPaper);
    this.knockSwarmAround(pos, fromPaper ? this.chainRadius() + 1 : SWARM_CHAIN_RADIUS, fromPaper ? this.paper.velocity : new THREE.Vector3(0, -2, 0));

    if (this.currentLevel?.targetAction === 'hit_birds' && this.currentLevel.targetBirdTypes.includes(bird.type)) {
      this.levelTargetsHit++;
      if (this.levelTargetsHit >= this.currentLevel.requiredTargetCount) this.levelObjectiveMet = true;
    }

    if (heavy) {
      this.environment.triggerFaintingSheep();
      this.environment.triggerCarAlarm();
      if (this.currentLevel?.biome === 'garden' && fromPaper) this.isChaosSpectating = true;
    }

    confetti({ particleCount: fromPaper ? 70 : 30, spread: 75, origin: { y: 0.55 }, colors: ['#ff3b30', '#ffd700', '#4cd964', '#5ac8fa', '#5856d6'] });
    sound.playFaltality();

    const title = bird.type === 'satellite' ? 'ONE MORE THING!' : fromPaper && this.lastShotPerfect ? 'PERFECT FOLDTALITY!' : 'FOLDTALITY!';
    const sub = bird.type === 'airplane'
      ? 'Flight FL-404 is diverting to the lawn. Luggage everywhere.'
      : bird.type === 'satellite'
        ? 'You knocked the Keynote Satellite out of orbit with a sheet of paper.'
        : fromPaper
          ? `${bird.title} folded with a ${this.paper.folds}-fold ${this.paper.getStats().archetypeName}.`
          : `${bird.title} shredded by the Paper Storm.`;
    this.emit({ type: 'banner', title, sub, tone: fromPaper && this.lastShotPerfect ? 'gold' : 'hit', points: `+${points.toLocaleString('en-US')}`, duration: fromPaper ? 2600 : 1400 });
  }

  /**
   * A biome special (cat, grill, billboard, blimp, ...) reacted to a hit. Every special
   * feeds the same loop as a bird: points × hit chain, Paper Storm charge, a camera kick
   * scaled by its size and feedback at the hit point. `SpecialTarget` stays unchanged.
   */
  private onSpecialHit(st: SpecialTarget, base: number, fromPaper = true) {
    if (fromPaper) this.hitTargetThisFlight = true;
    const pos = st.getPosition().clone();
    const weight = Math.min(1, specialWeight(st.radius) + (fromPaper ? foldPunch(this.paper.folds) : 0));
    this.impactJuice(pos, weight, 0xffb340, fromPaper && !this.storm.isActive);
    if (fromPaper) this.slowMo(0.35, 0.7);
    const points = this.scoreHit(pos, base, 'special', fromPaper);
    this.knockSwarmAround(pos, fromPaper ? this.chainRadius() : SWARM_CHAIN_RADIUS, new THREE.Vector3(0, 2, 0));
    let pointsLabel = `+${points.toLocaleString('en-US')}`;
    if (this.currentLevel && st.bonusSheet) {
      this.levelSheetsRemaining++;
      pointsLabel += ' · +1 SHEET';
    }
    confetti({ particleCount: fromPaper ? 40 : 18, spread: 60, origin: { y: 0.6 }, colors: ['#ffb340', '#ff6b6b', '#4cd964'] });
    if (st.kind === 'car' && fromPaper) this.isChaosSpectating = true;
    this.emit({ type: 'banner', title: st.banner.title, sub: st.banner.sub, tone: 'hit', points: pointsLabel, duration: fromPaper ? 2600 : 1400 });
  }

  // ---------------------------------------------------------------------------
  // Paper Storm (frenzy)
  // ---------------------------------------------------------------------------

  private onStormReady(pos: THREE.Vector3) {
    this.fx.floatText(pos.clone().add(new THREE.Vector3(0, 2.4, 0)), 'PAPER STORM READY', 'ft-storm ft-big', 1.4);
    sound.playLevelUp();
    this.emit({ type: 'storm', state: 'ready' });
    // Already in the aim view (e.g. a hit that landed while aiming): break it right away.
    if (this.phase === 'aiming') this.maybeBreakStorm();
  }

  /** A full frenzy breaks at the next aim view: 4 s of auto-darts, no folding, ×2 points. */
  private maybeBreakStorm() {
    if (!this.storm.isReady || this.levelEnded || this.phase === 'flying') return;
    if (this.paper.isFolding || this.isFoldHolding || this.isBurstFolding) return;
    this.cancelFocus();
    this.storm.start();
    if (this.phase === 'folding') this.enterAimingMode();
    this.addTrauma(0.35);
    this.rig.kickFov(7);
    this.postfx.flash(0xffe3a3, 0.3);
    this.postfx.inkFrame(0.15);
    sound.playFaltality();
    this.emit({ type: 'storm', state: 'active' });
    this.emit({ type: 'banner', title: '🌪️ PAPER STORM!', sub: `${STORM.duration} s of rapid fire. No folding. Drag to steer the volley.`, tone: 'gold', points: `×${STORM.scoreMult} POINTS`, duration: 1600 });
    this.stats();
  }

  /**
   * Advance the frenzy (real time): fire auto-darts along the aim and end the storm.
   * @internal called every frame; public for tests
   */
  public tickStorm(realDelta: number) {
    const { fire, ended } = this.storm.update(realDelta);
    if (this.phase === 'aiming') for (let i = 0; i < fire; i++) this.fireDart();
    if (ended) this.onStormEnded();
  }

  private fireDart() {
    const spread = DART_SPREAD_DEG;
    const pitch = THREE.MathUtils.degToRad(this.pitchDeg + (Math.random() - 0.5) * spread);
    const yaw = THREE.MathUtils.degToRad(this.yawDeg + (Math.random() - 0.5) * spread * 1.6);
    const speed = DART_SPEED * (0.55 + 0.45 * this.powerPercent / 100);
    const vel = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(speed);
    const origin = this.paper.mesh.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.15, -0.2));
    this.darts.fire(origin, vel);
    this.rig.kickFov(0.8);
    this.addTrauma(0.03);
    sound.playPaperNoise(0.04, 0.08);
  }

  private onStormEnded() {
    this.emit({ type: 'storm', state: 'ended' });
    this.stats();
    if (!this.currentLevel || this.levelEnded) return;
    if (this.levelObjectiveMet) {
      this.levelEnded = true;
      this.clock.schedule(() => this.completeLevel(), 900);
    } else if (this.levelSheetsRemaining <= 0) {
      this.failLevel('no_sheets');
    }
  }

  /** Auto-dart contacts: swarm first (cheap, chains), then birds, then biome specials. */
  private resolveDarts() {
    this.dartTrailFlip = !this.dartTrailFlip;
    for (const d of this.darts.darts) {
      if (!d.alive) continue;
      if (this.dartTrailFlip) this.fx.trail(d.pos, 0xffd34d, 0.16);
      const swarm = this.flock.hitTest(d.pos, DART_RADIUS + 0.25);
      if (swarm.length) {
        this.hitSwarmBird(swarm[0], 'dart', d.vel);
        this.darts.kill(d);
        continue;
      }
      if (this.dartHitsBird(d) || this.dartHitsSpecial(d)) this.darts.kill(d);
    }
  }

  private dartQuery(d: Dart): ContactQuery {
    return {
      paperPos: d.pos,
      paperRadius: DART_RADIUS,
      tolerance: 0.4,
      exclusiveTarget: null,
      hitSphere: (b) => b.type === 'iphone_duo' && this.boss && this.boss.phase >= 2
        ? { pos: this.boss.weakSpotPosition(), radius: b.radius * 0.7 }
        : { pos: b.mesh.position, radius: b.radius }
    };
  }

  private dartHitsBird(d: Dart): boolean {
    const bird = findBirdContact(this.birdManager.birds, this.dartQuery(d));
    if (!bird) return false;
    if (bird.type === 'iphone_duo') {
      this.bossDartHits++;
      this.fx.burst(d.pos, 0xfff3d6, 10, 4, 0.25);
      if (this.bossDartHits % DART_BOSS_CHIP === 0) {
        this.encounter.onBossHit(bird, { pos: d.pos.clone(), velocity: d.vel.clone(), folds: 0, focusPerfect: false, baseDamage: 1, quiet: true });
      }
      return true;
    }
    if (this.birdManager.hitBird(bird, d.vel, 1)) this.onBirdHit(bird, false);
    this.stats();
    return true;
  }

  private dartHitsSpecial(d: Dart): boolean {
    for (const st of specialsInReach(this.environment.getSpecialTargets(), this.dartQuery(d))) {
      const pts = st.hit();
      if (pts > 0) {
        this.onSpecialHit(st, pts, false);
        this.stats();
        return true;
      }
    }
    return false;
  }

  // BossEncounterHost
  public markTargetHit() {
    this.hitTargetThisFlight = true;
  }

  public completeObjective() {
    this.levelObjectiveMet = true;
    this.levelTargetsHit = 1;
  }

  public unfoldTableSheet(): number {
    const lost = this.paper.folds;
    this.cancelFocus();
    this.cancelFolding();
    this.paper.resetNewSheet();
    this.crease.resetSheet();
    if (this.phase === 'aiming') this.enterFoldingMode();
    return lost;
  }

  /** TakedownHost: the rocket reached the hinge. */
  public finishBoss(pos: THREE.Vector3, velocity: THREE.Vector3) {
    const bird = this.boss?.boss;
    if (bird) this.encounter.foldtalityFinish(bird, pos, velocity);
    this.stats();
  }

  /**
   * Level intro flyover along the level's targets and bonus targets (GIMME-95). Plays once per
   * level; `force` replays it on request. Returns true if it started.
   */
  public playLevelIntro(force = false): boolean {
    const lvl = this.currentLevel;
    if (!lvl || this.levelEnded || this.director.isActive || this.phase === 'flying') return false;
    if (!force && CampaignProgressManager.hasSeenIntro(lvl.id)) return false;
    if (this.isFoldHolding || this.isBurstFolding) return false;
    // Mark only once the intro really plays, so a held F at level start doesn't eat it.
    CampaignProgressManager.markIntroSeen(lvl.id);
    this.cancelFocus();
    this.cancelAutoAim();
    if (this.phase === 'aiming') this.enterFoldingMode();
    const shot = buildLevelIntro(lvl, this.birdManager.birds, this.environment.getSpecialTargets(), this.rig.foldCamPos, () => this.stats());
    this.director.play(shot);
    this.stats();
    return true;
  }

  /**
   * Roll the credits (GIMME-111). `finale`: right after the boss, the world stays on the beaten
   * finale. `replay`: from the menus; afterwards the current level restarts cleanly.
   */
  public playCredits(opts: CreditsOptions = { trigger: 'replay' }): boolean {
    // From the menus only between throws; the finale trigger always rolls.
    if (opts.trigger === 'replay' && (this.paper.isFlying || this.storm.isActive)) return false;
    const levelId = this.currentLevel?.id ?? firstLevel().id;
    this.cancelFocus();
    this.cancelAutoAim();
    if (this.isFoldHolding) this.releaseFoldHold();
    if (this.phase === 'aiming') this.enterFoldingMode();
    this.credits.start({
      ...opts,
      onEnd: (skipped) => {
        if (opts.trigger === 'replay') this.startCampaignLevel(levelId);
        opts.onEnd?.(skipped);
        this.stats();
      }
    });
    this.stats();
    return true;
  }

  public summonBoss(): BirdData {
    const finale = finaleLevel();
    if (finale) this.startCampaignLevel(finale.id);
    return this.boss!.boss;
  }

  // ---------------------------------------------------------------------------
  // Flight resolution
  // ---------------------------------------------------------------------------

  public fastResetFlight() {
    if (this.phase !== 'flying' || this.takedown.isChasing) return;
    this.clock.cancel(this.hitEndFlightTimer);
    this.hitEndFlightTimer = null;
    this.clock.cancel(this.flightResetTimer);
    this.flightResetTimer = null;
    this.paper.isFlying = false;
    this.paper.velocity.set(0, 0, 0);
    this.isResettingCam = false;
    this.rig.clearImpact();
    this.handleFlightFinished(true);
  }

  private handleFlightFinished(isFast = false) {
    this.clock.cancel(this.hitEndFlightTimer);
    this.hitEndFlightTimer = null;
    if (this.isResettingCam && !isFast) return;
    this.isResettingCam = true;

    if (!this.hitTargetThisFlight) {
      this.state.currentCombo = 0;
      const isOverkillMiss = !isFast && this.paper.folds >= 5;
      if (isOverkillMiss) {
        const pos = this.paper.mesh.position.clone();
        this.impactJuice(pos, 0.7, 0xffa040);
        sound.playGroundImpact();
        if (this.currentLevel?.biome === 'garden') {
          this.environment.triggerCarAlarm();
          this.environment.triggerFaintingSheep();
          this.isChaosSpectating = true;
        }
        this.emit({ type: 'banner', title: '☄️ OVERKILL CRATER', sub: `A ${this.paper.folds}-fold missile just cratered the ground.`, tone: 'warn', duration: 2200 });
      } else if (!isFast) {
        this.fx.floatText(this.paper.mesh.position.clone(), 'MISS', 'ft-bad', 0.9);
      }
      if (!isFast) this.encounter.arsenal.onMiss(this.paper.mesh.position.clone());
    }
    this.encounter.arsenal.endFlight();

    this.stats();

    if (this.currentLevel && !this.levelEnded) {
      if (this.levelObjectiveMet) {
        const delay = this.rig.finaleTimer > 0 ? Math.ceil(this.rig.finaleTimer * 1000) : 900;
        this.levelEnded = true;
        this.clock.schedule(() => this.completeLevel(), delay);
        this.isResettingCam = false;
        if (this.rig.finaleTimer <= 0) this.scheduleReset(delay > 0 ? 400 : 0);
        return;
      }
      if (this.levelSheetsRemaining <= 0) {
        this.failLevel('no_sheets');
        this.isResettingCam = false;
        return;
      }
    }

    const bossActive = Boolean(this.boss?.alive);
    const delay = isFast ? 0 : this.isChaosSpectating ? 1500 : bossActive ? 350 : 300;
    this.scheduleReset(delay);
  }

  private scheduleReset(delay: number) {
    this.clock.cancel(this.flightResetTimer);
    const doReset = () => {
      this.flightResetTimer = null;
      this.state.paperCount++;
      if (!this.isFoilUnlocked()) this.paper.materialType = 'paper';
      this.paper.resetNewSheet();
      this.cancelFolding();
      this.crease.resetSheet();
      this.birdManager.despawnSatellite();
      if (this.targetedBird && !this.targetedBird.alive) {
        this.targetedBird = null;
        this.currentTarget = null;
      }
      this.isChaosSpectating = false;
      this.hitTargetThisFlight = false;
      this.flightLocked = false;
      this.rocketFlight = false;
      this.rig.clearImpact();
      this.phase = 'folding';
      this.isResettingCam = false;
      this.paper.setSlingshotVisible(false);
      this.onPhaseChange?.(this.phase);
      // A full frenzy breaks right here: straight into the aim view, darts flying.
      this.maybeBreakStorm();
      this.stats();
    };
    if (delay === 0) doReset();
    else this.flightResetTimer = this.clock.schedule(doReset, delay);
  }

  private completeLevel() {
    const lvl = this.currentLevel;
    if (!lvl) return;
    const scoreDelta = Math.max(0, this.state.score - this.levelScoreStart);
    const stars = lvl.checkStars({
      objectiveMet: true,
      sheetsUsed: this.levelSheetsUsed,
      maxSheets: lvl.maxSheets,
      perfectCreases: this.paper.perfectCreaseCount,
      bestChain: this.bestChain,
      focusPerfects: this.levelFocusPerfects,
      rayInterrupts: this.boss?.rayInterrupts ?? 0,
      score: scoreDelta
    });
    const { isNewRecord, newlyUnlockedLevel } = CampaignProgressManager.saveLevelCompletion(lvl.id, stars, scoreDelta);
    // The result screen takes over: no letterbox left on top of it.
    this.director.stop();
    sound.playLevelVictoryFanfare();
    this.emit({ type: 'level-complete', level: lvl, stars, score: scoreDelta, isNewRecord, newlyUnlocked: newlyUnlockedLevel });
  }

  private failLevel(reason: string) {
    if (!this.currentLevel || this.levelEnded) return;
    this.levelEnded = true;
    this.director.stop();
    sound.playLevelFailed();
    const lvl = this.currentLevel;
    this.clock.schedule(() => this.emit({ type: 'level-failed', level: lvl, reason }), 700);
  }

  // ---------------------------------------------------------------------------
  // Campaign
  // ---------------------------------------------------------------------------

  public startCampaignLevel(levelId: string) {
    const lvl = getLevel(levelId);
    if (!lvl) {
      console.warn(`Unknown campaign level "${levelId}"`);
      return;
    }
    // A restart must not inherit the previous run's finale, fail or reset timers.
    this.clock.cancelAll();
    this.flightResetTimer = null;
    this.hitEndFlightTimer = null;
    this.credits.cancel();
    this.director.stop();
    this.takedown.reset();
    this.rocketFlight = false;

    this.currentLevel = lvl;
    this.levelSheetsRemaining = lvl.maxSheets;
    this.levelSheetsUsed = 0;
    this.levelTargetsHit = 0;
    this.levelObjectiveMet = false;
    this.levelMaxFoldsUsed = 0;
    this.levelFocusPerfects = 0;
    this.levelScoreStart = this.state.score;
    this.levelEnded = false;
    this.hitTargetThisFlight = false;
    this.flightLocked = false;
    this.pierceLeft = 0;
    this.bossDartHits = 0;
    this.isChaosSpectating = false;
    this.isResettingCam = false;
    this.rig.clearImpact();
    this.rig.clearFinale();
    this.cancelFolding();
    this.crease.resetLevel();
    this.hitChain.reset();
    if (this.storm.state !== 'charging' || this.storm.charge > 0) this.emit({ type: 'storm', state: 'ended' });
    this.storm.reset();
    this.darts.clear();
    this.focus.isCharging = false;
    this.homingTarget = null;
    this.targetedBird = null;
    this.currentTarget = null;
    this.clock.reset();
    this.fx.clear();

    this.environment.setBiome(lvl.biome);
    this.atmosphere.apply(SKY_PRESETS[lvl.sky]);
    this.birdManager.loadLevelSpawns([...lvl.spawns, ...lvl.ambient]);
    this.flock.setLevel(lvl.swarm);
    this.encounter.setup();
    if (lvl.biome === 'applePark') this.environment.applePark.setAlertLevel(0);
    // The credits follow the finale: have their theme ready by then.
    if (lvl.isFinale) void creditsMusic.preload();

    if (this.paper.isFlying) this.paper.isFlying = false;
    this.paper.resetNewSheet();
    this.phase = 'aiming';
    this.enterFoldingMode();

    this.emit({ type: 'level-start', level: lvl });
    this.stats();
  }

  public retryCurrentLevel() {
    this.startCampaignLevel(this.currentLevel?.id ?? firstLevel().id);
  }

  public nextLevel() {
    const next = this.currentLevel ? nextMainLevel(this.currentLevel) : undefined;
    this.startCampaignLevel((next ?? firstLevel()).id);
  }

  // ---------------------------------------------------------------------------
  // Per-frame
  // ---------------------------------------------------------------------------

  private onWindowResize() {
    this.rig.setAspect(window.innerWidth / window.innerHeight);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.postfx.setSize(window.innerWidth, window.innerHeight);
  }

  private handleArrowKeys(delta: number) {
    const k = this.keysPressed;
    if (this.phase === 'folding') {
      const speed = 62 * delta;
      if (k.ArrowUp) this.foldPitchOffset = Math.min(65, this.foldPitchOffset + speed);
      if (k.ArrowDown) this.foldPitchOffset = Math.max(-25, this.foldPitchOffset - speed);
      if (k.ArrowLeft) this.foldYawOffset = Math.min(88, this.foldYawOffset + speed);
      if (k.ArrowRight) this.foldYawOffset = Math.max(-88, this.foldYawOffset - speed);
    } else if (this.phase === 'aiming') {
      const fine = k.ShiftLeft || k.ShiftRight ? 0.35 : 1;
      const speed = AIM.keySpeed * delta * fine;
      const dPitch = (k.ArrowUp ? speed : 0) - (k.ArrowDown ? speed : 0);
      const dYaw = (k.ArrowLeft ? speed : 0) - (k.ArrowRight ? speed : 0);
      if (dPitch || dYaw) this.setAim(this.pitchDeg + dPitch, this.yawDeg + dYaw);
      const dPower = ((k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0)) * AIM.powerKeySpeed * delta * fine;
      if (dPower) this.adjustPower(dPower);
    }
  }

  /** Set the manual aim (degrees), clamped to the throwable range. */
  public setAim(pitchDeg: number, yawDeg: number) {
    this.pitchDeg = THREE.MathUtils.clamp(pitchDeg, AIM.pitchMin, AIM.pitchMax);
    this.yawDeg = THREE.MathUtils.clamp(yawDeg, -AIM.yawMax, AIM.yawMax);
    this.isManualAiming = true;
    this.stats();
  }

  /** Mouse/touch drag while aiming: drag right aims right, drag up aims higher. */
  public dragAim(dxPx: number, dyPx: number) {
    if (this.phase !== 'aiming') return;
    const s = AIM.dragSensitivity;
    this.setAim(this.pitchDeg - dyPx * s, this.yawDeg - dxPx * s);
  }

  /** Change the throw power by `delta` percent (mouse wheel, W/S). */
  public adjustPower(delta: number) {
    if (this.phase !== 'aiming') return;
    this.powerPercent = THREE.MathUtils.clamp(this.powerPercent + delta, AIM.powerMin, AIM.powerMax);
    this.stats();
  }

  /** Homing strength of the current flight: strong after a Perfect Focus onto a target, none otherwise. */
  public homingStrength(): number {
    return this.lastShotPerfect && this.homingTarget ? PERFECT_HOMING : 0;
  }

  private targetAimPosition(t: TargetItem): THREE.Vector3 {
    if (t.bird) {
      if (t.bird.type === 'iphone_duo' && this.boss && this.boss.phase >= 2) return this.boss.weakSpotPosition();
      return t.bird.mesh.position;
    }
    return t.special ? t.special.getPosition() : t.position;
  }

  /**
   * Target that Perfect Focus homing steers to: the one closest to the aimed path, measured
   * as miss distance relative to target distance. The marked target gets a wider cone.
   */
  public pickHomingTarget(): TargetItem | null {
    this.paper.updateTrajectory(this.pitchDeg, this.yawDeg, this.powerPercent);
    const pts = this.paper.trajectoryPoints;
    if (pts.length < 2) return null;
    const origin = pts[0];
    // Extend the preview arc along its final direction so far targets still count.
    const tail = pts[pts.length - 1];
    const tailDir = tail.clone().sub(pts[pts.length - 2]).normalize();
    const tailLine = new THREE.Line3(tail, tail.clone().addScaledVector(tailDir, 200));
    const closest = new THREE.Vector3();
    let best: TargetItem | null = null;
    let bestErr = Infinity;
    for (const t of this.getAllTargets()) {
      const pos = this.targetAimPosition(t);
      let miss = Infinity;
      for (let i = 1; i < pts.length; i++) {
        new THREE.Line3(pts[i - 1], pts[i]).closestPointToPoint(pos, true, closest);
        miss = Math.min(miss, closest.distanceTo(pos));
      }
      tailLine.closestPointToPoint(pos, true, closest);
      miss = Math.min(miss, closest.distanceTo(pos));
      const err = miss / Math.max(1, origin.distanceTo(pos));
      const marked = t.id === this.currentTarget?.id;
      if (err >= (marked ? HOMING_CONE_MARKED : HOMING_CONE_ANY)) continue;
      const score = marked ? err * 0.5 : err;
      if (score < bestErr) {
        bestErr = score;
        best = t;
      }
    }
    return best;
  }

  /** Where the focus ring sits: on the marked target, else a point along the preview arc. */
  public getAimPoint(): THREE.Vector3 | null {
    const lock = this.getLockPosition();
    if (lock) return lock;
    const pts = this.paper.trajectoryPoints;
    if (pts.length < 2) return null;
    return pts[Math.floor((pts.length - 1) * 0.6)];
  }

  private updateAim() {
    if (this.phase !== 'aiming') {
      this.reticle.hide();
      return;
    }
    this.paper.updateTrajectory(this.pitchDeg, this.yawDeg, this.powerPercent);
    if (this.targetedBird && !this.targetedBird.alive) {
      this.targetedBird = null;
      this.currentTarget = null;
    }
    const lock = this.getLockPosition();
    if (!lock) {
      this.reticle.hide();
      return;
    }

    const bird = this.targetedBird;
    let color = 0x30d158;
    let scale = 1;
    if (bird?.type === 'iphone_duo') { color = 0xff2d55; scale = this.boss && this.boss.phase >= 2 ? 0.9 : 1.9; }
    else if (bird?.type === 'airplane') { color = 0x0a84ff; scale = 1.6; }
    else if (bird?.type === 'satellite') { color = 0xffd60a; scale = 1.6; }
    else if (this.currentTarget?.special) { color = 0xff9f0a; scale = Math.max(1, (this.currentTarget.special.radius) / 1.6); }
    if (this.isCharging) {
      const acc = FoldtalityGame.accuracyForScale(this.focusScale);
      color = this.focus.isPerfect ? 0xffd60a : new THREE.Color(0xff453a).lerp(new THREE.Color(0x30d158), acc).getHex();
    }
    this.reticle.show(lock, this.camera, color, scale);
  }

  private updateFocus(realDelta: number) {
    if (!this.focus.isCharging) return;
    const tick = this.focus.update(realDelta);
    const acc = this.focus.accuracy;
    this.paper.setSlingshotPull(new THREE.Vector3(0, -acc * 0.05, acc * 0.3), acc);
    if (tick) sound.playFocusTick(acc);
  }

  /** Holding F: every beat stacks a fold (with a note and a little squeeze of the sheet). */
  private updateFoldHold() {
    if (!this.burst.isHolding) return;
    const pending = this.burst.pending();
    if (pending !== this.lastPending) {
      this.lastPending = pending;
      sound.playPianoNote(this.paper.folds + pending);
      this.addTrauma(0.05);
      this.stats();
    }
    const phase = this.burst.phase();
    this.paper.mesh.rotation.z = Math.sin(phase * Math.PI * 2) * 0.03;
  }

  /** After a hit the sheet tumbles for a moment, then the flight ends. */
  private scheduleHitEnd() {
    if (this.hitEndFlightTimer) return;
    this.hitEndFlightTimer = this.clock.schedule(() => {
      this.hitEndFlightTimer = null;
      if (this.paper.isFlying) {
        this.paper.isFlying = false;
        this.handleFlightFinished();
      }
    }, 900);
  }

  private updateFlight(delta: number) {
    if (!this.paper.isFlying) return;
    this.flightDuration += delta;

    // Manual throws fly unassisted. Only a Perfect Focus lets iAim home in on its target.
    const chasing = this.takedown.isChasing;
    const homing = chasing ? 40 : this.homingStrength();
    const ht = this.homingTarget;
    const alive = ht && (!ht.bird || ht.bird.alive);
    const lock = chasing ? this.takedown.hingePosition() : homing > 0 && ht && alive ? this.targetAimPosition(ht) : null;
    const acc = this.lastShotAccuracy;
    const windScale = 1 - 0.8 * acc;
    let finished = this.paper.updatePhysics(delta, lock, homing, this.wind.clone().multiplyScalar(windScale));

    // Punching through a mist bank: a soft white-out puff and a little shake.
    const inMist = this.atmosphere.clouds.mistDensityAt(this.paper.mesh.position) > 0.35;
    if (inMist && !this.inMist) {
      this.postfx.flash(this.preset.cloudTint, 0.22);
      this.addTrauma(0.08);
      this.fx.burst(this.paper.mesh.position.clone(), 0xffffff, 24, 3, 0.25);
    }
    this.inMist = inMist;

    // Flight trail
    this.trailTimer -= delta;
    if (this.trailTimer <= 0) {
      this.trailTimer = 0.016;
      if (this.rocketFlight) {
        // Rocket: flame at the nozzle, a fat smoke trail behind it.
        this.dartTrailFlip = !this.dartTrailFlip;
        this.fx.trail(this.paper.mesh.position, this.dartTrailFlip ? 0xff8a3d : 0xd9d2c6, this.dartTrailFlip ? 0.35 : 0.6);
      } else if (!this.encounter.arsenal.trail(this.paper.mesh.position)) {
        const col = this.lastShotPerfect ? 0xffd34d : this.paper.folds >= 7 ? 0xff8a3d : 0xffffff;
        this.fx.trail(this.paper.mesh.position, col, 0.25 + this.paper.folds * 0.03);
      }
    }

    // The takedown rocket ends in the hinge, not in a contact test.
    if (chasing && !this.flightLocked && this.takedown.checkImpact(this.paper.velocity.length() * delta)) {
      this.flightLocked = true;
      this.hitTargetThisFlight = true;
      this.paper.velocity.multiplyScalar(0.2);
      this.paper.velocity.y = -2;
      this.scheduleHitEnd();
    }

    const maxFlight = this.rocketFlight ? ROCKET_MAX_FLIGHT : this.paper.getStats().archetype === 'glider' ? 4 : 3;
    const pastHorizon = this.paper.mesh.position.z < -80 || this.paper.mesh.position.length() > 110;
    if (!this.flightLocked && (this.flightDuration > maxFlight || pastHorizon)) {
      this.paper.isFlying = false;
      this.paper.velocity.set(0, 0, 0);
      finished = true;
    }

    const stats = this.paper.getStats();

    // Swarm birds do not stop the sheet: it punches through `pierceCount()` of them
    // (more folds = more), each one dragging its neighbours down in a chain reaction.
    if (!this.flightLocked && this.pierceLeft > 0) {
      const reach = Math.max(stats.width, stats.length) * 0.5 + 0.3 + acc * 0.4;
      for (const sb of this.flock.hitTest(this.paper.mesh.position, reach)) {
        if (this.pierceLeft <= 0) break;
        if (this.hitSwarmBird(sb, 'paper', this.paper.velocity)) this.pierceLeft--;
      }
      if (this.pierceLeft <= 0) {
        // Out of punch: the sheet tumbles out of the flock.
        this.flightLocked = true;
        this.paper.velocity.multiplyScalar(0.35);
        this.paper.velocity.y = -2;
        this.scheduleHitEnd();
      }
    }

    if (!this.flightLocked) {
      const locked = this.homingTarget?.bird ?? this.targetedBird;
      const query: ContactQuery = {
        paperPos: this.paper.mesh.position,
        paperRadius: Math.max(stats.width, stats.length) * 0.5,
        tolerance: 0.5 + 1.5 * acc + (this.currentLevel?.assist?.hitTolerance ?? 0),
        exclusiveTarget: locked && (locked.type === 'iphone_duo' || locked.type === 'satellite') ? locked : null,
        hitSphere: (b) => b.type === 'iphone_duo' && this.boss && this.boss.phase >= 2
          ? { pos: this.boss.weakSpotPosition(), radius: b.radius * 0.7 }
          : { pos: b.mesh.position, radius: b.radius }
      };
      const bird = chasing ? null : findBirdContact(this.birdManager.birds, query);
      if (bird && this.rocketFlight && bird.type !== 'iphone_duo' && this.rocketSolidLeft > 1) {
        // Rocket pierce: score it and keep flying straight.
        this.rocketSolidLeft--;
        if (this.birdManager.hitBird(bird, this.paper.velocity, 1)) this.onBirdHit(bird);
        this.stats();
      } else if (bird) {
        this.flightLocked = true;
        if (bird.type === 'iphone_duo') this.encounter.onBossHit(bird);
        else if (this.birdManager.hitBird(bird, this.paper.velocity, 1)) this.onBirdHit(bird);
        this.paper.velocity.multiplyScalar(0.3);
        this.paper.velocity.y = -3;
        this.scheduleHitEnd();
        this.stats();
      }
      if (!this.flightLocked && !chasing) {
        for (const st of specialsInReach(this.environment.getSpecialTargets(), query)) {
          if (this.rocketFlight && this.rocketHits.has(st.id)) continue;
          const pts = st.hit();
          if (pts > 0) {
            this.onSpecialHit(st, pts);
            this.stats();
            if (this.rocketFlight && this.rocketSolidLeft > 1) {
              this.rocketSolidLeft--;
              this.rocketHits.add(st.id);
              continue;
            }
            this.flightLocked = true;
            this.paper.velocity.multiplyScalar(0.25);
            this.paper.velocity.y = 2;
            break;
          }
        }
      }
    }

    if (finished) {
      if (this.takedown.isChasing) this.takedown.abort();
      this.handleFlightFinished();
    }
  }

  private updateCamera(realDelta: number) {
    this.rig.update(realDelta, {
      phase: this.phase,
      isChaosSpectating: this.isChaosSpectating,
      paperFlying: this.paper.isFlying,
      paperPos: this.paper.mesh.position,
      paperVel: this.paper.velocity,
      flightDuration: this.flightDuration,
      pitchDeg: this.pitchDeg,
      yawDeg: this.yawDeg,
      foldPitchOffset: this.foldPitchOffset,
      foldYawOffset: this.foldYawOffset,
      bossPos: this.boss?.boss.mesh.position
    });
    // Diorama tilt-shift on the table: keep the band of sharpness on the sheet.
    const tableView = this.phase === 'folding' && !this.isChaosSpectating && !this.director.isActive;
    this.postfx.setTiltShift(tableView);
    if (tableView) {
      const y = this.paper.mesh.position.clone().project(this.camera).y * 0.5 + 0.5;
      this.focusY += (y - this.focusY) * Math.min(1, realDelta * 8);
      this.postfx.setFocusY(this.focusY);
    }
  }

  private animate(now: number) {
    requestAnimationFrame(this.animate.bind(this));
    const realDelta = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;

    // Hit-stop freezes simulation for a few frames; slow-mo scales it.
    const delta = this.clock.step(realDelta);
    this.rig.tick(realDelta);

    this.environment.update(delta);
    this.birdManager.update(delta);
    this.flock.update(delta);
    this.hitChain.update(realDelta);
    this.tickStorm(realDelta);
    this.darts.update(delta, this.wind);
    this.resolveDarts();
    this.boss?.update(delta, !this.levelEnded && this.rig.finaleTimer <= 0 && !this.director.isActive);
    this.takedown.update(delta);
    this.encounter.arsenal.update(delta);
    this.atmosphere.clouds.update(delta, this.wind.x);
    this.windField.update(delta, this.currentLevel?.wind);
    if (!this.director.isActive) this.handleArrowKeys(realDelta);
    this.updateAim();
    this.updateFocus(realDelta);
    this.updateFoldHold();

    // Stress tremble on the table when close to tearing.
    if (this.phase === 'folding' && !this.paper.isFolding && !this.paper.isFlying) {
      const tremble = this.crease.tremble(realDelta);
      if (tremble) {
        this.paper.mesh.rotation.z = Math.sin(now * 0.06) * 0.012 * tremble.level;
        if (tremble.creak) sound.playStressCreak(tremble.level);
      }
    }

    this.updateFlight(delta);
    this.fx.update(delta);
    this.credits.update(delta);
    this.director.update(realDelta);
    this.updateCamera(realDelta);
    this.atmosphere.sky.update(this.camera);
    this.postfx.render(realDelta);
  }
}

/** Backwards-compatible alias for older call sites and tests. */
export { FoldtalityGame as FaltalityGame };
