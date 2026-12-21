import * as THREE from 'three';
import confetti from 'canvas-confetti';
import { Environment } from './models/environment';
import { BirdManager } from './models/birds';
import type { BirdData } from './models/birds';
import { PaperSheet } from './models/paper';
import type { CreaseQuality, OrigamiArchetype } from './models/paper';
import type { SpecialTarget } from './models/biomes/types';
import { sound } from './sound';
import { CAMPAIGN_LEVELS, CampaignProgressManager } from './levels';
import type { CampaignLevel } from './levels';
import { PostFX } from './postfx';
import { SkyDome, CloudField, SKY_PRESETS } from './sky';
import type { SkyPreset } from './sky';
import { FXSystem } from './fx';
import { BossController, PHASE_INFO } from './boss';
import type { BossPhase } from './boss';

export type GamePhase = 'folding' | 'aiming' | 'flying';

export interface TargetItem {
  id: string;
  kind: string;
  name: string;
  position: THREE.Vector3;
  speed: number;
  bird?: BirdData;
  special?: SpecialTarget;
}

export interface GameState {
  score: number;
  birdsHitCount: number;
  bestCombo: number;
  currentCombo: number;
  paperCount: number;
}

export type BannerTone = 'hit' | 'gold' | 'boss' | 'warn' | 'fail' | 'info';

export type GameEvent =
  | { type: 'banner'; title: string; sub: string; tone: BannerTone; points?: string; duration?: number }
  | { type: 'crease-start'; duration: number; start: number; end: number }
  | { type: 'crease-result'; quality: CreaseQuality; chain: number }
  | { type: 'tear' }
  | { type: 'level-start'; level: CampaignLevel }
  | { type: 'level-complete'; level: CampaignLevel; stars: number; score: number; isNewRecord: boolean; newlyUnlocked?: number }
  | { type: 'level-failed'; level: CampaignLevel; reason: string }
  | { type: 'boss-phase'; phase: BossPhase }
  | { type: 'ray-warning' }
  | { type: 'ray-fire'; hitPlayer: boolean }
  | { type: 'focus-release'; accuracy: number; perfect: boolean };

/** Stress added by one fold, before the quality multiplier. */
export function foldStress(foldsAfter: number): number {
  return foldsAfter <= 3 ? 4 : (foldsAfter - 3) * 7;
}
export const STRESS_QUALITY_MULT: Record<CreaseQuality, number> = { perfect: 0.35, good: 1.0, imperfect: 1.8 };
export const MAX_FOLDS = 12;

/** Focus ring: scale oscillates between FOCUS_MAX_SCALE and 1.0 (perfect) with this period. */
export const FOCUS_PERIOD = 1.1;
export const FOCUS_MAX_SCALE = 2.6;
export const FOCUS_PERFECT_SCALE = 1.16;

const ARCHETYPE_DAMAGE: Record<OrigamiArchetype, number> = { sheet: 1, glider: 1, dart: 2, comet: 3 };

export class FoldtalityGame {
  private container: HTMLElement;
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;
  public renderer: THREE.WebGLRenderer;
  public postfx: PostFX;
  public fx: FXSystem;
  private sky: SkyDome;
  private clouds: CloudField;
  private hemiLight!: THREE.HemisphereLight;
  private sunLight!: THREE.DirectionalLight;
  private ambientLight!: THREE.AmbientLight;
  private fog: THREE.Fog;
  public preset: SkyPreset = SKY_PRESETS.garden;

  public environment: Environment;
  public birdManager: BirdManager;
  public paper: PaperSheet;
  public boss: BossController | null = null;

  public phase: GamePhase = 'folding';
  public autoAim = true;
  public targetedBird: BirdData | null = null;
  public currentTarget: TargetItem | null = null;
  private lockOnReticle: THREE.Group;
  private reticleMat: THREE.MeshBasicMaterial;

  public pitchDeg = 32;
  public yawDeg = 0;
  public powerPercent = 85;
  public keysPressed: Record<string, boolean> = {};
  public isManualAiming = false;
  public foldYawOffset = 0;
  public foldPitchOffset = 0;

  // Camera rig
  private readonly baseFov = 56;
  private foldCamPos = new THREE.Vector3(0, 2.3, 2.15);
  private aimCamPos = new THREE.Vector3(0, 2.05, 3.8);
  private chaosCamPos = new THREE.Vector3(0, 5.8, 9.2);
  private chaosCamTarget = new THREE.Vector3(0.5, 1.2, -18.0);
  private targetCamPos = new THREE.Vector3();
  private targetCamLookAt = new THREE.Vector3();
  private camLook = new THREE.Vector3(0, -0.5, -1).normalize();
  public isChaosSpectating = false;
  private impactCamTimer = 0;
  private impactPoint = new THREE.Vector3();
  private finaleTimer = 0;
  private finaleCenter = new THREE.Vector3();

  // Juice
  private trauma = 0;
  private fovKick = 0;
  private hitStop = 0;
  private timeScale = 1;
  private slowMoTimer = 0;
  private trailTimer = 0;

  // Fold mechanics: Crease Chain + tear stress
  public isCreasing = false;
  public creaseStartTime = 0;
  public creaseDuration = 650;
  public sweetspotStart = 0.5;
  public sweetspotEnd = 0.75;
  public creaseProgress = 0;
  public chain = 0;
  public bestChain = 0;
  public stress = 0;
  private stressCreakTimer = 0;

  // Fire mechanics: Focus Lock
  public isCharging = false; // focus is being held
  public focusTime = 0;
  public focusScale = FOCUS_MAX_SCALE;
  public lastShotAccuracy = 0.5;
  public lastShotPerfect = false;
  private lastFocusTick = 0;

  // Wind
  public wind = new THREE.Vector3();
  private windTime = 0;
  private windStreaks: THREE.InstancedMesh;
  private windStreakData: { pos: THREE.Vector3; len: number }[] = [];

  // Flight bookkeeping
  public flightDuration = 0;
  private hitTargetThisFlight = false;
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

  public static readonly FOIL_UNLOCK_SCORE = 1500;

  public onStatsChanged?: () => void;
  public onPhaseChange?: (phase: GamePhase) => void;
  public onEvent?: (e: GameEvent) => void;

  private lastTime = 0;
  private mouse = new THREE.Vector2();

  constructor(container: HTMLElement) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.fog = new THREE.Fog(0xc4e0f2, 70, 300);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(this.baseFov, window.innerWidth / window.innerHeight, 0.1, 900);
    this.camera.position.copy(this.foldCamPos);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.container.appendChild(this.renderer.domElement);

    this.postfx = new PostFX(this.renderer, this.scene, this.camera);
    this.sky = new SkyDome(this.scene);
    this.clouds = new CloudField(this.scene, 16);
    this.setupLighting();
    this.fx = new FXSystem(this.scene, this.camera);

    this.environment = new Environment(this.scene);
    this.birdManager = new BirdManager(this.scene);
    this.paper = new PaperSheet(this.scene);
    this.paper.onHeavyFold = (folds) => {
      this.addTrauma(folds >= 9 ? 0.5 : 0.3);
      this.environment.shakeMug(folds >= 9 ? 1.6 : 1.1);
    };

    const { reticleGroup, reticleMat } = this.createLockOnReticle();
    this.lockOnReticle = reticleGroup;
    this.reticleMat = reticleMat;
    this.scene.add(this.lockOnReticle);

    this.windStreaks = this.createWindStreaks();

    window.addEventListener('resize', this.onWindowResize.bind(this));
    this.setupPointerTargeting();
    this.startCampaignLevel(1);

    this.lastTime = performance.now();
    requestAnimationFrame(this.animate.bind(this));
  }

  // ---------------------------------------------------------------------------
  // Setup
  // ---------------------------------------------------------------------------

  private setupLighting() {
    this.hemiLight = new THREE.HemisphereLight(0xd8ecff, 0x7c9a5c, 0.9);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff0d4, 2.0);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 200;
    this.sunLight.shadow.camera.left = -40;
    this.sunLight.shadow.camera.right = 40;
    this.sunLight.shadow.camera.top = 40;
    this.sunLight.shadow.camera.bottom = -40;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.ambientLight = new THREE.AmbientLight(0xfff8ee, 0.2);
    this.scene.add(this.ambientLight);
  }

  private applyPreset(p: SkyPreset) {
    this.preset = p;
    this.sky.apply(p);
    this.fog.color.setHex(p.fogColor);
    this.fog.near = p.fogNear;
    this.fog.far = p.fogFar;
    this.scene.background = new THREE.Color(p.fogColor);
    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;
    this.sunLight.color.setHex(p.sunLight);
    this.sunLight.intensity = p.sunIntensity;
    // Keep the shadow-casting light high enough for readable table shadows even at golden hour.
    const dir = p.sunDir.clone();
    dir.y = Math.max(dir.y, 0.45);
    dir.normalize();
    this.sunLight.position.copy(dir.multiplyScalar(70));
    this.sunLight.target.position.set(0, 0, -6);
    this.ambientLight.color.setHex(p.ambient);
    this.ambientLight.intensity = p.ambientIntensity;
    this.renderer.toneMappingExposure = p.exposure;
    this.clouds.setTint(p.cloudTint, p.cloudShadow);
    this.postfx.setGrade(p.grade);
  }

  private createLockOnReticle() {
    const group = new THREE.Group();
    const reticleMat = new THREE.MeshBasicMaterial({
      color: 0x30d158, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthTest: false, toneMapped: false
    });
    group.add(new THREE.Mesh(new THREE.RingGeometry(1.6, 1.75, 40), reticleMat));
    const tickGeo = new THREE.PlaneGeometry(0.22, 0.6);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const tick = new THREE.Mesh(tickGeo, reticleMat);
      tick.position.set(Math.cos(a) * 2.05, Math.sin(a) * 2.05, 0);
      tick.rotation.z = a + Math.PI / 2;
      group.add(tick);
    }
    group.renderOrder = 20;
    group.visible = false;
    return { reticleGroup: group, reticleMat };
  }

  private createWindStreaks(): THREE.InstancedMesh {
    const geo = new THREE.PlaneGeometry(1, 0.035);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    });
    const count = 60;
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.frustumCulled = false;
    for (let i = 0; i < count; i++) {
      this.windStreakData.push({
        pos: new THREE.Vector3((Math.random() - 0.5) * 60, 2 + Math.random() * 26, -4 - Math.random() * 30),
        len: 1.5 + Math.random() * 3
      });
    }
    this.scene.add(mesh);
    return mesh;
  }

  /** Short tap on a bird locks onto it. The mouse never drives pitch/yaw. */
  private setupPointerTargeting() {
    let startX = 0;
    let startY = 0;
    let downTime = 0;
    let down = false;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (this.phase !== 'aiming') return;
      const target = e.target as HTMLElement;
      if (target.closest?.('.ui-interactive')) return;
      const p = 'touches' in e ? e.touches[0] : e;
      startX = p.clientX;
      startY = p.clientY;
      downTime = performance.now();
      down = true;
    };
    const onUp = (e: MouseEvent | TouchEvent) => {
      if (!down) return;
      down = false;
      const p = 'changedTouches' in e ? e.changedTouches[0] : (e as MouseEvent);
      const moved = Math.abs(p.clientX - startX) + Math.abs(p.clientY - startY);
      if (performance.now() - downTime < 250 && moved < 12) this.checkRaycastTarget(p.clientX, p.clientY);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('touchstart', onDown, { passive: true });
    window.addEventListener('touchend', onUp);
  }

  private checkRaycastTarget(clientX: number, clientY: number) {
    this.mouse.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    let best: TargetItem | null = null;
    let bestDist = 0.28;
    for (const t of this.getAllTargets()) {
      const sp = t.position.clone().project(this.camera);
      const d = Math.hypot(sp.x - this.mouse.x, sp.y - this.mouse.y);
      if (d < bestDist && sp.z < 1) {
        bestDist = d;
        best = t;
      }
    }
    if (best) this.selectTarget(best);
  }

  private emit(e: GameEvent) {
    this.onEvent?.(e);
  }

  private stats() {
    this.onStatsChanged?.();
  }

  // ---------------------------------------------------------------------------
  // Juice helpers
  // ---------------------------------------------------------------------------

  public addTrauma(amount: number) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  private freeze(seconds: number) {
    this.hitStop = Math.max(this.hitStop, seconds);
  }

  private slowMo(scale: number, seconds: number) {
    this.timeScale = scale;
    this.slowMoTimer = seconds;
  }

  // ---------------------------------------------------------------------------
  // Targets
  // ---------------------------------------------------------------------------

  public getAllTargets(): TargetItem[] {
    const targets: TargetItem[] = [];
    for (const b of this.birdManager.birds) {
      if (!b.alive) continue;
      targets.push({ id: `bird-${b.mesh.uuid}`, kind: 'bird', name: b.title, position: b.mesh.position, speed: b.speed, bird: b });
    }
    for (const st of this.environment.getSpecialTargets()) {
      targets.push({ id: st.id, kind: st.kind, name: st.name, position: st.getPosition(), speed: 0, special: st });
    }
    return targets;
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

  private defaultTarget(): TargetItem | null {
    const targets = this.getAllTargets();
    const lvl = this.currentLevel;
    const objective = targets.find((t) => t.bird && lvl?.targetBirdTypes.includes(t.bird.type));
    return objective ?? targets[0] ?? null;
  }

  // ---------------------------------------------------------------------------
  // Mode switching
  // ---------------------------------------------------------------------------

  public enterAimingMode() {
    if (this.phase === 'flying' || this.paper.isFolding || this.levelEnded) return;
    if (this.isCreasing) this.commitCreaseMinigame();
    this.isChaosSpectating = false;
    this.phase = 'aiming';
    this.isManualAiming = false;
    this.foldYawOffset = 0;
    this.foldPitchOffset = 0;

    const folds = this.paper.folds;
    if (this.currentLevel?.id !== 3 && folds >= 11) {
      const sat = this.birdManager.ensureSatelliteSpawned();
      this.selectTarget({ id: `bird-${sat.mesh.uuid}`, kind: 'bird', name: sat.title, position: sat.mesh.position, speed: sat.speed, bird: sat });
    } else {
      if (this.targetedBird && !this.targetedBird.alive) {
        this.targetedBird = null;
        this.currentTarget = null;
      }
      if (!this.targetedBird && !this.currentTarget?.special) {
        const t = this.defaultTarget();
        if (t) this.selectTarget(t);
      }
    }

    this.paper.setSlingshotVisible(true);
    this.onPhaseChange?.(this.phase);
    this.stats();
  }

  public enterFoldingMode() {
    if (this.phase === 'flying') return;
    this.cancelFocus();
    this.isChaosSpectating = false;
    this.phase = 'folding';
    this.paper.setSlingshotVisible(false);
    this.lockOnReticle.visible = false;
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

  /** iAim is a running gag: it can never actually be turned off. */
  public toggleAutoAim(): boolean {
    this.autoAim = true;
    return true;
  }

  public isFoilUnlocked(): boolean {
    return this.state.score >= FoldtalityGame.FOIL_UNLOCK_SCORE;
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

  public triggerFoldAction() {
    if (this.phase === 'flying' || this.paper.isFolding || this.levelEnded) return;
    if (this.phase === 'aiming') {
      this.enterFoldingMode();
      return;
    }
    if (!this.isCreasing) this.startCreaseMinigame();
    else this.commitCreaseMinigame();
  }

  /** Stress the next fold would add for a given quality (for HUD previews). */
  public previewStress(quality: CreaseQuality = 'good'): number {
    return foldStress(this.paper.folds + 1) * STRESS_QUALITY_MULT[quality];
  }

  public startCreaseMinigame() {
    if (this.phase !== 'folding' || this.paper.isFolding || this.isCreasing) return;
    if (this.paper.folds >= MAX_FOLDS) {
      this.emit({ type: 'banner', title: 'MAXIMUM DENSITY', sub: 'This sheet cannot physically fold any further. Throw it!', tone: 'info', duration: 1800 });
      return;
    }
    this.isCreasing = true;
    this.creaseStartTime = performance.now();
    this.creaseProgress = 0;

    // Escalation: every chain step and every fold narrows the window and speeds the needle.
    const folds = this.paper.folds;
    const width = THREE.MathUtils.clamp(0.26 - folds * 0.012 - this.chain * 0.018, 0.09, 0.26);
    const minStart = 0.28;
    const maxStart = 0.92 - width;
    this.sweetspotStart = minStart + Math.random() * (maxStart - minStart);
    this.sweetspotEnd = this.sweetspotStart + width;
    this.creaseDuration = Math.round(THREE.MathUtils.clamp(820 - folds * 26 - this.chain * 45, 430, 900));

    sound.playPaperNoise(0.05, 0.12);
    this.emit({ type: 'crease-start', duration: this.creaseDuration, start: this.sweetspotStart, end: this.sweetspotEnd });
  }

  public commitCreaseMinigame() {
    if (!this.isCreasing) return;
    this.isCreasing = false;
    const p = Math.min(1, (performance.now() - this.creaseStartTime) / this.creaseDuration);
    let quality: CreaseQuality;
    if (p >= this.sweetspotStart && p <= this.sweetspotEnd) quality = 'perfect';
    else if (p >= this.sweetspotStart - 0.1 && p <= this.sweetspotEnd + 0.1) quality = 'good';
    else quality = 'imperfect';
    this.executeFold(quality);
  }

  public executeFold(quality: CreaseQuality = 'good') {
    if (this.paper.isFolding || this.paper.isFlying) return;
    this.isCreasing = false;

    // Crease Chain: perfects stack, goods hold, sloppy folds break the chain.
    if (quality === 'perfect') this.chain++;
    else if (quality === 'imperfect') this.chain = 0;
    this.bestChain = Math.max(this.bestChain, this.chain);

    this.stress += foldStress(this.paper.folds + 1) * STRESS_QUALITY_MULT[quality];
    this.emit({ type: 'crease-result', quality, chain: this.chain });

    if (this.stress >= 100) {
      this.tearSheet();
      return;
    }

    const paperPos = this.paper.mesh.position.clone().add(new THREE.Vector3(0, 0.08, 0));
    if (quality === 'perfect') {
      this.freeze(0.05);
      this.fovKick = 2.5;
      this.fx.burst(paperPos, 0xffd34d, 18 + this.chain * 6, 2.2, 0.08);
      this.fx.floatText(paperPos, this.chain >= 2 ? `PERFECT ×${this.chain}` : 'PERFECT', 'ft-gold', 0.9);
      sound.playChainNote(this.chain);
    } else if (quality === 'imperfect') {
      this.addTrauma(0.15);
      this.fx.floatText(paperPos, 'SLOPPY', 'ft-bad', 0.8);
    }

    this.paper.fold(quality, () => {
      const folds = this.paper.folds;
      if (folds >= 11 && this.currentLevel?.id !== 3) {
        this.birdManager.ensureSatelliteSpawned();
        if (folds === 11) sound.playMacStartupChime();
      } else {
        this.birdManager.despawnSatellite();
      }
      this.fx.burst(this.paper.mesh.position.clone().add(new THREE.Vector3(0, 0.05, 0)), 0xffffff, 8 + folds * 2, 1.4, 0.05);
      this.stats();
    });
  }

  public foldPaper() {
    this.triggerFoldAction();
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
    this.chain = 0;
    this.stress = 0;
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
    this.isCreasing = false;
    this.chain = 0;
    this.stress = 0;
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

  private focusScaleAt(t: number): number {
    return 1 + (FOCUS_MAX_SCALE - 1) * Math.abs(Math.cos((Math.PI * t) / FOCUS_PERIOD));
  }

  /** Accuracy 0..1 for a given ring scale. */
  public static accuracyForScale(scale: number): number {
    return THREE.MathUtils.clamp(1 - (scale - 1) / (FOCUS_MAX_SCALE - 1), 0, 1);
  }

  /** Begin holding focus (Space down / touch down). */
  public startChargingShot(screenX = 0, screenY = 0): boolean {
    void screenX;
    void screenY;
    if (this.paper.isFlying || this.paper.isFolding || this.levelEnded) return false;
    if (this.phase === 'folding') this.enterAimingMode();
    if (this.phase !== 'aiming') return false;
    this.isCharging = true;
    this.focusTime = 0;
    this.focusScale = FOCUS_MAX_SCALE;
    this.lastFocusTick = 0;
    this.stats();
    return true;
  }

  /** Release focus and throw. */
  public releaseChargeShot(): boolean {
    if (!this.isCharging) return false;
    this.isCharging = false;
    const accuracy = FoldtalityGame.accuracyForScale(this.focusScale);
    const perfect = this.focusScale <= FOCUS_PERFECT_SCALE;
    this.lastShotAccuracy = perfect ? 1 : accuracy;
    this.lastShotPerfect = perfect;
    if (perfect) {
      this.levelFocusPerfects++;
      sound.playFocusPerfect();
      this.freeze(0.06);
      this.fovKick = 4;
      this.postfx.flash(0xfff3c4, 0.18);
    }
    sound.playSlingRelease();
    this.emit({ type: 'focus-release', accuracy: this.lastShotAccuracy, perfect });
    this.launchPaper(true);
    return true;
  }

  public cancelChargingShot() {
    this.isCharging = false;
    this.focusScale = FOCUS_MAX_SCALE;
    this.paper.setSlingshotPull(null, 0);
  }

  private cancelFocus() {
    if (this.isCharging) this.cancelChargingShot();
  }

  public resetAimState() {
    this.cancelFocus();
  }

  /**
   * Throw the sheet. Without a focus hold (e.g. tapping Space or the Launch button)
   * the throw uses a mid accuracy, so holding focus is always the better play.
   */
  public launchPaper(fromFocus = false) {
    if (this.paper.isFlying || this.paper.isFolding || this.levelEnded) return;
    if (this.phase === 'folding') {
      this.enterAimingMode();
      return;
    }
    if (!fromFocus) {
      this.lastShotAccuracy = 0.45;
      this.lastShotPerfect = false;
    }
    this.isCharging = false;
    this.hitTargetThisFlight = false;
    this.isChaosSpectating = false;
    this.phase = 'flying';
    this.flightDuration = 0;

    if (this.currentLevel) {
      this.levelSheetsRemaining = Math.max(0, this.levelSheetsRemaining - 1);
      this.levelSheetsUsed++;
      this.levelMaxFoldsUsed = Math.max(this.levelMaxFoldsUsed, this.paper.folds);
    }

    this.addTrauma(0.12 + this.paper.folds * 0.02);
    this.fovKick = Math.max(this.fovKick, 3);
    this.lockOnReticle.visible = false;
    this.paper.launch(this.pitchDeg, this.yawDeg, this.powerPercent);
    this.onPhaseChange?.(this.phase);
    this.stats();
  }

  // ---------------------------------------------------------------------------
  // Hits & damage
  // ---------------------------------------------------------------------------

  private scoreMultiplier(): number {
    const foldMult = 1 + this.paper.folds * 0.5;
    const chainMult = 1 + this.chain * 0.25;
    const focusMult = this.lastShotPerfect ? 1.5 : 1;
    const foil = this.paper.materialType === 'foil' ? 2 : 1;
    return foldMult * chainMult * focusMult * foil;
  }

  /** Base damage of the current throw against the boss (before shield / weak spot rules). */
  public shotDamage(): number {
    const arche = this.paper.getStats().archetype;
    let dmg = ARCHETYPE_DAMAGE[arche];
    if (this.lastShotPerfect) dmg += 1;
    if (this.chain >= 3) dmg += 1;
    return dmg;
  }

  private impactJuice(pos: THREE.Vector3, weight: number, color: number) {
    this.freeze(0.07 + weight * 0.09);
    this.addTrauma(0.25 + weight * 0.45);
    this.fovKick = Math.max(this.fovKick, 3 + weight * 5);
    this.postfx.kick(0.6 + weight);
    this.postfx.flash(0xffffff, 0.12 + weight * 0.2);
    this.fx.burst(pos, color, 50 + Math.round(weight * 80), 10 + weight * 14, 0.5 + weight * 0.4);
    this.fx.shockwave(pos, color, 4 + weight * 8, 0.5);
    sound.playImpact(weight);
    this.impactCamTimer = 0.75;
    this.impactPoint.copy(pos);
  }

  private onBirdHit(bird: BirdData) {
    this.hitTargetThisFlight = true;
    const pos = bird.mesh.position.clone();
    const weight = Math.min(1, this.paper.folds / 10 + (this.lastShotPerfect ? 0.25 : 0));
    this.impactJuice(pos, weight, bird.type === 'airplane' ? 0x6fc3ff : 0xffd34d);
    this.slowMo(0.3, 0.9);

    const points = Math.round(bird.scoreValue * this.scoreMultiplier());
    this.state.score += points;
    this.state.birdsHitCount++;
    this.state.currentCombo++;
    this.state.bestCombo = Math.max(this.state.bestCombo, this.state.currentCombo);
    this.fx.floatText(pos, `+${points.toLocaleString('en-US')}`, this.lastShotPerfect ? 'ft-gold ft-big' : 'ft-hit', 1.2);

    if (this.currentLevel?.targetAction === 'hit_birds' && this.currentLevel.targetBirdTypes.includes(bird.type)) {
      this.levelTargetsHit++;
      if (this.levelTargetsHit >= this.currentLevel.requiredTargetCount) this.levelObjectiveMet = true;
    }

    if (bird.type === 'airplane' || bird.type === 'satellite') {
      this.environment.triggerFaintingSheep();
      this.environment.triggerCarAlarm();
      if (this.currentLevel?.id === 1) this.isChaosSpectating = true;
    }

    confetti({ particleCount: 70, spread: 75, origin: { y: 0.55 }, colors: ['#ff3b30', '#ffd700', '#4cd964', '#5ac8fa', '#5856d6'] });
    sound.playFaltality();

    const title = bird.type === 'satellite' ? 'ONE MORE THING!' : this.lastShotPerfect ? 'PERFECT FOLDTALITY!' : 'FOLDTALITY!';
    const sub = bird.type === 'airplane'
      ? 'Flight FL-404 is diverting to the lawn. Luggage everywhere.'
      : bird.type === 'satellite'
        ? 'You knocked the Keynote Satellite out of orbit with a sheet of paper.'
        : `${bird.title} folded with a ${this.paper.folds}-fold ${this.paper.getStats().archetypeName}.`;
    this.emit({ type: 'banner', title, sub, tone: this.lastShotPerfect ? 'gold' : 'hit', points: `+${points.toLocaleString('en-US')}` });
  }

  private onBossHit(bird: BirdData) {
    if (!this.boss) return;
    const pos = this.paper.mesh.position.clone();
    const result = this.boss.resolveHit({
      baseDamage: this.shotDamage(),
      folds: this.paper.folds,
      focusPerfect: this.lastShotPerfect,
      impactPos: pos,
      velocity: this.paper.velocity.clone()
    });
    this.hitTargetThisFlight = true;

    if (result.blocked) {
      this.freeze(0.08);
      this.addTrauma(0.3);
      this.fx.floatText(pos, 'BLOCKED', 'ft-block', 1.0);
      this.emit({ type: 'banner', title: '🛡️ CERAMIC SHIELD', sub: PHASE_INFO[1].hint, tone: 'warn', points: 'NO DAMAGE', duration: 2200 });
      this.paper.velocity.multiplyScalar(-0.3);
      return;
    }

    const damage = Math.min(4, result.damage);
    const destroyed = this.birdManager.hitBird(bird, this.paper.velocity, damage);
    const weight = Math.min(1, damage / 4 + 0.2);
    this.impactJuice(pos, weight, result.weakSpot ? 0xffd34d : 0xff4d8d);
    this.slowMo(0.25, 0.7);
    const points = Math.round(1500 * damage * (1 + this.chain * 0.25) * (result.interrupted ? 2 : 1));
    this.state.score += points;
    this.fx.floatText(pos, `-${damage}`, result.weakSpot ? 'ft-crit ft-big' : 'ft-dmg ft-big', 1.3);
    if (result.label) this.fx.floatText(pos.clone().add(new THREE.Vector3(0, 1.5, 0)), result.label, 'ft-gold', 1.2);

    if (destroyed) {
      this.startFinale(bird);
      return;
    }
    this.boss.syncPhase();
    const title = result.interrupted ? '⚡ RAY INTERRUPTED!' : result.weakSpot ? '💥 WEAK SPOT CRIT!' : '💥 DIRECT HIT!';
    this.emit({ type: 'banner', title, sub: `${damage} damage · ${this.boss.hp}/${bird.maxHealth} HP left`, tone: 'boss', points: `+${points.toLocaleString('en-US')}`, duration: 1600 });
  }

  private onSpecialHit(st: SpecialTarget, points: number) {
    this.hitTargetThisFlight = true;
    const pos = st.getPosition();
    this.impactJuice(pos, 0.35, 0xffb340);
    this.slowMo(0.35, 0.7);
    this.state.score += points;
    this.state.currentCombo++;
    this.state.bestCombo = Math.max(this.state.bestCombo, this.state.currentCombo);
    let pointsLabel = `+${points}`;
    if (this.currentLevel && st.bonusSheet) {
      this.levelSheetsRemaining++;
      pointsLabel += ' · +1 SHEET';
    }
    this.fx.floatText(pos, `+${points}`, 'ft-hit', 1.1);
    confetti({ particleCount: 40, spread: 60, origin: { y: 0.6 }, colors: ['#ffb340', '#ff6b6b', '#4cd964'] });
    if (st.kind === 'car') this.isChaosSpectating = true;
    this.emit({ type: 'banner', title: st.banner.title, sub: st.banner.sub, tone: 'hit', points: pointsLabel, duration: 2600 });
  }

  // ---------------------------------------------------------------------------
  // Boss fight
  // ---------------------------------------------------------------------------

  private setupBoss() {
    this.boss?.dispose();
    this.boss = null;
    const bird = this.birdManager.birds.find((b) => b.type === 'iphone_duo');
    if (!bird) return;
    this.boss = new BossController(this.scene, this.fx, bird, new THREE.Vector3(0, 1.26, 0));
    this.boss.onPhaseChange = (phase) => {
      this.environment.applePark.setAlertLevel(phase - 1);
      this.emit({ type: 'boss-phase', phase });
      this.emit({ type: 'banner', title: PHASE_INFO[phase].name.toUpperCase(), sub: PHASE_INFO[phase].hint, tone: 'boss', duration: 3000 });
      this.addTrauma(0.6);
      this.postfx.flash(phase === 3 ? 0xff2d55 : 0x7fe7ff, 0.35);
      this.stats();
    };
    this.boss.onRayCharge = () => {
      this.emit({ type: 'ray-warning' });
    };
    this.boss.onRayFire = () => this.onUnfoldRay();
    this.boss.onRayInterrupted = () => this.stats();
  }

  /** The boss ray flattens whatever is lying on the table. */
  private onUnfoldRay() {
    this.addTrauma(0.7);
    this.postfx.flash(0xff2d7a, 0.45);
    this.postfx.kick(1.5);
    const onTable = this.phase !== 'flying';
    if (onTable && this.paper.folds > 0) {
      const lost = this.paper.folds;
      this.isCreasing = false;
      this.cancelFocus();
      this.paper.resetNewSheet();
      this.chain = 0;
      this.stress = 0;
      sound.playUnfold();
      this.fx.floatText(this.paper.mesh.position.clone(), 'UNFOLDED!', 'ft-bad ft-big', 1.4);
      if (this.phase === 'aiming') this.enterFoldingMode();
      this.emit({ type: 'banner', title: '📄 UNFOLDED!', sub: `The Unfold Ray flattened your ${lost}-fold sheet. Rude.`, tone: 'fail', duration: 2400 });
    } else if (!onTable) {
      this.emit({ type: 'banner', title: '😎 DODGED', sub: 'Your sheet was already airborne.', tone: 'info', duration: 1400 });
    }
    this.emit({ type: 'ray-fire', hitPlayer: onTable });
    this.stats();
  }

  private startFinale(bird: BirdData) {
    this.levelObjectiveMet = true;
    this.levelTargetsHit = 1;
    this.finaleTimer = 4.8;
    this.finaleCenter.copy(bird.mesh.position);
    this.freeze(0.3);
    this.slowMo(0.25, 2.6);
    this.addTrauma(1);
    this.postfx.flash(0xffffff, 0.8);
    this.postfx.kick(2.5);
    for (let i = 0; i < 4; i++) {
      window.setTimeout(() => {
        const p = this.finaleCenter.clone().add(new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4, 0));
        this.fx.shockwave(p, i % 2 ? 0xff2d55 : 0x7fe7ff, 10 + i * 4, 0.9);
        this.fx.burst(p, i % 2 ? 0xffd34d : 0xff4d8d, 140, 24, 0.8);
        sound.playImpact(1);
      }, 250 + i * 380);
    }
    for (let i = 0; i < 3; i++) {
      window.setTimeout(() => confetti({ particleCount: 160, spread: 120, startVelocity: 55, origin: { x: 0.2 + i * 0.3, y: 0.55 }, colors: ['#ff2d55', '#ffd60a', '#30d158', '#0a84ff', '#bf5af2', '#ffffff'] }), 600 + i * 450);
    }
    this.environment.applePark.setAlertLevel(2);
    this.emit({ type: 'banner', title: 'F O L D T A L I T Y', sub: 'The iPhone Duo has been folded. Permanently.', tone: 'gold', points: 'BOSS DEFEATED', duration: 4200 });
  }

  public summonBoss(): BirdData {
    this.startCampaignLevel(3);
    return this.boss!.boss;
  }

  // ---------------------------------------------------------------------------
  // Flight resolution
  // ---------------------------------------------------------------------------

  public fastResetFlight() {
    if (this.phase !== 'flying') return;
    if (this.hitEndFlightTimer) {
      clearTimeout(this.hitEndFlightTimer);
      this.hitEndFlightTimer = null;
    }
    if (this.flightResetTimer) {
      clearTimeout(this.flightResetTimer);
      this.flightResetTimer = null;
    }
    this.paper.isFlying = false;
    this.paper.velocity.set(0, 0, 0);
    this.isResettingCam = false;
    this.impactCamTimer = 0;
    this.handleFlightFinished(true);
  }

  private handleFlightFinished(isFast = false) {
    if (this.hitEndFlightTimer) {
      clearTimeout(this.hitEndFlightTimer);
      this.hitEndFlightTimer = null;
    }
    if (this.isResettingCam && !isFast) return;
    this.isResettingCam = true;

    if (!this.hitTargetThisFlight) {
      this.state.currentCombo = 0;
      const isOverkillMiss = !isFast && this.paper.folds >= 5;
      if (isOverkillMiss) {
        const pos = this.paper.mesh.position.clone();
        this.impactJuice(pos, 0.7, 0xffa040);
        sound.playGroundImpact();
        if (this.currentLevel?.id === 1) {
          this.environment.triggerCarAlarm();
          this.environment.triggerFaintingSheep();
          this.isChaosSpectating = true;
        }
        this.emit({ type: 'banner', title: '☄️ OVERKILL CRATER', sub: `A ${this.paper.folds}-fold missile just cratered the ground.`, tone: 'warn', duration: 2200 });
      } else if (!isFast) {
        this.fx.floatText(this.paper.mesh.position.clone(), 'MISS', 'ft-bad', 0.9);
      }
    }

    this.stats();

    if (this.currentLevel && !this.levelEnded) {
      if (this.levelObjectiveMet) {
        const delay = this.finaleTimer > 0 ? Math.ceil(this.finaleTimer * 1000) : 900;
        this.levelEnded = true;
        window.setTimeout(() => this.completeLevel(), delay);
        this.isResettingCam = false;
        if (this.finaleTimer <= 0) this.scheduleReset(delay > 0 ? 400 : 0);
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
    if (this.flightResetTimer) clearTimeout(this.flightResetTimer);
    const doReset = () => {
      this.flightResetTimer = null;
      this.state.paperCount++;
      if (!this.isFoilUnlocked()) this.paper.materialType = 'paper';
      this.paper.resetNewSheet();
      this.chain = 0;
      this.stress = 0;
      this.birdManager.despawnSatellite();
      if (this.targetedBird && !this.targetedBird.alive) {
        this.targetedBird = null;
        this.currentTarget = null;
      }
      this.isChaosSpectating = false;
      this.hitTargetThisFlight = false;
      this.impactCamTimer = 0;
      this.phase = 'folding';
      this.isResettingCam = false;
      this.paper.setSlingshotVisible(false);
      this.onPhaseChange?.(this.phase);
      this.stats();
    };
    if (delay === 0) doReset();
    else this.flightResetTimer = window.setTimeout(doReset, delay);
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
    sound.playLevelVictoryFanfare();
    this.emit({ type: 'level-complete', level: lvl, stars, score: scoreDelta, isNewRecord, newlyUnlocked: newlyUnlockedLevel });
  }

  private failLevel(reason: string) {
    if (!this.currentLevel || this.levelEnded) return;
    this.levelEnded = true;
    sound.playLevelFailed();
    const lvl = this.currentLevel;
    window.setTimeout(() => this.emit({ type: 'level-failed', level: lvl, reason }), 700);
  }

  // ---------------------------------------------------------------------------
  // Campaign
  // ---------------------------------------------------------------------------

  public startCampaignLevel(levelId: number) {
    const lvl = CAMPAIGN_LEVELS.find((l) => l.id === levelId);
    if (!lvl) return;
    if (this.flightResetTimer) clearTimeout(this.flightResetTimer);
    if (this.hitEndFlightTimer) clearTimeout(this.hitEndFlightTimer);
    this.flightResetTimer = null;
    this.hitEndFlightTimer = null;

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
    this.isChaosSpectating = false;
    this.isResettingCam = false;
    this.impactCamTimer = 0;
    this.finaleTimer = 0;
    this.chain = 0;
    this.bestChain = 0;
    this.stress = 0;
    this.isCreasing = false;
    this.isCharging = false;
    this.targetedBird = null;
    this.currentTarget = null;
    this.timeScale = 1;
    this.slowMoTimer = 0;
    this.fx.clear();

    this.environment.setLevel(lvl.id);
    this.applyPreset(SKY_PRESETS[lvl.sky]);
    this.birdManager.loadLevelSpawns([...lvl.spawns, ...lvl.ambient]);
    this.setupBoss();
    if (lvl.id === 3) this.environment.applePark.setAlertLevel(0);

    if (this.paper.isFlying) this.paper.isFlying = false;
    this.paper.resetNewSheet();
    this.phase = 'aiming';
    this.enterFoldingMode();

    this.emit({ type: 'level-start', level: lvl });
    this.stats();
  }

  public retryCurrentLevel() {
    this.startCampaignLevel(this.currentLevel?.id ?? 1);
  }

  public nextLevel() {
    const next = CAMPAIGN_LEVELS.find((l) => l.id === (this.currentLevel?.id ?? 0) + 1);
    this.startCampaignLevel(next ? next.id : 1);
  }

  // ---------------------------------------------------------------------------
  // Per-frame
  // ---------------------------------------------------------------------------

  private onWindowResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.postfx.setSize(window.innerWidth, window.innerHeight);
  }

  private handleArrowKeys(delta: number) {
    const speed = 62 * delta;
    const k = this.keysPressed;
    if (this.phase === 'folding') {
      if (k.ArrowUp) this.foldPitchOffset = Math.min(65, this.foldPitchOffset + speed);
      if (k.ArrowDown) this.foldPitchOffset = Math.max(-25, this.foldPitchOffset - speed);
      if (k.ArrowLeft) this.foldYawOffset = Math.min(88, this.foldYawOffset + speed);
      if (k.ArrowRight) this.foldYawOffset = Math.max(-88, this.foldYawOffset - speed);
    } else if (this.phase === 'aiming') {
      let changed = false;
      if (k.ArrowUp) { this.pitchDeg = Math.min(85, this.pitchDeg + speed); changed = true; }
      if (k.ArrowDown) { this.pitchDeg = Math.max(5, this.pitchDeg - speed); changed = true; }
      if (k.ArrowLeft) { this.yawDeg = Math.min(88, this.yawDeg + speed); changed = true; }
      if (k.ArrowRight) { this.yawDeg = Math.max(-88, this.yawDeg - speed); changed = true; }
      if (changed) {
        this.isManualAiming = true;
        this.stats();
      }
    }
  }

  private flightSpeedEstimate(): number {
    const stats = this.paper.getStats();
    const base = stats.archetype === 'glider' ? 20 + (stats.folds - 1) * 7
      : stats.archetype === 'dart' ? 48 + (stats.folds - 4) * 16
        : stats.archetype === 'comet' ? 96 + Math.max(0, stats.folds - 7) * 25 : 12;
    return Math.max(8, base * (this.powerPercent / 100));
  }

  private updateAim(delta: number) {
    if (this.phase !== 'aiming') {
      this.lockOnReticle.visible = false;
      return;
    }
    if (this.targetedBird && !this.targetedBird.alive) {
      this.targetedBird = null;
      this.currentTarget = null;
    }
    if (this.autoAim && !this.targetedBird && !this.currentTarget) {
      const t = this.defaultTarget();
      if (t) this.selectTarget(t);
    }
    const lock = this.getLockPosition();
    if (!lock) {
      this.lockOnReticle.visible = false;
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
      color = this.focusScale <= FOCUS_PERFECT_SCALE ? 0xffd60a : new THREE.Color(0xff453a).lerp(new THREE.Color(0x30d158), acc).getHex();
    }
    this.reticleMat.color.setHex(color);
    const dist = this.camera.position.distanceTo(lock);
    const distScale = THREE.MathUtils.clamp(dist / 18, 0.6, 3);
    this.lockOnReticle.scale.setScalar(scale * distScale * 0.6);
    this.lockOnReticle.visible = true;
    this.lockOnReticle.position.copy(lock);
    this.lockOnReticle.lookAt(this.camera.position);
    this.lockOnReticle.rotateZ(performance.now() * 0.0022);

    if (this.isManualAiming && (this.keysPressed.ArrowUp || this.keysPressed.ArrowDown || this.keysPressed.ArrowLeft || this.keysPressed.ArrowRight)) return;

    // iAim lead: aim at the predicted intercept point.
    const from = this.paper.mesh.position;
    const t = Math.max(0.05, from.distanceTo(lock) / this.flightSpeedEstimate());
    const speed = bird ? bird.speed : 0;
    const px = lock.x + speed * t * 0.98;
    const py = lock.y + 0.5 * 9.81 * t * t * 0.25;
    const dx = px - from.x;
    const dy = py - from.y;
    const dz = lock.z - from.z;
    const yaw = THREE.MathUtils.radToDeg(Math.atan2(-dx, -dz));
    const pitch = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(Math.atan2(dy, Math.hypot(dx, dz))), 5, 80);
    const k = 1 - Math.pow(0.0005, delta);
    this.yawDeg = THREE.MathUtils.lerp(this.yawDeg, yaw, k);
    this.pitchDeg = THREE.MathUtils.lerp(this.pitchDeg, pitch, k);
  }

  private updateFocus(realDelta: number) {
    if (!this.isCharging) return;
    this.focusTime += realDelta;
    this.focusScale = this.focusScaleAt(this.focusTime);
    const acc = FoldtalityGame.accuracyForScale(this.focusScale);
    this.paper.setSlingshotPull(new THREE.Vector3(0, -acc * 0.05, acc * 0.3), acc);
    const tickStep = Math.floor(this.focusTime / 0.09);
    if (tickStep !== this.lastFocusTick) {
      this.lastFocusTick = tickStep;
      sound.playFocusTick(acc);
    }
  }

  private updateWind(delta: number) {
    const w = this.currentLevel?.wind ?? { base: 0, gust: 0, frequency: 0.1 };
    this.windTime += delta;
    const gust = Math.sin(this.windTime * Math.PI * 2 * w.frequency) * 0.7 + Math.sin(this.windTime * Math.PI * 2 * w.frequency * 2.7 + 1.3) * 0.3;
    this.wind.set(w.base + gust * w.gust, 0, Math.cos(this.windTime * 0.37) * w.gust * 0.25);

    // Visible wind streaks scaled by wind strength.
    const strength = Math.min(1, Math.abs(this.wind.x) / 5);
    const mat = this.windStreaks.material as THREE.MeshBasicMaterial;
    mat.opacity = strength * 0.35;
    this.windStreaks.visible = strength > 0.08;
    if (!this.windStreaks.visible) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    for (let i = 0; i < this.windStreakData.length; i++) {
      const d = this.windStreakData[i];
      d.pos.x += this.wind.x * delta * 4;
      if (d.pos.x > 32) d.pos.x = -32;
      if (d.pos.x < -32) d.pos.x = 32;
      s.set(d.len * (0.4 + strength), 1, 1);
      m.compose(d.pos, q, s);
      this.windStreaks.setMatrixAt(i, m);
    }
    this.windStreaks.instanceMatrix.needsUpdate = true;
  }

  private updateFlight(delta: number) {
    if (!this.paper.isFlying) return;
    this.flightDuration += delta;

    const lock = this.autoAim ? this.getLockPosition() : null;
    const acc = this.lastShotAccuracy;
    const homing = (0.15 + 0.85 * Math.pow(acc, 1.5)) * (this.lastShotPerfect ? 1.25 : 1);
    const windScale = 1 - 0.8 * acc;
    let finished = this.paper.updatePhysics(delta, lock, homing, this.wind.clone().multiplyScalar(windScale));

    // Flight trail
    this.trailTimer -= delta;
    if (this.trailTimer <= 0) {
      this.trailTimer = 0.016;
      const col = this.lastShotPerfect ? 0xffd34d : this.paper.folds >= 7 ? 0xff8a3d : 0xffffff;
      this.fx.trail(this.paper.mesh.position, col, 0.25 + this.paper.folds * 0.03);
    }

    const maxFlight = this.paper.getStats().archetype === 'glider' ? 4 : 3;
    const pastHorizon = this.paper.mesh.position.z < -80 || this.paper.mesh.position.length() > 110;
    if (!this.hitTargetThisFlight && (this.flightDuration > maxFlight || pastHorizon)) {
      this.paper.isFlying = false;
      this.paper.velocity.set(0, 0, 0);
      finished = true;
    }

    const paperPos = this.paper.mesh.position;
    const stats = this.paper.getStats();
    const paperRadius = Math.max(stats.width, stats.length) * 0.5;
    const tolerance = 0.5 + 1.5 * acc;

    if (!this.hitTargetThisFlight) {
      for (const bird of this.birdManager.birds) {
        if (!bird.alive) continue;
        // A locked boss or satellite shot should not be intercepted by small birds on the way.
        if ((this.targetedBird?.type === 'iphone_duo' || this.targetedBird?.type === 'satellite') && bird !== this.targetedBird) continue;
        const hitPos = bird.type === 'iphone_duo' && this.boss && this.boss.phase >= 2 ? this.boss.weakSpotPosition() : bird.mesh.position;
        const radius = bird.type === 'iphone_duo' && this.boss && this.boss.phase >= 2 ? bird.radius * 0.7 : bird.radius;
        if (paperPos.distanceTo(hitPos) < radius + paperRadius + tolerance) {
          if (bird.type === 'iphone_duo') this.onBossHit(bird);
          else if (this.birdManager.hitBird(bird, this.paper.velocity, 1)) this.onBirdHit(bird);
          this.paper.velocity.multiplyScalar(0.3);
          this.paper.velocity.y = -3;
          if (!this.hitEndFlightTimer) {
            this.hitEndFlightTimer = window.setTimeout(() => {
              this.hitEndFlightTimer = null;
              if (this.paper.isFlying) {
                this.paper.isFlying = false;
                this.handleFlightFinished();
              }
            }, 900);
          }
          this.stats();
          break;
        }
      }
    }

    if (!this.hitTargetThisFlight) {
      for (const st of this.environment.getSpecialTargets()) {
        if (paperPos.distanceTo(st.getPosition()) < paperRadius + st.radius + tolerance * 0.5) {
          const pts = st.hit();
          if (pts > 0) {
            this.onSpecialHit(st, pts);
            this.paper.velocity.multiplyScalar(0.25);
            this.paper.velocity.y = 2;
            this.stats();
            break;
          }
        }
      }
    }

    if (finished) this.handleFlightFinished();
  }

  private updateCamera(realDelta: number) {
    let lerp = 0.15;
    if (this.finaleTimer > 0) {
      // Slow orbit around the falling boss.
      const t = 4.8 - this.finaleTimer;
      const angle = t * 0.45;
      const c = this.boss?.boss.mesh.position ?? this.finaleCenter;
      this.targetCamPos.set(c.x + Math.sin(angle) * 22, Math.max(4, c.y + 3), c.z + Math.cos(angle) * 22);
      this.targetCamLookAt.copy(c);
      lerp = 0.06;
    } else if (this.impactCamTimer > 0) {
      const dir = this.impactPoint.clone().sub(this.aimCamPos).normalize();
      this.targetCamPos.copy(this.impactPoint).addScaledVector(dir, -9).add(new THREE.Vector3(0, 1.5, 0));
      this.targetCamLookAt.copy(this.impactPoint);
      lerp = 0.12;
    } else if (this.isChaosSpectating) {
      this.targetCamPos.copy(this.chaosCamPos);
      this.targetCamLookAt.copy(this.chaosCamTarget);
      lerp = 0.08;
    } else if (this.phase === 'flying' && this.paper.isFlying) {
      // Follow cam: chase the sheet from behind and slightly above.
      const v = this.paper.velocity.clone();
      const dir = v.lengthSq() > 0.01 ? v.normalize() : new THREE.Vector3(0, 0, -1);
      const back = Math.min(4.5, 1.5 + this.flightDuration * 6);
      this.targetCamPos.copy(this.paper.mesh.position).addScaledVector(dir, -back).add(new THREE.Vector3(0, 0.9, 0));
      this.targetCamLookAt.copy(this.paper.mesh.position).addScaledVector(dir, 6);
      lerp = 0.18;
    } else if (this.phase === 'aiming' || this.phase === 'flying') {
      this.targetCamPos.copy(this.aimCamPos);
      const pr = THREE.MathUtils.degToRad(this.pitchDeg * 0.85);
      const yr = THREE.MathUtils.degToRad(this.yawDeg);
      this.targetCamLookAt.set(
        this.aimCamPos.x - Math.sin(yr) * Math.cos(pr) * 25,
        this.aimCamPos.y + Math.sin(pr) * 25,
        this.aimCamPos.z - Math.cos(yr) * Math.cos(pr) * 25
      );
    } else {
      this.targetCamPos.copy(this.foldCamPos);
      const pr = THREE.MathUtils.degToRad(-32 + this.foldPitchOffset);
      const yr = THREE.MathUtils.degToRad(this.foldYawOffset);
      this.targetCamLookAt.set(
        this.foldCamPos.x - Math.sin(yr) * Math.cos(pr) * 20,
        this.foldCamPos.y + Math.sin(pr) * 20,
        this.foldCamPos.z - Math.cos(yr) * Math.cos(pr) * 20
      );
    }

    const k = 1 - Math.pow(1 - lerp, realDelta * 60);
    this.camera.position.lerp(this.targetCamPos, k);
    const targetDir = this.targetCamLookAt.clone().sub(this.camera.position).normalize();
    this.camLook.lerp(targetDir, k).normalize();
    this.camera.lookAt(this.camera.position.clone().add(this.camLook));

    // Trauma-based shake (squared for a punchy falloff) + FOV punch.
    if (this.trauma > 0) {
      const s = this.trauma * this.trauma;
      const t = performance.now() * 0.05;
      this.camera.position.x += Math.sin(t * 1.3) * 0.35 * s;
      this.camera.position.y += Math.sin(t * 1.7 + 2) * 0.28 * s;
      this.camera.rotateZ(Math.sin(t * 2.1 + 4) * 0.04 * s);
      this.trauma = Math.max(0, this.trauma - realDelta * 1.6);
    }
    this.fovKick = Math.max(0, this.fovKick - realDelta * 18);
    const fov = this.baseFov - this.fovKick;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  private animate(now: number) {
    requestAnimationFrame(this.animate.bind(this));
    const realDelta = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;

    // Hit-stop freezes simulation for a few frames; slow-mo scales it.
    let delta = realDelta * this.timeScale;
    if (this.hitStop > 0) {
      this.hitStop -= realDelta;
      delta = 0;
    }
    if (this.slowMoTimer > 0) {
      this.slowMoTimer -= realDelta;
      if (this.slowMoTimer <= 0) this.timeScale = 1;
    }
    if (this.impactCamTimer > 0) this.impactCamTimer -= realDelta;
    if (this.finaleTimer > 0) this.finaleTimer = Math.max(0, this.finaleTimer - realDelta);

    this.environment.update(delta);
    this.birdManager.update(delta);
    this.boss?.update(delta, !this.levelEnded && this.finaleTimer <= 0);
    this.clouds.update(delta, this.wind.x);
    this.updateWind(delta);
    this.handleArrowKeys(realDelta);
    this.updateAim(realDelta);
    this.updateFocus(realDelta);

    if (this.isCreasing) {
      this.creaseProgress = Math.min(1, (performance.now() - this.creaseStartTime) / this.creaseDuration);
      if (this.creaseProgress >= 1) {
        // Letting the needle run out is a sloppy fold.
        this.isCreasing = false;
        this.executeFold('imperfect');
      }
    }

    // Stress tremble on the table when close to tearing.
    if (this.phase === 'folding' && !this.paper.isFolding && !this.paper.isFlying && this.stress > 60) {
      const s = (this.stress - 60) / 40;
      this.paper.mesh.rotation.z = Math.sin(now * 0.06) * 0.012 * s;
      this.stressCreakTimer -= realDelta;
      if (this.stressCreakTimer <= 0) {
        this.stressCreakTimer = 1.6 - s;
        sound.playStressCreak(s);
      }
    }

    this.updateFlight(delta);
    this.fx.update(delta);
    this.updateCamera(realDelta);
    this.sky.update(this.camera);
    this.postfx.render(realDelta);
  }
}

/** Backwards-compatible alias for older call sites and tests. */
export { FoldtalityGame as FaltalityGame };
