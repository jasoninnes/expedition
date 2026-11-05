import { controls, type Action } from '../core/bindings';
export type ItemId =
  | 'film24' | 'film48' | 'zoomLens' | 'uvFilter' | 'hydroKit' | 'coldSuit' | 'heatSuit' | 'sporeMask'
  | 'jetpack2' | 'engine2' | 'engine3' | 'recall' | 'detector' | 'radSuit' | 'reconstructor' | 'whistle' | 'berryPack' | 'warpCharge';

/** Special suits you can wear (one at a time, changed at the suit locker by the airlock). */
export type SuitId = 'default' | 'coldSuit' | 'heatSuit' | 'radSuit' | 'sporeMask';
export const SUITS: Exclude<SuitId, 'default'>[] = ['coldSuit', 'heatSuit', 'radSuit', 'sporeMask'];

export interface Item {
  id: ItemId;
  name: string;
  icon: string;
  price: number;
  /** `{action}` stands for that action's key, whatever it's bound to (see itemDesc). */
  desc: string;
  requires?: ItemId;
  /** A consumable pack of Snack Berries (bought again and again, never "owned"). */
  berries?: number;
}

export const ITEMS: Item[] = [
  { id: 'warpCharge', name: 'Warp Drive Charge', icon: '🌌', price: 1000, desc: "Charges the Home Station's warp drive, so you and the station can travel to a new, unexplored star system. When you're ready to warp, dock with the station and open the star chart. Note: each charge gets more expensive!" },
  { id: 'berryPack', name: 'Snack Berry Pack', icon: '🍓', price: 100, berries: 5, desc: '5 Snack Berries, fresh from the station greenhouse. Press {bait} on a planet to drop bait and lure out burrowing creatures.' },
  { id: 'film24', name: 'Bigger Camera Roll', icon: '🎞️', price: 180, desc: 'Hold 24 photos before you need to head home.' },
  { id: 'film48', name: 'Huge Camera Roll', icon: '📼', price: 600, desc: 'Hold 48 photos. Long expeditions!', requires: 'film24' },
  { id: 'detector', name: 'Lifeform Detector', icon: '📡', price: 280, desc: 'A little radar that senses creatures and rare plants in a 90° arc ahead of you. Undiscovered ones glow pink!' },
  { id: 'whistle', name: 'Critter Whistle', icon: '🎵', price: 220, desc: 'Press {whistle} on a planet: every critter nearby stops and looks your way. Curious ones come running!' },
  { id: 'zoomLens', name: 'Zoom Lens', icon: '🔭', price: 300, desc: 'Zoom up to 6× while framing (mouse wheel, or {zoomIn} and {zoomOut}). Great for shy critters.' },
  { id: 'uvFilter', name: 'UV Filter', icon: '🟣', price: 350, desc: 'Press {uv} while framing to see ultraviolet. Some creatures are only visible in UV!' },
  { id: 'reconstructor', name: 'Bio Reconstructor', icon: '🧬', price: 650, desc: 'Pets! Installs in the science room. Rebuilds any cataloged critter as a pet that lives aboard your ship (uses Snack Berries). Comes with an aquarium for water critters.' },
  { id: 'hydroKit', name: 'Hydroponics Kit', icon: '🌱', price: 400, desc: 'Grow Snack Berries in your own galley, for bait, pet food, or the Bio Reconstructor.' },
  { id: 'coldSuit', name: 'Thermal Suit', icon: '🧣', price: 500, desc: 'Cozy and warm. Lets you explore frozen worlds. Wear it from the suit locker by the airlock.' },
  { id: 'heatSuit', name: 'Heat Suit', icon: '🔥', price: 700, desc: 'Shiny and reflective. Lets you explore volcanic worlds. Wear it from the suit locker by the airlock.' },
  { id: 'radSuit', name: 'Radiation Suit', icon: '☢️', price: 650, desc: 'Lead-lined and very yellow. Lets you explore radioactive worlds and the ruins of cyber worlds. Wear it from the suit locker by the airlock.' },
  { id: 'sporeMask', name: 'Gas Suit', icon: '🥽', price: 450, desc: 'Sealed up tight with air filters. Lets you explore fungal worlds full of spores, and steamy greenhouse worlds. Wear it from the suit locker by the airlock.' },
  { id: 'jetpack2', name: 'Turbo Jetpack', icon: '🚀', price: 300, desc: 'Double the jetpack fuel and faster flight.' },
  { id: 'engine2', name: 'Engine Upgrade', icon: '⚡', price: 400, desc: 'Faster boost and faster autopilot cruise.' },
  { id: 'engine3', name: 'Engine Upgrade II', icon: '🌠', price: 1100, desc: 'Even faster boost and autopilot. Whoosh!', requires: 'engine2' },
  { id: 'recall', name: 'Recall Beacon', icon: '🛰️', price: 250, desc: 'Press {autopilot} on a planet to call your ship to you.' },
];

export const itemById = (id: ItemId) => ITEMS.find((i) => i.id === id)!;

/** An item's description, with its keys as they're bound right now. */
export const itemDesc = (it: Item) => it.desc.replace(/\{(\w+)\}/g, (_, a: string) => controls.label(a as Action));
