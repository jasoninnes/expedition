import type { ItemId, SuitId } from './items';
import { currentSlot, slotKey } from './saveSlots';
import type { Request } from './requests';
import { SYSTEM_VERSION } from '../world/system';
import { starKindFor, type StarKind } from '../world/stars';

/** A pet aboard ship: which animal it was rebuilt from, and what you called it. */
export interface PetRecord { speciesId: string; name: string }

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
  /** Planet index, whether it was night, and every subject in frame (requests and pinned clues read these). */
  planet?: number;
  night?: boolean;
  subjects?: string[];
  /** How the shot was composed (see ShotEval.facts). */
  facts?: string[];
}

export interface CatalogEntry {
  name: string;
  stars: number;
  thumb: string;
  planetName: string;
  /** When it was catalogued (ms), and the photo id whose full-size copy is kept for postcards. */
  at?: number;
  photoId?: number;
  /** It's a photo of the photo on your cabin wall. */
  wallShot?: boolean;
}

/** The cabin's photo: what chooses it (newest, best, or you), and the catalog id it's showing. */
export interface PhotoWall { preset: 'recent' | 'best' | 'manual'; id: string | null }

/** A system you catalogued completely: enough to model it in miniature in the trophy cabinet. */
export interface Trophy {
  system: number;
  star: string;
  sun: string;
  kind?: StarKind;
  worlds: { color: string; rings: boolean; moon: boolean }[];
}

/** Where the save lives: the current save slot's key (see saveSlots). */
const key = () => slotKey(currentSlot());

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
  pets: PetRecord[] = [];
  wall: PhotoWall = { preset: 'recent', id: null };
  trophies: Trophy[] = [];
  /** Warp Drive Charges given away for finishing a system (they don't put the price up). */
  freeCharges = 0;
  /** Warp Drive Charges bought in the shop (each one puts the price of the next up). */
  chargesBought = 0;
  /** The station's request board. */
  requests: Request[] = [];
  /** Requests that recently left the board, and the seconds of play until they can be offered again. */
  recentRequests: { text: string; wait: number }[] = [];
  nextRequestId = 1;
  /** Catalog entries pinned as clue reminders on the HUD. */
  pins: string[] = [];
  /** Ship interior lights (the switches in the cockpit and airlock). */
  lightsOn = true;

  /** Which system of your journey you're in (1 is where you started), and which version of the generator made it. */
  systemNumber = 1;
  systemVersion = SYSTEM_VERSION;
  /** You've warped in, but haven't had your first sight of this star yet. */
  firstLightDue = false;

  /** Told when the game couldn't be saved. */
  static onSaveFailed: (() => void) | null = null;

  constructor(seed: string) {
    this.seed = seed;
  }

  /** The star here: only systems made by version 4 of the generator onwards are special, and never your first. */
  get starKind(): StarKind {
    return this.systemVersion >= 4 ? starKindFor(this.seed, this.systemNumber) : 'sun';
  }

  /** `seed` is your whole journey's; each system has its own, grown from it. */
  get systemSeed() {
    return this.systemNumber === 1 ? this.seed : `${this.seed}#${this.systemNumber}`;
  }

  /** Move on to the next system. Everything that belongs to this one is left behind (see Game.leaveSystem for what's archived first); `tag` marks ids from here on. */
  moveToNextSystem(tag: string) {
    const scoped = (id: string) => (id.startsWith('E-') || id.includes('/') ? id : tag + id);
    // rare sightings are one collection, wherever you saw them; the rest of the catalog starts afresh
    this.catalog = Object.fromEntries(Object.entries(this.catalog).filter(([id]) => id.startsWith('E-')));
    this.pets = this.pets.map((p) => ({ ...p, speciesId: scoped(p.speciesId) }));
    if (this.wall.id) this.wall.id = scoped(this.wall.id);
    this.requests = [];
    this.recentRequests = [];
    this.pins = [];
    for (const t of this.tips) if (/^(out|all)-\d+$/.test(t)) this.tips.delete(t);
    // unsold photos still sell for what they were worth, but they're no longer of anything here
    this.roll = this.roll.map((p) => ({ ...p, subjectId: null, kind: 'none', scenery: [], planet: undefined, subjects: [], facts: [], isNew: false }));
    this.owned.delete('warpCharge');
    this.firstLightDue = true;
    this.systemNumber++;
    this.systemVersion = SYSTEM_VERSION;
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
      localStorage.setItem(key(), JSON.stringify({
        lastPlayed: Date.now(), seed: this.seed, systemNumber: this.systemNumber, firstLightDue: this.firstLightDue, systemVersion: this.systemVersion, credits: this.credits, owned: [...this.owned], roll: this.roll, catalog: this.catalog,
        bait: this.bait, hydro: this.hydro, totalEarned: this.totalEarned, nextPhotoId: this.nextPhotoId, tutorialDone: this.tutorialDone,
        suit: this.suit, tips: [...this.tips], lightsOn: this.lightsOn, pets: this.pets, wall: this.wall, trophies: this.trophies, freeCharges: this.freeCharges, chargesBought: this.chargesBought, pins: this.pins, requests: this.requests, recentRequests: this.recentRequests, nextRequestId: this.nextRequestId,
      }));
    } catch (e) {
      console.warn('Save failed', e);
      Progress.onSaveFailed?.();
    }
  }

  static load(): Progress | null {
    try {
      const raw = localStorage.getItem(key());
      if (!raw) return null;
      const d = JSON.parse(raw);
      const p = new Progress(d.seed);
      // saves from before systems had a version were made by the first generator
      p.systemVersion = d.systemVersion ?? 1;
      p.systemNumber = d.systemNumber ?? 1;
      p.firstLightDue = !!d.firstLightDue;
      Object.assign(p, { credits: d.credits, roll: d.roll ?? [], catalog: d.catalog ?? {}, bait: d.bait ?? 0, hydro: d.hydro ?? [0, 0, 0, 0], totalEarned: d.totalEarned ?? 0, nextPhotoId: d.nextPhotoId ?? 1, tutorialDone: !!d.tutorialDone });
      p.owned = new Set(d.owned ?? []);
      p.tips = new Set(d.tips ?? []);
      p.lightsOn = d.lightsOn ?? true;
      // (saves from when you could only keep one pet have it as `pet`)
      p.pets = d.pets ?? (d.pet ? [d.pet] : []);
      // (the wall used to have six frames: a pinned photo stays up, or else it carries on with the same preset)
      const pinned = d.wall?.slots?.find((s: { id: string | null; pinned: boolean }) => s.pinned && s.id);
      if (pinned) p.wall = { preset: 'manual', id: pinned.id };
      else if (d.wall) p.wall = { preset: d.wall.preset ?? 'recent', id: d.wall.id ?? null };
      p.pins = d.pins ?? [];
      p.trophies = d.trophies ?? [];
      p.freeCharges = d.freeCharges ?? 0;
      // (before this was counted, every warp had been made with a bought charge, and so had any charge you're holding now)
      p.chargesBought = d.chargesBought ?? Math.max(0, p.systemNumber - 1 + (p.owned.has('warpCharge') ? 1 : 0) - p.freeCharges);
      // urgent requests belong to events from a past session, which are over (unless the shot is already in the roll);
      // regular ones from before requests had "needs" and time limits are simply replaced by new ones
      p.requests = (d.requests ?? []).filter((r: Request) => (r.urgent ? r.ready : !!r.need));
      // (older saves can have the same request on the board twice: keep the one you've accepted, or else the first)
      p.requests = p.requests.filter((r, i, all) => r.urgent || r.left !== undefined || !all.some((o, j) => o.text === r.text && (j < i || o.left !== undefined)));
      p.recentRequests = d.recentRequests ?? [];
      p.nextRequestId = d.nextRequestId ?? 1;
      if (d.suit && (d.suit === 'default' || p.owned.has(d.suit))) p.suit = d.suit;
      return p;
    } catch {
      return null;
    }
  }

  static clear() {
    try { localStorage.removeItem(key()); } catch { /* ignore */ }
  }
}
