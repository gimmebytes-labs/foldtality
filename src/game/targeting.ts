import * as THREE from 'three';
import type { BirdManager, BirdData } from '../models/birds';
import type { Environment } from '../models/environment';
import type { SpecialTarget } from '../models/biomes/types';
import type { TargetItem } from './types';

/** Every lockable target in the current level: live birds first, then biome specials. */
export function collectTargets(birds: BirdManager, environment: Environment): TargetItem[] {
  const targets: TargetItem[] = [];
  for (const b of birds.birds) {
    if (!b.alive) continue;
    targets.push(birdTarget(b));
  }
  for (const st of environment.getSpecialTargets()) {
    targets.push({ id: st.id, kind: st.kind, name: st.name, position: st.getPosition(), speed: 0, special: st });
  }
  return targets;
}

export function birdTarget(b: BirdData): TargetItem {
  return { id: `bird-${b.mesh.uuid}`, kind: 'bird', name: b.title, position: b.mesh.position, speed: b.speed, bird: b };
}

/** Target closest to a screen point (within a small radius in NDC), or null. */
export function pickTargetAt(targets: TargetItem[], camera: THREE.Camera, clientX: number, clientY: number): TargetItem | null {
  const mx = (clientX / window.innerWidth) * 2 - 1;
  const my = -(clientY / window.innerHeight) * 2 + 1;
  let best: TargetItem | null = null;
  let bestDist = 0.28;
  for (const t of targets) {
    const sp = t.position.clone().project(camera);
    const d = Math.hypot(sp.x - mx, sp.y - my);
    if (d < bestDist && sp.z < 1) {
      bestDist = d;
      best = t;
    }
  }
  return best;
}

/**
 * Short taps (under 250 ms, under 12 px of movement) call `onTap` while `isActive()`.
 * Clicks on `.ui-interactive` elements are ignored. The mouse never drives pitch/yaw.
 */
export function listenForTaps(isActive: () => boolean, onTap: (x: number, y: number) => void) {
  let startX = 0;
  let startY = 0;
  let downTime = 0;
  let down = false;
  const onDown = (e: MouseEvent | TouchEvent) => {
    if (!isActive()) return;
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
    if (performance.now() - downTime < 250 && moved < 12) onTap(p.clientX, p.clientY);
  };
  window.addEventListener('mousedown', onDown);
  window.addEventListener('mouseup', onUp);
  window.addEventListener('touchstart', onDown, { passive: true });
  window.addEventListener('touchend', onUp);
}

export type FlightContact =
  | { kind: 'bird'; bird: BirdData }
  | { kind: 'special'; target: SpecialTarget };

export interface ContactQuery {
  paperPos: THREE.Vector3;
  paperRadius: number;
  /** Extra hit tolerance from focus accuracy. */
  tolerance: number;
  /** Locked boss or satellite: smaller birds on the way do not intercept the shot. */
  exclusiveTarget: BirdData | null;
  /** Hit point and radius for a bird (the boss swaps to its hinge core in phase 2+). */
  hitSphere: (bird: BirdData) => { pos: THREE.Vector3; radius: number };
}

/** First live bird the sheet touches this frame, or null. */
export function findBirdContact(birds: BirdData[], q: ContactQuery): BirdData | null {
  for (const bird of birds) {
    if (!bird.alive) continue;
    if (q.exclusiveTarget && bird !== q.exclusiveTarget) continue;
    const { pos, radius } = q.hitSphere(bird);
    if (q.paperPos.distanceTo(pos) < radius + q.paperRadius + q.tolerance) return bird;
  }
  return null;
}

/** Special targets within reach this frame (the caller decides whether a hit lands). */
export function specialsInReach(specials: SpecialTarget[], q: ContactQuery): SpecialTarget[] {
  return specials.filter((st) => q.paperPos.distanceTo(st.getPosition()) < q.paperRadius + st.radius + q.tolerance * 0.5);
}
