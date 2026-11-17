import { Rng, starName } from '../core/rng';
import { STARS, starKindFor, type StarKind } from '../world/stars';
import { ITEMS } from './items';

/**
 * Three save slots, so several expeditions (or several people sharing a browser) can each have their own.
 * Slot 1 is the save from before there were slots, under the same key, so nobody's progress goes missing.
 * Which slot is being played is remembered in the browser, and a page reload switches between them.
 */
export const SLOT_COUNT = 3;

const CURRENT_KEY = 'expedition-slot';
/** Set just before a reload that should go straight into the game (a slot picked on the slot screen). */
const AUTOSTART_KEY = 'expedition-autostart';
/** Set just before a reload into a brand-new expedition: the seed it should start with. */
const NEW_SEED_KEY = 'expedition-new-seed';

/** Where a slot's save lives. */
export const slotKey = (slot: number) => (slot === 1 ? 'expedition-save-v1' : `expedition-save-v1-slot${slot}`);

/** The raw saved data for a slot, or null if it's empty (or unreadable). */
function rawSlot(slot: number): Record<string, unknown> | null {
  try {
    const raw = localStorage.getItem(slotKey(slot));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** The slot played most recently, of those with a save in them (or null if they're all empty). */
export function mostRecentSlot(): number | null {
  let best: number | null = null, bestAt = -1;
  for (let s = 1; s <= SLOT_COUNT; s++) {
    const d = rawSlot(s);
    if (!d) continue;
    const at = typeof d.lastPlayed === 'number' ? d.lastPlayed : 0;
    if (at > bestAt) { best = s; bestAt = at; }
  }
  return best;
}

let current: number | null = null;

/** The slot being played: the one chosen on the slot screen, or else the one played most recently. */
export function currentSlot(): number {
  if (current) return current;
  let s = 0, starting = false;
  try { s = Number(localStorage.getItem(CURRENT_KEY)); starting = !!sessionStorage.getItem(NEW_SEED_KEY); } catch { /* ignore */ }
  const valid = s >= 1 && s <= SLOT_COUNT;
  // (an empty slot only stays chosen while a new expedition is starting in it)
  if (!valid || (!rawSlot(s) && !starting)) s = mostRecentSlot() ?? (valid ? s : 1);
  current = s;
  return s;
}

export function setCurrentSlot(slot: number) {
  current = slot;
  try { localStorage.setItem(CURRENT_KEY, String(slot)); } catch { /* ignore */ }
}

/** Is there an expedition saved in this slot? */
export const slotInUse = (slot: number) => !!rawSlot(slot);

export interface SlotSummary {
  slot: number;
  /** When it was last saved (missing for saves from before there were slots). */
  lastPlayed: number | null;
  credits: number;
  /** Equipment, suits and upgrades owned. */
  gear: number;
  systemNumber: number;
  starName: string;
  star: StarKind;
  starLabel: string;
  starIcon: string;
  /** Catalog entries photographed in the current system. */
  catalog: number;
}

/** What's in a slot, for its button on the slot screen (without loading the whole game). */
export function slotSummary(slot: number): SlotSummary | null {
  const d = rawSlot(slot);
  if (!d || typeof d.seed !== 'string') return null;
  const seed = d.seed;
  const systemNumber = typeof d.systemNumber === 'number' ? d.systemNumber : 1;
  const version = typeof d.systemVersion === 'number' ? d.systemVersion : 1;
  // (as in Progress: systems before version 4 all had an ordinary sun)
  const star: StarKind = version >= 4 ? starKindFor(seed, systemNumber) : 'sun';
  const systemSeed = systemNumber === 1 ? seed : `${seed}#${systemNumber}`;
  const gearIds = new Set(ITEMS.filter((i) => i.id !== 'warpCharge').map((i) => i.id as string));
  const owned = Array.isArray(d.owned) ? (d.owned as string[]) : [];
  return {
    slot,
    lastPlayed: typeof d.lastPlayed === 'number' ? d.lastPlayed : null,
    credits: typeof d.credits === 'number' ? d.credits : 0,
    gear: owned.filter((id) => gearIds.has(id)).length,
    systemNumber,
    starName: starName(new Rng('star:' + systemSeed)),
    star,
    starLabel: STARS[star].label,
    starIcon: STARS[star].icon,
    catalog: d.catalog && typeof d.catalog === 'object' ? Object.keys(d.catalog).length : 0,
  };
}

/** Empty a slot: its save, and its photos and archive (see photoStore). */
export async function clearSlot(slot: number) {
  try { localStorage.removeItem(slotKey(slot)); } catch { /* ignore */ }
  const { clearSlotPhotos } = await import('./photoStore');
  await clearSlotPhotos(slot);
}

/** Reload into a slot's expedition, going straight into the game. */
export function playSlot(slot: number) {
  setCurrentSlot(slot);
  try { sessionStorage.setItem(AUTOSTART_KEY, '1'); } catch { /* ignore */ }
  location.href = location.pathname;
}

/** Reload into a brand-new expedition in an (emptied) slot, going straight into the game. */
export async function newExpedition(slot: number, seed: string) {
  await clearSlot(slot);
  setCurrentSlot(slot);
  try { sessionStorage.setItem(NEW_SEED_KEY, seed); sessionStorage.setItem(AUTOSTART_KEY, '1'); } catch { /* ignore */ }
  location.href = location.pathname;
}

/** The seed for a new expedition this page was reloaded for (once only), if any. */
export function takeNewSeed(): string | null {
  try {
    const s = sessionStorage.getItem(NEW_SEED_KEY);
    sessionStorage.removeItem(NEW_SEED_KEY);
    return s;
  } catch {
    return null;
  }
}

/** Should this page go straight into the game? (Once only.) */
export function takeAutostart(): boolean {
  try {
    const on = sessionStorage.getItem(AUTOSTART_KEY) === '1';
    sessionStorage.removeItem(AUTOSTART_KEY);
    return on;
  } catch {
    return false;
  }
}
