import * as THREE from 'three';
import type { CinematicKeyframe, CinematicShot } from '../cinematicDirector';
import type { BirdData } from '../models/birds';
import type { SpecialTarget } from '../models/biomes/types';
import { levelSubtitle, type CampaignLevel } from '../levels';

/** Where the player stands: camera stops look at a target from this side. */
const EYE = new THREE.Vector3(0, 2.05, 3.8);
const TRAVEL = 0.95;
const HOLD = 0.85;
const MAX_SPECIALS = 4;
const MAX_OBJECTIVES = 2;

/** A camera stop in front of a (possibly moving) target, seen from the table side. */
function stopAt(getPos: () => THREE.Vector3, radius: number, label: { title: string; sub?: string }): CinematicKeyframe {
  const dist = THREE.MathUtils.clamp(radius * 4.5 + 4, 5, 18);
  const pos = () => {
    const p = getPos();
    const dir = p.clone().sub(EYE).setY(0);
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1);
    dir.normalize();
    // Step back toward the table, a little to the side and above, so the target sits in its scene.
    const side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(dist * 0.28);
    return p.clone().addScaledVector(dir, -dist).add(side).add(new THREE.Vector3(0, 1.2 + radius * 0.6, 0));
  };
  return { pos, look: () => getPos().clone(), duration: TRAVEL, hold: HOLD, fov: 48, label };
}

/**
 * Level intro flyover, generated from the level data instead of hand-authored per level:
 * an establishing shot, one stop per objective target type, one stop per bonus target
 * (Biome.specialTargets) with its name plate, then back to the fold camera on the table.
 */
export function buildLevelIntro(
  level: CampaignLevel,
  birds: BirdData[],
  specials: SpecialTarget[],
  foldCamPos: THREE.Vector3,
  onEnd?: (skipped: boolean) => void
): CinematicShot {
  const keyframes: CinematicKeyframe[] = [
    {
      pos: new THREE.Vector3(0, 11, 16),
      look: new THREE.Vector3(0, 5, -22),
      duration: 1.3,
      hold: 0.9,
      fov: 52,
      label: { title: level.title, sub: levelSubtitle(level) }
    }
  ];

  // Objective targets: one stop per type (three pigeons do not need three stops).
  const seen = new Set<string>();
  for (const b of birds) {
    if (seen.size >= MAX_OBJECTIVES || !b.alive || !level.targetBirdTypes.includes(b.type) || seen.has(b.type)) continue;
    seen.add(b.type);
    const count = birds.filter((o) => o.type === b.type).length;
    const sub = b.type === 'iphone_duo' ? 'Boss · fold it for good' : `Objective target${count > 1 ? ` ×${count}` : ''}`;
    keyframes.push(stopAt(() => b.mesh.position, b.radius, { title: b.title, sub }));
  }

  // Bonus targets: what the biome reacts to, and which ones refund a sheet.
  for (const st of specials.slice(0, MAX_SPECIALS)) {
    const sub = st.bonusSheet ? 'Bonus target · +1 sheet' : 'Bonus target';
    keyframes.push(stopAt(() => st.getPosition(), st.radius, { title: st.name, sub }));
  }

  // Land exactly on the fold camera so gameplay picks up without a jump.
  const pitch = THREE.MathUtils.degToRad(-32);
  const foldLook = foldCamPos.clone().add(new THREE.Vector3(0, Math.sin(pitch) * 20, -Math.cos(pitch) * 20));
  keyframes.push({ pos: foldCamPos.clone(), look: foldLook, duration: 1.1, hold: 0.05 });

  return { id: `intro-${level.id}`, keyframes, skippable: true, onEnd };
}
