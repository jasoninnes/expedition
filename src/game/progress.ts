import type { ItemId, SuitId } from './items';

export interface Photo {
  id: number;
  subjectId: string | null;
  subjectName: string;
  kind: 'creature' | 'flora' | 'landmark' | 'none';
  planetName: string;
  stars: number;
  tags: string[];
  value: number;
  isNew: boolean;
  thumb: string;
  extras: number;
  scenery?: { id: string; name: string }[];
}

export interface CatalogEntry {
  name: string;
  stars: number;
  thumb: string;
  planetName: string;
}

const KEY = 'expedition-save-v1';

/** Player progression: money, gear, photos and the discovery catalog. Persisted to localStorage. */
export class Progress {
  seed: string;
  credits = 0;
  owned = new Set<ItemId>();
  roll: Photo[] = [];
  catalog: Record<string, CatalogEntry> = {};
  bait = 0;
  hydro = [0, 0, 0, 0];
  totalEarned = 0;
  nextPhotoId = 1;
  tutorialDone = false;
  /** The suit you're wearing. */
  suit: SuitId = 'default';
  /** One-off tips already shown. */
  tips = new Set<string>();
  /** The pet rebuilt by the Bio Reconstructor (a species you've photographed), if any. */
  pet: { speciesId: string; name: string } | null = null;
  /** Ship interior lights (the switches in the cockpit and airlock). */
  lightsOn = true;

  constructor(seed: string) {
    this.seed = seed;
  }

  get rollMax() {
    return this.owned.has('film48') ? 48 : this.owned.has('film24') ? 24 : 12;
  }

  has(id: ItemId) {
    return this.owned.has(id);
  }

  /** Has the subject been photographed already (catalog or unsold roll)? Returns the best stars so far. */
  bestStars(subjectId: string): number {
    let best = this.catalog[subjectId]?.stars ?? 0;
    for (const p of this.roll) if (p.subjectId === subjectId) best = Math.max(best, p.stars);
    return best;
  }

  known(subjectId: string): boolean {
    return !!this.catalog[subjectId] || this.roll.some((p) => p.subjectId === subjectId || p.scenery?.some((s) => s.id === subjectId));
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        seed: this.seed, credits: this.credits, owned: [...this.owned], roll: this.roll, catalog: this.catalog,
        bait: this.bait, hydro: this.hydro, totalEarned: this.totalEarned, nextPhotoId: this.nextPhotoId, tutorialDone: this.tutorialDone,
        suit: this.suit, tips: [...this.tips], lightsOn: this.lightsOn, pet: this.pet,
      }));
    } catch (e) {
      console.warn('Save failed', e);
    }
  }

  static load(): Progress | null {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const d = JSON.parse(raw);
      const p = new Progress(d.seed);
      Object.assign(p, { credits: d.credits, roll: d.roll ?? [], catalog: d.catalog ?? {}, bait: d.bait ?? 0, hydro: d.hydro ?? [0, 0, 0, 0], totalEarned: d.totalEarned ?? 0, nextPhotoId: d.nextPhotoId ?? 1, tutorialDone: !!d.tutorialDone });
      p.owned = new Set(d.owned ?? []);
      p.tips = new Set(d.tips ?? []);
      p.lightsOn = d.lightsOn ?? true;
      p.pet = d.pet ?? null;
      if (d.suit && (d.suit === 'default' || p.owned.has(d.suit))) p.suit = d.suit;
      return p;
    } catch {
      return null;
    }
  }

  static clear() {
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  }
}
