import type { Photo, Progress } from './progress';
import type { SolarSystem } from '../world/system';
import type { Species } from '../world/creatures';
import { ACT_TAGS } from '../world/creatureRig';
import { EVENTS, SPACE_KINDS, type EventKind, type RareEvent } from '../world/events';
import { BALANCE } from './balance';
import { STAR } from '../world/stars';

/** How many regular requests the station's board holds, and how many you can have under way at once. */
export const BOARD_SIZE = 6;
export const MAX_ACCEPTED = 3;
/** Seconds of play before a request that's left the board (delivered or run out) can be offered again. */
const REISSUE_WAIT = 15 * 60;

/** What a photo must show to fill a request. Every condition given has to hold. */
export interface Need {
  /** This is the photo's main subject. */
  subject?: string;
  kind?: Photo['kind'];
  planet?: number;
  night?: boolean;
  stars?: number;
  /** Tagged with any one of these. */
  tags?: string[];
  /** Composed like all of these (see ShotEval.facts). */
  facts?: string[];
  /** Any view or rare event in the shot matches this pattern. */
  scenery?: string;
  /** Each pattern matches something in frame. */
  inFrame?: string[];
  /** At least this many different species in frame. */
  minSpecies?: number;
}

export type Difficulty = 'easy' | 'medium' | 'hard';

/**
 * A photo request. Regular ones sit on the station's board until you accept them there, which starts their clock: get the
 * shot and sell it at the station in time. Urgent ones (for reported rare events) need no accepting, and last as long as the event.
 */
export interface Request {
  id: number;
  kind: 'need' | 'event';
  /** What sort of request this is, so the board doesn't show two alike. */
  key: string;
  icon: string;
  text: string;
  reward: number;
  need?: Need;
  difficulty?: Difficulty;
  /** Seconds you get once you accept it. */
  limit?: number;
  /** Accepted: seconds of play left on the clock. */
  left?: number;
  /** Accepted: only photos taken from here on count. */
  since?: number;
  /** The one-minute warning has been given. */
  warned?: boolean;
  planet?: number;
  event?: string;
  /** Tied to an announced event: it disappears when the event ends, unless you already have the shot. */
  urgent?: boolean;
  eventUid?: number;
  /** Urgent: the event and where it is, for messages about this request. */
  what?: string;
  /** A photo in the roll fills it (so we only cheer once). */
  ready?: boolean;
}

/** Is this request under way, so that photos count towards it? */
export const isActive = (r: Request) => !!r.urgent || r.left !== undefined;

export const activeCount = (pr: Progress) => pr.requests.filter((r) => !r.urgent && r.left !== undefined).length;

/** Time on a clock, as m:ss. */
export const clockText = (s: number) => {
  const t = Math.ceil(Math.max(0, s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

const TRICKS = Object.values(ACT_TAGS).map((t) => t!.label);
const DOING: Record<string, string> = {
  Sleeping: 'fast asleep', Snacking: 'having a snack', Happy: 'playing happily', Dancing: 'busting a move', Twirling: 'doing a twirl',
  Rolling: 'rolling about', Stretching: 'having a big stretch', 'Shaking off': 'shaking off', Wiggling: 'doing a wiggle',
  Sniffing: 'sniffing around', 'Loop-the-loop': 'looping the loop', 'Posing!': 'striking a pose',
};
const CREATURE = '^\\d+-\\d+$';
const isCreatureId = (id: string) => /^\d+-\d+$/.test(id);

function meets(n: Need, p: Photo): boolean {
  if (n.subject !== undefined && p.subjectId !== n.subject) return false;
  if (n.kind !== undefined && p.kind !== n.kind) return false;
  if (n.planet !== undefined && p.planet !== n.planet) return false;
  if (n.night !== undefined && !!p.night !== n.night) return false;
  if (n.stars !== undefined && p.stars < n.stars) return false;
  if (n.tags && !n.tags.some((t) => p.tags.includes(t))) return false;
  const facts = p.facts ?? [];
  if (n.facts && !n.facts.every((f) => facts.includes(f))) return false;
  if (n.scenery && !(p.scenery ?? []).some((s) => new RegExp(n.scenery!).test(s.id))) return false;
  const inFrame = p.subjects ?? [];
  if (n.inFrame && !n.inFrame.every((pat) => inFrame.some((id) => new RegExp(pat).test(id)))) return false;
  if (n.minSpecies && new Set(inFrame.filter(isCreatureId)).size < n.minSpecies) return false;
  return true;
}

/** Does this photo fill the request? (Only requests under way count, and only photos taken since accepting them.) */
export function fills(r: Request, p: Photo): boolean {
  if (!isActive(r)) return false;
  if (r.since !== undefined && p.id < r.since) return false;
  if (r.kind === 'event') {
    // (space events can be snapped from anywhere out there)
    return (p.scenery ?? []).some((s) => s.id === r.event) && (p.planet === r.planet || EVENTS[r.event!.slice(2) as EventKind]?.scope === 'space');
  }
  return !!r.need && meets(r.need, p);
}

const pay = (base: number) => Math.max(10, Math.round((base * BALANCE.requestReward) / 10) * 10);
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

/** Time to look for the shot, by how tricky it is. Travel there and back goes on top. */
const SEARCH: Record<Difficulty, number> = { easy: 240, medium: 330, hard: 450 };

/** A fresh request that suits where the player can go and what they know, avoiding ones already on the board. */
export function newRequest(sys: SolarSystem, pr: Progress): Request | null {
  const open = sys.planets.filter((p) => !p.type.requirement || pr.has(p.type.requirement));
  const board = pr.requests;
  const taken = (key: string) => board.some((r) => r.key === key);
  const known = (s: Species) => pr.known(s.id);
  // (some worlds have no animals at all, and in a system of gated worlds you may not be able to land anywhere yet)
  const lively = open.filter((p) => sys.contents[p.index].species.length);
  const species = open.flatMap((p) => sys.contents[p.index].species.filter((s) => s.special !== 'uv' || pr.has('uvFilter')));
  const id = pr.nextRequestId;
  const speed = pr.has('engine3') ? 650 : pr.has('engine2') ? 420 : 260;
  const stationAt = sys.station.group.position;

  type Spec = { key: string; icon: string; text: string; difficulty: Difficulty; base: number; need: Need; planet?: number; to?: { x: number; y: number; z: number }; extra?: number };
  const make = (s: Spec): Request | null => {
    // (the same words could come from a different key: two critters on one world can share a hint)
    if (taken(s.key) || board.some((r) => r.text === s.text) || pr.recentRequests.some((r) => r.text === s.text)) return null;
    // long enough to get there and back from the station, however far it is
    const to = s.to ?? (s.planet !== undefined ? sys.planets[s.planet].group.position : null);
    const travel = to ? Math.hypot(stationAt.x - to.x, stationAt.y - to.y, stationAt.z - to.z) / speed + 25 : 40;
    const limit = Math.ceil((SEARCH[s.difficulty] + 2 * travel + (s.extra ?? 0)) / 30) * 30;
    return { id, kind: 'need', key: s.key, icon: s.icon, text: s.text, reward: pay(s.base), need: s.need, difficulty: s.difficulty, limit, planet: s.planet };
  };

  /** Who a creature shot should be of: a species you know by name, or else any creature on one planet. */
  const someone = (filter: (s: Species) => boolean = () => true): { label: string; need: Need; planet: number; p: SolarSystem['planets'][number]; key: string } | null => {
    const names = species.filter((s) => known(s) && filter(s));
    if (names.length && Math.random() < 0.6) {
      const s = pick(names);
      return { label: `A <b>${s.name}</b>`, need: { subject: s.id }, planet: s.planet.index, p: s.planet, key: s.id };
    }
    const ps = open.filter((p) => sys.contents[p.index].species.some(filter));
    if (!ps.length) return null;
    const p = pick(ps);
    return { label: `A creature on <b>${p.name}</b>`, need: { kind: 'creature', planet: p.index }, planet: p.index, p, key: `p${p.index}` };
  };
  const walkers = (s: Species) => s.gait !== 'swim';
  const landmarks = (p: SolarSystem['planets'][number]) => sys.contents[p.index].landmarks;
  const withLandmarks = open.filter((p) => landmarks(p).length);
  const livelyLandmarks = withLandmarks.filter((p) => lively.includes(p));
  /** Only when there's someone to photograph. */
  const critter = (r: () => Request | null) => () => (species.length ? r() : null);

  const options: (() => Request | null)[] = [
    // --- creatures, first and foremost ---
    () => {
      const s = species.filter((x) => !known(x) && !taken(`first-${x.id}`));
      if (!s.length) return null;
      const x = pick(s);
      return make({ key: `first-${x.id}`, icon: '❔', text: `The first ever photo of a mystery critter on <b>${x.planet.name}</b>. <i>${x.hint}</i>`, difficulty: 'medium', base: 120, need: { subject: x.id }, planet: x.planet.index });
    },
    () => {
      const s = species.filter((x) => known(x) && !taken(`doing-${x.id}`));
      if (!s.length) return null;
      const x = pick(s);
      const tags = ['Sleeping', ...(x.gait !== 'swim' && x.gait !== 'float' && x.behavior !== 'giant' ? ['Snacking'] : []), ...(x.behavior === 'curious' ? ['Happy'] : []), ...x.acts.map((a) => ACT_TAGS[a]?.label).filter(Boolean) as string[]];
      const tag = pick(tags);
      return make({ key: `doing-${x.id}`, icon: '🎯', text: `A <b>${x.name}</b> ${DOING[tag] ?? 'caught ' + tag.toLowerCase()}`, difficulty: 'medium', base: 150, need: { subject: x.id, tags: [tag] }, planet: x.planet.index });
    },
    () => {
      if (!lively.length) return null;
      const p = pick(lively);
      return make({ key: 'night', icon: '🌙', text: `Any creature on <b>${p.name}</b>, photographed at night`, difficulty: 'easy', base: 110, need: { kind: 'creature', planet: p.index, night: true }, planet: p.index });
    },
    critter(() => make({ key: 'two', icon: '👯', text: 'Two different species in one photo', difficulty: 'medium', base: 140, need: { minSpecies: 2 } })),
    () => {
      const who = someone();
      return who && make({ key: 'stars', icon: '⭐', text: `${who.label} in a perfect ★★★ shot: big, centred and looking at you`, difficulty: 'medium', base: 150, need: { ...who.need, stars: 3 }, planet: who.planet });
    },
    critter(() => make({ key: 'group', icon: '🐾', text: 'A group shot: three or more of the same critter', difficulty: 'easy', base: 120, need: { tags: ['Group shot'] } })),
    critter(() => make({ key: 'baby', icon: '🍼', text: 'A baby critter (they tag along after their parents)', difficulty: 'medium', base: 140, need: { tags: ['Baby!'] } })),
    critter(() => make({ key: 'social', icon: '💬', text: 'Two critters chatting, or playing chase', difficulty: 'medium', base: 150, need: { tags: ['Chatting', 'Playing chase'] } })),
    critter(() => make({ key: 'posing', icon: '😎', text: 'A critter posing for the camera (hold your camera up nearby and wait)', difficulty: 'easy', base: 130, need: { tags: ['Posing!'] } })),
    critter(() => make({ key: 'trick', icon: '🎪', text: 'Any critter in the middle of a trick: a dance, a twirl, a roll…', difficulty: 'easy', base: 130, need: { tags: TRICKS } })),
    () => (species.some((s) => s.behavior === 'flyer') ? make({ key: 'flight', icon: '🕊️', text: 'A flying critter, up in the air', difficulty: 'easy', base: 120, need: { tags: ['In flight'] } }) : null),
    () => (species.some((s) => s.gait === 'swim') ? make({ key: 'splash', icon: '💦', text: 'A swimmer leaping out of the water, mid-splash', difficulty: 'hard', base: 220, need: { tags: ['Splash!'] } }) : null),
    () => {
      const uv = species.filter((s) => s.special === 'uv');
      if (!uv.length) return null;
      const p = pick(uv).planet;
      return make({ key: 'uv', icon: '🟣', text: `A creature on <b>${p.name}</b> that only shows up through your UV filter`, difficulty: 'medium', base: 180, need: { kind: 'creature', planet: p.index, facts: ['uv'] }, planet: p.index });
    },

    // --- how the shot is composed ---
    () => {
      const who = someone(walkers);
      return who && make({ key: 'closeup', icon: '🔍', text: `An extreme close-up of ${who.label.replace(/^A /, 'a ')}: fill the whole frame with it`, difficulty: 'medium', base: 170, need: { ...who.need, facts: ['closeup'] }, planet: who.planet });
    },
    () => {
      const who = someone();
      return who && make({ key: 'wide', icon: '🏞️', text: `${who.label}, tiny in a big landscape: shoot from a long way off`, difficulty: 'easy', base: 130, need: { ...who.need, facts: ['wide'] }, planet: who.planet });
    },
    () => {
      const hills = lively.filter((p) => p.biomeShare('high') + p.biomeShare('peak') > 0.02);
      if (!hills.length) return null;
      const p = pick(hills);
      return make({ key: 'bg-mountains', icon: '⛰️', text: `A creature on <b>${p.name}</b> with mountains rising behind it`, difficulty: 'medium', base: 180, need: { kind: 'creature', planet: p.index, facts: ['bg-mountains'] }, planet: p.index });
    },
    () => {
      const seas = lively.filter((p) => p.hasLiquid && p.biomeShare('sea') > 0.1);
      if (!seas.length) return null;
      const p = pick(seas);
      const what = p.type.water?.kind === 'lava' ? 'the lava sea' : p.type.water?.kind === 'goo' ? 'the glowing goo' : 'the sea';
      return make({ key: 'bg-sea', icon: '🌊', text: `A creature on <b>${p.name}</b> with ${what} behind it`, difficulty: 'medium', base: 170, need: { kind: 'creature', planet: p.index, facts: ['bg-sea'] }, planet: p.index });
    },
    () => {
      const who = someone(walkers);
      return who && make({ key: 'bg-stars', icon: '✨', text: `${who.label} against the starry night sky: get down low and look up`, difficulty: 'hard', base: 220, need: { ...who.need, night: true, facts: ['bg-stars'] }, planet: who.planet });
    },
    () => {
      const who = someone(walkers);
      return who && make({ key: 'bg-sky', icon: '☁️', text: `${who.label} against a clear daytime sky: get down low and look up`, difficulty: 'easy', base: 130, need: { ...who.need, night: false, facts: ['bg-sky'] }, planet: who.planet });
    },
    critter(() => make({ key: 'sunset', icon: '🌅', text: 'A creature in front of a sunset or sunrise', difficulty: 'hard', base: 220, need: { inFrame: [CREATURE], scenery: '-S-(sunset|sunrise)$' } })),
    critter(() => make({ key: 'window', icon: '🪟', text: 'A creature seen through one of your ship\'s windows: get right up to the glass, and let it fill your view', difficulty: 'medium', base: 170, need: { inFrame: [CREATURE], facts: ['window'] } })),

    // --- two things in one shot ---
    critter(() => make({ key: 'with-ship', icon: '🚀', text: 'A creature in the same shot as your ship', difficulty: 'medium', base: 160, need: { inFrame: [CREATURE], scenery: '^S-ship$' } })),
    () => {
      const ps = lively.filter((p) => p.features?.moon);
      if (!ps.length) return null;
      const p = pick(ps);
      return make({ key: 'with-moon', icon: '🌙', text: `A creature on <b>${p.name}</b> with its moon in the sky behind it`, difficulty: 'hard', base: 240, need: { inFrame: [CREATURE], planet: p.index, scenery: `^${p.index}-S-moon$` }, planet: p.index });
    },
    () => (sys.planets.length > 1 && species.length ? make({ key: 'with-planet', icon: '🪐', text: 'A creature with another world hanging in the sky behind it', difficulty: 'hard', base: 240, need: { inFrame: [CREATURE], scenery: '^S-planet-' } }) : null),
    () => {
      if (!livelyLandmarks.length) return null;
      const p = pick(livelyLandmarks);
      return make({ key: 'with-landmark', icon: '🗿', text: `A creature and a landmark together, on <b>${p.name}</b>`, difficulty: 'medium', base: 190, need: { inFrame: [CREATURE, `^${p.index}-L`] }, planet: p.index });
    },
    () => {
      if (!lively.length) return null;
      const p = pick(lively);
      return make({ key: 'with-plant', icon: '🌸', text: `A creature beside a rare plant, on <b>${p.name}</b>`, difficulty: 'medium', base: 180, need: { inFrame: [CREATURE, `^${p.index}-F$`] }, planet: p.index });
    },

    // --- landmarks and plants ---
    () => {
      if (!withLandmarks.length) return null;
      const p = pick(withLandmarks);
      const lm = pick(landmarks(p));
      const name = pr.known(lm.id) ? `<b>${lm.name}</b> on ${p.name}` : `a landmark on <b>${p.name}</b>`;
      return make({ key: 'landmark-sunset', icon: '🌇', text: `The sun rising or setting right behind ${name}`, difficulty: 'hard', base: 260, need: { inFrame: [pr.known(lm.id) ? `^${lm.id}$` : `^${p.index}-L`], scenery: `^${p.index}-S-(sunset|sunrise)$` }, planet: p.index });
    },
    () => {
      if (!withLandmarks.length) return null;
      const p = pick(withLandmarks);
      return make({ key: 'landmark-night', icon: '🏛️', text: `A landmark on <b>${p.name}</b>, at night`, difficulty: 'easy', base: 110, need: { kind: 'landmark', planet: p.index, night: true }, planet: p.index });
    },
    () => {
      if (!open.length) return null;
      const p = pick(open);
      return make({ key: 'plant-night', icon: p.type.fauna === 'none' ? '🪨' : '🌿', text: `${p.type.fauna === 'none' ? 'A rare find' : 'A rare plant'} on <b>${p.name}</b>, by night`, difficulty: 'medium', base: 150, need: { kind: 'flora', planet: p.index, night: true }, planet: p.index });
    },

    // --- your pets ---
    () => (pr.pets.length ? make({ key: 'pet', icon: '💖', text: 'A nice portrait of one of your pets: the researchers love them', difficulty: 'easy', base: 90, need: { facts: ['pet'] } }) : null),
    () => (pr.pets.length >= 3 ? make({ key: 'pets', icon: '🐾', text: 'Three or more of your pets in one photo', difficulty: 'medium', base: 150, need: { facts: ['pets'] } }) : null),

    // --- out in space ---
    () => {
      const p = pick(sys.planets);
      return make({ key: 'orbit', icon: '🪐', text: `<b>${p.name}</b> from orbit: fill the frame, through a window`, difficulty: 'easy', base: 110, need: { scenery: `^SP-orbit-${p.index}$` }, planet: p.index });
    },
    () => {
      const p = pick(sys.planets);
      return make({ key: 'crescent', icon: '🌒', text: `A crescent <b>${p.name}</b>: from space, on its night side`, difficulty: 'hard', base: 220, need: { facts: [`crescent-${p.index}`] }, planet: p.index });
    },
    () => {
      const ps = sys.planets.filter((p) => p.features?.moon);
      if (!ps.length) return null;
      const p = pick(ps);
      return make({ key: 'space-moon', icon: '🌙', text: `<b>${p.name}</b> and its moon, together in one shot from space`, difficulty: 'medium', base: 170, need: { scenery: `^SP-moon-${p.index}$` }, planet: p.index });
    },
    () => {
      const ps = sys.planets.filter((p) => p.features?.rings);
      if (!ps.length) return null;
      const p = pick(ps);
      return make({ key: 'space-rings', icon: '💫', text: `The rings of <b>${p.name}</b> from space, seen from above or below`, difficulty: 'medium', base: 170, need: { scenery: `^SP-rings-${p.index}$` }, planet: p.index });
    },
    () => make({ key: 'station', icon: '🛰️', text: 'A portrait of Home Station from outside: the crew want a new picture for the wall', difficulty: 'easy', base: 90, need: { scenery: '^SP-station$' } }),
    () => make({ key: 'sun', icon: STAR.icon, text: `${STAR.Word}, up close: fly in as near as the ${STAR.danger} allows`, difficulty: 'medium', base: 170, need: { scenery: '^SP-sun$' }, to: { x: 0, y: 0, z: 0 } }),
    () => make({ key: 'orbital-sunrise', icon: '🌄', text: 'An orbital sunrise: the sun peeking over the edge of a world, from space', difficulty: 'hard', base: 240, need: { scenery: '^SP-sunrise$' } }),
    () => (sys.planets.length > 1 ? make({ key: 'pair', icon: '🪐', text: 'Two worlds in one shot, from space', difficulty: 'medium', base: 160, need: { scenery: '^SP-pair$' } }) : null),
    () => make({ key: 'family', icon: '👪', text: 'A family portrait of the worlds in this system, from far out past the last orbit', difficulty: 'hard', base: 260, need: { scenery: '^SP-family$' }, extra: 60 }),

    // --- rare events: there's no telling when one will turn up, so these get longer ---
    () => make({ key: 'any-event', icon: '📡', text: 'Any rare event: on a planet or out in space, keep your eyes open', difficulty: 'hard', base: 240, need: { scenery: '^E-' }, extra: 240 }),
    () => make({ key: 'space-event', icon: '🌌', text: 'A rare event out in space: watch the windows as you travel', difficulty: 'hard', base: 260, need: { scenery: `^E-(${SPACE_KINDS.join('|')})$` }, extra: 300 }),
  ];
  for (let tries = 0; tries < 30; tries++) {
    const r = pick(options)();
    if (r) { pr.nextRequestId++; return r; }
  }
  return null;
}

/** These requests have left the board: don't offer the same ones again for a while. */
export function retireRequests(pr: Progress, gone: Request[]) {
  for (const r of gone) if (!r.urgent) pr.recentRequests.push({ text: r.text, wait: REISSUE_WAIT });
}

/** Keep the board full. */
export function refillRequests(sys: SolarSystem, pr: Progress) {
  while (pr.requests.filter((r) => !r.urgent).length < BOARD_SIZE) {
    const r = newRequest(sys, pr);
    if (!r) break;
    pr.requests.push(r);
  }
}

/** An urgent request for an announced event. */
export function eventRequest(e: RareEvent, pr: Progress): Request {
  const info = EVENTS[e.kind];
  const what = `the <b>${info.name}</b> ${info.scope !== 'space' ? `on <b>${e.planet.name}</b>` : info.where === 'sun' ? `by ${STAR.word}` : info.where === 'far' ? 'from space' : `in space near <b>${e.planet.name}</b>`}`;
  return {
    id: pr.nextRequestId++, kind: 'event', key: e.id, icon: info.icon, urgent: true, eventUid: e.uid, what,
    text: `Urgent: ${what}, before ${info.plural ? "they're gone" : "it's over"}!`,
    reward: pay(220), planet: e.planet.index, event: e.id,
  };
}
