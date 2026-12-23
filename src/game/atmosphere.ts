import * as THREE from 'three';
import { SkyDome, CloudField, SkyEnvironment, SKY_PRESETS } from '../sky';
import type { SkyPreset } from '../sky';
import type { PostFX } from '../postfx';
import { setRimLight } from '../materials';

/** Sky dome, clouds, fog and the three scene lights, driven by one SkyPreset per level. */
export class Atmosphere {
  public preset: SkyPreset = SKY_PRESETS.garden;
  public readonly sky: SkyDome;
  public readonly clouds: CloudField;
  private fog: THREE.Fog;
  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private ambientLight: THREE.AmbientLight;
  private scene: THREE.Scene;
  private renderer: THREE.WebGLRenderer;
  private postfx: PostFX;
  private env: SkyEnvironment;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, postfx: PostFX) {
    this.scene = scene;
    this.renderer = renderer;
    this.postfx = postfx;
    this.fog = new THREE.Fog(0xc4e0f2, 70, 300);
    scene.fog = this.fog;
    this.sky = new SkyDome(scene);
    this.clouds = new CloudField(scene, 16);
    this.env = new SkyEnvironment(renderer, scene);
    this.env.prebake(Object.values(SKY_PRESETS));

    this.hemiLight = new THREE.HemisphereLight(0xd8ecff, 0x7c9a5c, 0.9);
    scene.add(this.hemiLight);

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
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    this.ambientLight = new THREE.AmbientLight(0xfff8ee, 0.2);
    scene.add(this.ambientLight);
  }

  public apply(p: SkyPreset) {
    this.preset = p;
    this.sky.apply(p);
    this.fog.color.setHex(p.fogColor);
    this.fog.near = p.fogNear;
    this.fog.far = p.fogFar;
    this.scene.background = new THREE.Color(p.fogColor);
    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    // With IBL on, the baked sky already brings the soft fill light: trim the hemisphere so
    // matte surfaces do not wash out. Without IBL (software renderers) the hemi light does it alone.
    const iblOn = this.env.enabled && (p.envIntensity ?? 0) > 0;
    this.hemiLight.intensity = p.hemiIntensity * (iblOn ? 0.7 : 1);
    this.sunLight.color.setHex(p.sunLight);
    this.sunLight.intensity = p.sunIntensity;
    // Keep the shadow-casting light high enough for readable table shadows even at golden hour.
    const dir = (p.lightDir ?? p.sunDir).clone();
    dir.y = Math.max(dir.y, 0.45);
    dir.normalize();
    this.sunLight.position.copy(dir.multiplyScalar(70));
    this.sunLight.target.position.set(0, 0, -6);
    this.ambientLight.color.setHex(p.ambient);
    this.ambientLight.intensity = p.ambientIntensity;
    this.renderer.toneMappingExposure = p.exposure;
    this.clouds.setTint(p.cloudTint, p.cloudShadow);
    this.postfx.setGrade(p.grade);
    this.postfx.setTiltShiftAmount(p.tiltShift?.amount ?? 0);
    setRimLight(p.rim.color, p.rim.strength);
    this.env.apply(p);
  }
}
