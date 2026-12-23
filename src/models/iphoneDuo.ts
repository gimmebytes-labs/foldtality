import * as THREE from 'three';
import { boostRim, createStylizedMaterial } from '../materials';
import { ASSETS, prepareScreenUv, modelLoader } from '../assetLoader';

export type DuoPhase = 1 | 2 | 3;

export class IPhoneDuoModel {
  public rootGroup: THREE.Group;
  /** Sibling of rootGroup that does not turn with the hinge (holds the orbiting shield). */
  public overlay = new THREE.Group();
  public leftHalf: THREE.Group;
  public rightHalf: THREE.Group;
  public hingeMesh: THREE.Mesh;
  /** Named parts of iphone_duo.glb, null until (or unless) the GLB has loaded. */
  public shield: THREE.Object3D | null = null;
  public weakRing: THREE.Mesh | null = null;
  public heatFins: THREE.Mesh | null = null;
  public glbLoaded = false;
  public phase: DuoPhase = 1;
  private partTime = 0;
  public screenMat: THREE.MeshBasicMaterial;
  public screenCanvas: HTMLCanvasElement;
  public screenCtx: CanvasRenderingContext2D;
  public screenTexture: THREE.CanvasTexture;

  private leftChassisMat: THREE.Material;
  private rightChassisMat: THREE.Material;
  private damageFlashTimer: number = 0;
  private glitchTimer: number = 0;
  public screenMode: 'normal' | 'bsod' | 'panic' = 'normal';
  public currentFoldAngle: number = Math.PI * 0.48; // Default closed (pocket mode)
  public targetFoldAngle: number = Math.PI * 0.48;
  /** Bossfight 2.0 (GIMME-99): water on the display (stage 2), 0..1. */
  public wetness = 0;
  /** Bossfight 2.0 (GIMME-99): sand in the hinge / scratched display (stage 3), 0..1. */
  public grit = 0;
  private overlayClock = 0;
  private overlayTime = 0;
  private drops = Array.from({ length: 26 }, () => ({ x: Math.random() * 512, y: Math.random() * 512, r: 6 + Math.random() * 16, speed: 18 + Math.random() * 60 }));
  private scratches = Array.from({ length: 18 }, () => ({ x: Math.random() * 512, y: Math.random() * 512, a: Math.random() * Math.PI, l: 30 + Math.random() * 120 }));

  constructor() {
    this.rootGroup = new THREE.Group();

    // 1. Procedural Screen Wallpaper Canvas (Super Retina XDR Dual Display)
    this.screenCanvas = document.createElement('canvas');
    this.screenCanvas.width = 512;
    this.screenCanvas.height = 512;
    this.screenCtx = this.screenCanvas.getContext('2d')!;
    this.renderScreenTexture(0);

    this.screenTexture = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTexture.colorSpace = THREE.SRGBColorSpace;

    this.screenMat = new THREE.MeshBasicMaterial({
      map: this.screenTexture,
      side: THREE.DoubleSide
    });

    // 2. Titanium Frame Materials
    const titaniumColor = 0x3d3f44; // Space Black Titanium
    this.leftChassisMat = createStylizedMaterial({ color: titaniumColor });
    this.rightChassisMat = createStylizedMaterial({ color: titaniumColor });
    // Titanium-tinted back glass: the closed phone shows its back to the player, so it must read clearly against the night sky.
    const darkGlassMat = createStylizedMaterial({ color: 0x8a8fa8, emissive: 0x3a3f58, emissiveIntensity: 0.6 });
    const lensRingMat = createStylizedMaterial({ color: 0x7f8c8d });
    const lensGlassMat = createStylizedMaterial({ color: 0x0a0a0a });
    const appleLogoMat = createStylizedMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.8 });

    const panelWidth = 1.05;
    const panelHeight = 2.1;
    const panelDepth = 0.09;

    // 3. Central Precision Hinge Cylinder
    const hingeGeo = new THREE.CylinderGeometry(0.065, 0.065, panelHeight * 0.98, 16);
    const hingeMat = createStylizedMaterial({ color: 0x5a5d64 });
    this.hingeMesh = new THREE.Mesh(hingeGeo, hingeMat);
    this.hingeMesh.castShadow = true;
    this.rootGroup.add(this.hingeMesh);

    // Decorative hinge caps
    for (const capY of [-panelHeight * 0.49, panelHeight * 0.49]) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.04, 16), hingeMat);
      cap.position.y = capY;
      this.rootGroup.add(cap);
    }

    // 4. Left Panel (Pivoting from x = 0 towards -X)
    this.leftHalf = new THREE.Group();
    {
      const bodyGeo = new THREE.BoxGeometry(panelWidth, panelHeight, panelDepth);
      const bodyMesh = new THREE.Mesh(bodyGeo, this.leftChassisMat);
      bodyMesh.position.set(-panelWidth * 0.5, 0, 0);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      this.leftHalf.add(bodyMesh);

      // Left Inner Screen (faces +Z when unfolded)
      const screenGeo = new THREE.PlaneGeometry(panelWidth * 0.93, panelHeight * 0.94);
      // UV mapping: left half of texture (0.0 to 0.5)
      const uv = screenGeo.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        uv.setX(i, uv.getX(i) * 0.5);
      }
      uv.needsUpdate = true;

      const screenMesh = new THREE.Mesh(screenGeo, this.screenMat);
      screenMesh.position.set(-panelWidth * 0.5, 0, panelDepth * 0.51);
      this.leftHalf.add(screenMesh);

      // Left Back Glass
      const backGlassGeo = new THREE.PlaneGeometry(panelWidth * 0.96, panelHeight * 0.97);
      backGlassGeo.rotateY(Math.PI);
      const backGlass = new THREE.Mesh(backGlassGeo, darkGlassMat);
      backGlass.position.set(-panelWidth * 0.5, 0, -panelDepth * 0.51);
      this.leftHalf.add(backGlass);

      // Back Embossed Apple Logo
      const logoGroup = this.createAppleLogoMesh(appleLogoMat);
      logoGroup.position.set(-panelWidth * 0.5, 0.05, -panelDepth * 0.52);
      logoGroup.rotation.y = Math.PI;
      logoGroup.scale.set(0.24, 0.24, 0.24);
      this.leftHalf.add(logoGroup);
    }
    this.rootGroup.add(this.leftHalf);

    // 5. Right Panel (Pivoting from x = 0 towards +X)
    this.rightHalf = new THREE.Group();
    {
      const bodyGeo = new THREE.BoxGeometry(panelWidth, panelHeight, panelDepth);
      const bodyMesh = new THREE.Mesh(bodyGeo, this.rightChassisMat);
      bodyMesh.position.set(panelWidth * 0.5, 0, 0);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      this.rightHalf.add(bodyMesh);

      // Right Inner Screen (faces +Z when unfolded)
      const screenGeo = new THREE.PlaneGeometry(panelWidth * 0.93, panelHeight * 0.94);
      // UV mapping: right half of texture (0.5 to 1.0)
      const uv = screenGeo.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        uv.setX(i, 0.5 + uv.getX(i) * 0.5);
      }
      uv.needsUpdate = true;

      const screenMesh = new THREE.Mesh(screenGeo, this.screenMat);
      screenMesh.position.set(panelWidth * 0.5, 0, panelDepth * 0.51);
      this.rightHalf.add(screenMesh);

      // Dynamic Island Pill Cutout on top of right display
      const islandGeo = new THREE.BoxGeometry(0.26, 0.065, 0.01);
      const islandMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
      const dynamicIsland = new THREE.Mesh(islandGeo, islandMat);
      dynamicIsland.position.set(panelWidth * 0.5, panelHeight * 0.41, panelDepth * 0.52);
      this.rightHalf.add(dynamicIsland);

      // Right Back Glass
      const backGlassGeo = new THREE.PlaneGeometry(panelWidth * 0.96, panelHeight * 0.97);
      backGlassGeo.rotateY(Math.PI);
      const backGlass = new THREE.Mesh(backGlassGeo, darkGlassMat);
      backGlass.position.set(panelWidth * 0.5, 0, -panelDepth * 0.51);
      this.rightHalf.add(backGlass);

      // Iconic Triple Camera Plateau on back
      const bumpSize = 0.52;
      const bumpGeo = new THREE.BoxGeometry(bumpSize, bumpSize, 0.05);
      const bumpMesh = new THREE.Mesh(bumpGeo, this.rightChassisMat);
      bumpMesh.position.set(panelWidth * 0.62, panelHeight * 0.32, -panelDepth * 0.54);
      this.rightHalf.add(bumpMesh);

      // 3 Symmetrical Camera Lenses with Sapphire Bezels
      const lensCoords = [
        [-0.14, 0.12],
        [-0.14, -0.12],
        [0.14, 0.0]
      ];
      lensCoords.forEach(([lx, ly]) => {
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 16), lensRingMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(panelWidth * 0.62 + lx, panelHeight * 0.32 + ly, -panelDepth * 0.57);
        this.rightHalf.add(ring);

        const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.045, 16), lensGlassMat);
        glass.rotation.x = Math.PI / 2;
        glass.position.set(panelWidth * 0.62 + lx, panelHeight * 0.32 + ly, -panelDepth * 0.575);
        this.rightHalf.add(glass);
      });

      // True Tone Flash & LiDAR Sensor
      const flash = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 12), createStylizedMaterial({ color: 0xfff0b3 }));
      flash.rotation.x = Math.PI / 2;
      flash.position.set(panelWidth * 0.62 + 0.14, panelHeight * 0.32 + 0.14, -panelDepth * 0.56);
      this.rightHalf.add(flash);
    }
    this.rootGroup.add(this.rightHalf);

    // Initial position: folded closed
    this.applyFoldAngle(this.currentFoldAngle);

    modelLoader.load(ASSETS.iphoneDuo).then((glb) => this.adoptGlb(glb)).catch(() => undefined);
  }

  /**
   * Swap the procedural phone for the bpy GLB. Its halves pivot on the hinge axis exactly
   * like the procedural groups, so the GLB meshes move into leftHalf / rightHalf and every
   * fold, flash and screen animation keeps working.
   */
  private adoptGlb(glb: THREE.Group) {
    // Look every part up before re-parenting, so nothing is searched in the wrong tree.
    const parts = new Map<string, THREE.Object3D>();
    glb.traverse((o) => { if (o.name) parts.set(o.name, o); });
    const find = (name: string) => parts.get(name);
    const halfL = find('half_left');
    const halfR = find('half_right');
    const hinge = find('hinge_core');
    if (!halfL || !halfR || !hinge) return;

    const moveChildren = (from: THREE.Object3D, to: THREE.Group) => {
      to.clear();
      for (const child of [...from.children]) to.add(child);
    };
    moveChildren(halfL, this.leftHalf);
    moveChildren(halfR, this.rightHalf);
    for (const child of [...this.rootGroup.children]) {
      if (child !== this.leftHalf && child !== this.rightHalf) child.removeFromParent();
    }
    this.rootGroup.add(hinge);
    if ((hinge as THREE.Mesh).isMesh) this.hingeMesh = hinge as THREE.Mesh;

    // Both screens share the canvas: left uses u 0–0.5, right u 0.5–1.
    ([['screen_left', 0, 0.5], ['screen_right', 0.5, 1]] as const).forEach(([name, u0, u1]) => {
      const screen = find(name) as THREE.Mesh | undefined;
      if (!screen) return;
      prepareScreenUv(screen, u0, u1);
      screen.material = this.screenMat;
    });

    const own = (mesh: THREE.Mesh | null) => {
      if (mesh) mesh.material = (mesh.material as THREE.MeshStandardMaterial).clone();
      return mesh;
    };
    this.weakRing = own((find('phase2_weak_spot_ring') as THREE.Mesh) ?? null);
    if (this.weakRing) this.rootGroup.add(this.weakRing);
    this.heatFins = own((find('phase3_heat_fins') as THREE.Mesh) ?? null);
    const shield = find('phase1_shield');
    if (shield) {
      shield.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          const mat = (m.material as THREE.MeshStandardMaterial).clone();
          mat.transparent = true;
          mat.opacity = 0.8;
          m.material = mat;
          // With the L3 front key light the orbiting plates threw hard slabs of shadow across the
          // phone's back and hid its shape (GIMME-88).
          m.castShadow = false;
        }
      });
      this.overlay.add(shield);
      this.shield = shield;
    }

    boostRim(this.rootGroup);
    this.glbLoaded = true;
    this.setPhase(this.phase);
  }

  /** Show the parts of the current boss phase: shield (1), weak-spot ring (2+), heat fins (3). */
  public setPhase(phase: DuoPhase) {
    this.phase = phase;
    if (this.shield) this.shield.visible = phase === 1;
    if (this.weakRing) this.weakRing.visible = phase >= 2;
    if (this.heatFins) this.heatFins.visible = phase === 3;
  }

  /** Brightness of the GLB shield plates (BossController flashes it on deflects). */
  public setShieldGlow(opacity: number) {
    this.shield?.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m?.isMeshStandardMaterial) {
        m.opacity = THREE.MathUtils.clamp(0.45 + opacity, 0.45, 1);
        m.emissiveIntensity = 0.6 + opacity * 3;
      }
    });
  }

  private createAppleLogoMesh(material: THREE.Material): THREE.Group {
    const group = new THREE.Group();
    const bodyGeo = new THREE.SphereGeometry(0.5, 10, 8);
    bodyGeo.scale(0.85, 0.95, 0.2);

    const b1 = new THREE.Mesh(bodyGeo, material);
    b1.position.set(-0.15, 0, 0);
    const b2 = new THREE.Mesh(bodyGeo, material);
    b2.position.set(0.15, 0, 0);
    group.add(b1, b2);

    const leafGeo = new THREE.ConeGeometry(0.2, 0.45, 6);
    leafGeo.rotateZ(Math.PI * 0.35);
    const leaf = new THREE.Mesh(leafGeo, material);
    leaf.position.set(0.15, 0.6, 0);
    group.add(leaf);

    return group;
  }

  // Draw screen canvas depending on boss state (normal, BSOD crash, or Tim Cook panic)
  public renderScreenTexture(glitchAmount: number = 0) {
    const ctx = this.screenCtx;
    const w = 512;
    const h = 512;

    if (this.screenMode === 'bsod') {
      // 🚨 Phase 2: Kernel Panic / BSOD
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#4a030a');
      grad.addColorStop(0.6, '#280004');
      grad.addColorStop(1, '#150002');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      ctx.save();
      // Left Screen
      ctx.fillStyle = '#ff453a';
      ctx.font = 'bold 36px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('🚨 KERNEL PANIC', 130, 95);

      ctx.font = 'bold 15px monospace';
      ctx.fillStyle = '#ffffff';
      ctx.fillText('HINGE_INTEGRITY_FAIL', 130, 140);
      ctx.fillStyle = '#ff9f0a';
      ctx.fillText('Err: 0xDEADF01D', 130, 175);

      ctx.fillStyle = 'rgba(255, 69, 58, 0.18)';
      ctx.beginPath();
      ctx.roundRect(25, 220, 210, 200, 12);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = '13px monospace';
      ctx.fillText('Backtrace:', 130, 255);
      ctx.fillStyle = '#ff9f0a';
      ctx.fillText('0x01: FoldSensor.dll', 130, 285);
      ctx.fillText('0x02: TitaniumBend()', 130, 315);
      ctx.fillText('0x03: OverFoldOverflow', 130, 345);
      ctx.fillStyle = '#ff453a';
      ctx.fillText('FATAL: 180° DESYNC', 130, 385);

      // Center separator
      ctx.fillStyle = '#000000';
      ctx.fillRect(250, 0, 12, h);

      // Right Screen
      ctx.fillStyle = '#ff9f0a';
      ctx.font = 'bold 46px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText('⚠️', 385, 110);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 22px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText('RESTORE NEEDED', 385, 160);

      ctx.font = '14px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillStyle = '#aeaeb2';
      ctx.fillText('Connect to iTunes / Finder', 385, 200);
      ctx.fillText('Hinge is opening!', 385, 230);

      ctx.fillStyle = 'rgba(255, 159, 10, 0.15)';
      ctx.beginPath();
      ctx.roundRect(280, 270, 210, 140, 14);
      ctx.fill();

      ctx.fillStyle = '#ffd60a';
      ctx.font = 'bold 18px monospace';
      ctx.fillText('⚡ PHASE 2: OPENING', 385, 320);
      ctx.fillStyle = '#ff453a';
      ctx.font = 'bold 14px monospace';
      ctx.fillText('CORE EXPOSED!', 385, 360);
      ctx.restore();
    } else if (this.screenMode === 'panic') {
      // 📱 Phase 3: Unfolded Frantic Tim Cook Call & 1% Battery
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#2d1400');
      grad.addColorStop(0.5, '#451a03');
      grad.addColorStop(1, '#1a0600');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      ctx.save();
      // Left Screen: 1% Battery Alert
      ctx.fillStyle = '#ff453a';
      ctx.font = 'bold 50px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🪫 1%', 130, 110);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 20px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText('BATTERY CRITICAL', 130, 155);

      ctx.fillStyle = 'rgba(255, 69, 58, 0.2)';
      ctx.beginPath();
      ctx.roundRect(25, 190, 210, 230, 14);
      ctx.fill();

      ctx.fillStyle = '#ff453a';
      ctx.font = 'bold 16px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText('🚨 FOLD EMERGENCY', 130, 235);
      ctx.fillStyle = '#ffffff';
      ctx.font = '14px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText('DUAL-SCREEN ACTIVE', 130, 275);
      ctx.fillStyle = '#ffd60a';
      ctx.fillText('FRANTIC ZIG-ZAG!', 130, 315);
      ctx.fillStyle = '#ff9f0a';
      ctx.fillText('ONE HIT LEFT!', 130, 365);

      // Center separator
      ctx.fillStyle = '#000000';
      ctx.fillRect(250, 0, 12, h);

      // Right Screen: Tim Cook Calling!
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText('Incoming call 📞', 385, 80);

      ctx.fillStyle = '#30d158';
      ctx.font = 'bold 30px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText('TIM COOK', 385, 125);

      ctx.fillStyle = '#8e8e93';
      ctx.font = '13px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText('Apple Park • Infinite Loop', 385, 155);

      // Siri Wave / Cook Dialog
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.beginPath();
      ctx.roundRect(280, 185, 210, 130, 14);
      ctx.fill();

      ctx.fillStyle = '#ffd60a';
      ctx.font = 'italic bold 14px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText('“Stop folding the phone!', 385, 225);
      ctx.fillText('You are holding it wrong!”', 385, 255);
      ctx.fillStyle = '#30d158';
      ctx.fillText('— Tim', 385, 285);

      // Call buttons
      // Decline (Red)
      ctx.fillStyle = '#ff453a';
      ctx.beginPath();
      ctx.arc(330, 370, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText('✕', 330, 377);

      // Accept (Green)
      ctx.fillStyle = '#30d158';
      ctx.beginPath();
      ctx.arc(440, 370, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText('✓', 440, 377);

      ctx.restore();
    } else {
      // 📱 Phase 1: Normal Apple Event Keynote Display
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#0f0c29');
      grad.addColorStop(0.5, '#302b63');
      grad.addColorStop(1, '#24243e');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Ambient glow circles
      ctx.save();
      ctx.beginPath();
      ctx.arc(130, 220, 95, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 45, 85, 0.45)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(380, 280, 110, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 122, 255, 0.45)';
      ctx.fill();

      // Time text on Left Screen
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 54px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('9:41', 130, 120);

      ctx.font = 'bold 18px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillStyle = '#8e8e93';
      ctx.fillText('Keynote • Infinite Loop', 130, 155);

      // Left screen widget: "FOLD RATIO: EXPONENTIAL"
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.beginPath();
      ctx.roundRect(30, 290, 200, 140, 16);
      ctx.fill();

      ctx.fillStyle = '#30d158';
      ctx.font = 'bold 20px monospace';
      ctx.fillText('d = 0.1mm • 2ⁿ', 130, 345);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 15px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText('📱 FOLD STATUS: OK', 130, 385);

      // Right display: "ONE MORE THING" Banner & Siri Orb
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.beginPath();
      ctx.roundRect(285, 90, 200, 160, 16);
      ctx.fill();

      ctx.fillStyle = '#ffd60a';
      ctx.font = 'bold 22px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText('ONE MORE THING', 385, 145);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText('iPhone Duo 2026', 385, 180);
      ctx.fillStyle = '#ff375f';
      ctx.fillText('Titanium Hinge', 385, 215);

      // Split Screen Divider bar down the center
      ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.fillRect(250, 0, 12, h);

      // Dynamic Island status indicator at top right
      ctx.fillStyle = '#30d158';
      ctx.beginPath();
      ctx.arc(385, 45, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    this.drawStageOverlay(ctx, w, h);

    // Glitch scanlines and chromatic distortion if damaged
    if (glitchAmount > 0.05) {
      ctx.save();
      const lineCount = Math.floor(glitchAmount * 28);
      for (let i = 0; i < lineCount; i++) {
        const gy = Math.random() * h;
        const gh = Math.random() * 8 + 2;
        ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255, 0, 80, 0.65)' : 'rgba(0, 255, 230, 0.65)';
        ctx.fillRect(Math.random() * 50, gy, w - Math.random() * 50, gh);
      }
      ctx.restore();
    }

    if (this.screenTexture) {
      this.screenTexture.needsUpdate = true;
    }
  }

  /** Water streaks + liquid alert (stage 2), scratches + sand + warranty alert (stage 3). */
  private drawStageOverlay(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const t = this.overlayTime;
    if (this.wetness > 0.01) {
      const k = this.wetness;
      ctx.save();
      // Blue-green water haze and a shorted, colour-shifted band.
      ctx.fillStyle = `rgba(40, 150, 220, ${0.18 * k})`;
      ctx.fillRect(0, 0, w, h);
      const band = (t * 140) % h;
      ctx.fillStyle = `rgba(0, 255, 200, ${0.22 * k})`;
      ctx.fillRect(0, band, w, 26 + 30 * k);
      ctx.fillStyle = `rgba(255, 0, 140, ${0.16 * k})`;
      ctx.fillRect(0, (band + 180) % h, w, 14);
      // Droplets sliding down the glass, with a highlight.
      const shown = Math.ceil(this.drops.length * Math.min(1, 0.25 + k));
      for (let i = 0; i < shown; i++) {
        const d = this.drops[i];
        const y = (d.y + t * d.speed) % (h + 40) - 20;
        ctx.fillStyle = 'rgba(190, 235, 255, 0.35)';
        ctx.fillRect(d.x - d.r * 0.25, y - d.r * 3, d.r * 0.5, d.r * 3);
        ctx.beginPath();
        ctx.arc(d.x, y, d.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(160, 220, 255, 0.45)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(d.x - d.r * 0.35, y - d.r * 0.35, d.r * 0.3, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.fill();
      }
      // The smug claim and the truth.
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(8, 30, 60, 0.78)';
      ctx.beginPath();
      ctx.roundRect(40, 418, 432, 74, 14);
      ctx.fill();
      ctx.fillStyle = '#7fe7ff';
      ctx.font = 'bold 24px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText('IPX8 WATER RESISTANT ✓', 256, 448);
      ctx.fillStyle = Math.sin(t * 9) > 0 ? '#ff453a' : '#ffd60a';
      ctx.font = 'bold 16px monospace';
      ctx.fillText(`💧 LIQUID DETECTED · ${Math.round(40 + k * 59)}%`, 256, 478);
      ctx.restore();
    }
    if (this.grit > 0.01) {
      const k = this.grit;
      ctx.save();
      // Sand-blasted, frosted glass with scratches and grains.
      ctx.fillStyle = `rgba(214, 180, 110, ${0.28 * k})`;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = `rgba(255, 245, 220, ${0.35 + 0.4 * k})`;
      ctx.lineWidth = 2;
      const shown = Math.ceil(this.scratches.length * Math.min(1, 0.3 + k));
      for (let i = 0; i < shown; i++) {
        const s = this.scratches[i];
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x + Math.cos(s.a) * s.l, s.y + Math.sin(s.a) * s.l);
        ctx.stroke();
      }
      for (let i = 0; i < 140 * k; i++) {
        ctx.fillStyle = i % 3 ? 'rgba(201, 154, 79, 0.9)' : 'rgba(240, 210, 150, 0.9)';
        ctx.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 3, 2 + Math.random() * 3);
      }
      // Sand piling up in the hinge gap.
      ctx.fillStyle = '#c99a4f';
      ctx.fillRect(244, h * (1 - 0.6 * k), 24, h * 0.6 * k);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(40, 20, 4, 0.82)';
      ctx.beginPath();
      ctx.roundRect(28, 22, 456, 72, 14);
      ctx.fill();
      ctx.fillStyle = Math.sin(t * 11) > 0 ? '#ff453a' : '#ffd60a';
      ctx.font = 'bold 19px monospace';
      ctx.fillText('⚠ PARTICLE IN HINGE', 256, 52);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px monospace';
      ctx.fillText('WARRANTY VOID · AppleCare: lol', 256, 80);
      ctx.restore();
    }
  }

  // Update physical hinge rotation of both halves
  public applyFoldAngle(angle: number) {
    this.currentFoldAngle = angle;
    // Counter-rotate the whole phone so the closed device faces the camera with its
    // display instead of showing its edge, and keep it centered while it opens.
    const closed = THREE.MathUtils.clamp(angle / (Math.PI * 0.48), 0, 1);
    this.rootGroup.rotation.y = -angle;
    this.rootGroup.position.x = 0.525 * closed;
    // Left half pivots around Y: closed rotates into +Z, open is flat (rotation.y = 0)
    this.leftHalf.rotation.y = angle;
    // Right half pivots symmetrically around Y
    this.rightHalf.rotation.y = -angle;
  }

  public triggerDamageFlash() {
    this.damageFlashTimer = 0.35;
    this.glitchTimer = 0.8;
  }

  public triggerCrashScreen() {
    this.screenMode = 'bsod';
    this.damageFlashTimer = 0.6;
    this.glitchTimer = 1.2;
    this.renderScreenTexture(this.glitchTimer);
  }

  public triggerPanicScreen() {
    this.screenMode = 'panic';
    this.damageFlashTimer = 0.6;
    this.glitchTimer = 1.4;
    this.renderScreenTexture(this.glitchTimer);
  }

  public update(delta: number) {
    this.partTime += delta;
    if (this.weakRing?.visible) {
      const m = this.weakRing.material as THREE.MeshStandardMaterial;
      m.emissiveIntensity = 1.4 + Math.sin(this.partTime * 9) * 0.8;
      this.weakRing.rotation.z += delta * 2.5;
    }
    if (this.heatFins?.visible) {
      const m = this.heatFins.material as THREE.MeshStandardMaterial;
      m.emissiveIntensity = 1.2 + Math.abs(Math.sin(this.partTime * 14)) * 1.6;
    }

    // Smooth fold angle animation toward targetFoldAngle (snappy mechanical unfold)
    if (Math.abs(this.currentFoldAngle - this.targetFoldAngle) > 0.005) {
      this.applyFoldAngle(THREE.MathUtils.lerp(this.currentFoldAngle, this.targetFoldAngle, Math.min(1.0, delta * 5.0)));
    }

    // Damage flash timer (highlights screen red / white)
    if (this.damageFlashTimer > 0) {
      this.damageFlashTimer -= delta;
      const flash = this.damageFlashTimer > 0;
      this.screenMat.color.setHex(flash ? 0xff3b30 : 0xffffff);
    } else {
      this.screenMat.color.setHex(0xffffff);
    }

    // Glitch animation if agitated
    this.overlayTime += delta;
    if (this.glitchTimer > 0) {
      this.glitchTimer -= delta;
      this.renderScreenTexture(this.glitchTimer);
    } else if (this.wetness > 0.01 || this.grit > 0.01) {
      // Stage overlays animate at ~12 fps: dripping water, flickering alerts.
      this.overlayClock -= delta;
      if (this.overlayClock <= 0) {
        this.overlayClock = 0.08;
        this.renderScreenTexture(0);
      }
    }
  }
}
