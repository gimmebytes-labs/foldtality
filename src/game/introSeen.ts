import { safeLocalStorage } from '../storage';

/**
 * Which level intros the player has already seen (GIMME-95). Deliberately its own small key
 * instead of a field in the campaign save, so it never collides with the save migration.
 * Level ids are stored as strings, so stable string ids drop in later without a migration.
 */
export const INTRO_SEEN_KEY = 'foldtality_intro_seen_v1';

function load(): Set<string> {
  try {
    const raw = safeLocalStorage.getItem(INTRO_SEEN_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    return new Set();
  }
}

export const introSeen = {
  has(levelId: number | string): boolean {
    return load().has(String(levelId));
  },
  mark(levelId: number | string): void {
    const seen = load();
    seen.add(String(levelId));
    safeLocalStorage.setItem(INTRO_SEEN_KEY, JSON.stringify([...seen]));
  },
  reset(): void {
    safeLocalStorage.removeItem(INTRO_SEEN_KEY);
  }
};
