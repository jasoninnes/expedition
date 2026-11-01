import type { Photo, Progress } from './progress';
import type { SolarSystem } from '../world/system';
import type { Species } from '../world/creatures';
import { ACT_TAGS } from '../world/creatureRig';
import { EVENTS, type EventKind, type RareEvent } from '../world/events';
import { BALANCE } from './balance';

/** A photo request on the station's board: deliver a matching photo (by selling it) for a reward. */
export interface Request {
  id: number;
  kind: 'species' | 'speciesDoing' | 'nightCreature' | 'twoSpecies' | 'threeStars' | 'sunsetCreature' | 'landmarkNight' | 'group' | 'baby' | 'social' | 'posing' | 'trick' | 'anyEvent' | 'event';
  icon: string;
  text: string;
  reward: number;
  planet?: number;
  subject?: string;
  tag?: string;
  event?: string;
  /** Tied to an announced event: it disappears when the event ends, unless you already have the shot. */
  urgent?: boolean;
  eventUid?: number;
  /** A photo in the roll fills it (so we only cheer once). */
  ready?: boolean;
}

const TRICKS = new Set(Object.values(ACT_TAGS).map((t) => t!.label));
const DOING: Record<string, string> = {
  Sleeping: 'fast asleep', Snacking: 'having a snack', Happy: 'playing happily', Dancing: 'busting a move', Twirling: 'doing a twirl',
  Rolling: 'rolling about', Stretching: 'having a big stretch', 'Shaking off': 'shaking off', Wiggling: 'doing a wiggle',
  Sniffing: 'sniffing around', 'Loop-the-loop': 'looping the loop', 'Posing!': 'striking a pose',
};
const isCreatureId = (id: string) => /^\d+-\d+$/.test(id);

/** Does this photo fill the request? */
export function fills(r: Request, p: Photo): boolean {
  const scenery = p.scenery ?? [];
  switch (r.kind) {
    case 'species': return p.subjectId === r.subject;
    case 'speciesDoing': return p.subjectId === r.subject && p.tags.includes(r.tag!);
    case 'nightCreature': return p.kind === 'creature' && !!p.night && p.planet === r.planet;
    case 'twoSpecies': return new Set((p.subjects ?? []).filter(isCreatureId)).size >= 2;
    case 'threeStars': return p.stars === 3 && p.planet === r.planet;
    case 'sunsetCreature': return p.kind === 'creature' && scenery.some((s) => /-S-(sunset|sunrise)$/.test(s.id));
    case 'landmarkNight': return p.kind === 'landmark' && !!p.night && p.planet === r.planet;
    case 'group': return p.tags.includes('Group shot');
    case 'baby': return p.tags.includes('Baby!');
    case 'social': return p.tags.includes('Chatting') || p.tags.includes('Playing chase');
    case 'posing': return p.tags.includes('Posing!');
    case 'trick': return p.tags.some((t) => TRICKS.has(t));
    case 'anyEvent': return scenery.some((s) => s.id.startsWith('E-'));
    // (space events can be snapped from anywhere out there)
    case 'event': return scenery.some((s) => s.id === r.event) && (p.planet === r.planet || EVENTS[r.event!.slice(2) as EventKind]?.scope === 'space');
  }
}

const pay = (base: number) => Math.max(10, Math.round((base * BALANCE.requestReward) / 10) * 10);
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

/** A fresh request that suits where the player can go and what they know, avoiding ones already on the board. */
export function newRequest(sys: SolarSystem, pr: Progress): Request | null {
  const open = sys.planets.filter((p) => !p.type.requirement || pr.has(p.type.requirement));
  const board = pr.requests;
  const taken = (k: Request['kind'], extra?: (r: Request) => boolean) => board.some((r) => r.kind === k && (!extra || extra(r)));
  const known = (s: Species) => pr.known(s.id);
  const species = open.flatMap((p) => sys.contents[p.index].species.filter((s) => s.special !== 'uv' || pr.has('uvFilter')));
  const id = pr.nextRequestId;
  const options: (() => Request | null)[] = [
    () => {
      const s = species.filter((x) => !known(x) && !taken('species', (r) => r.subject === x.id));
      if (!s.length) return null;
      const x = pick(s);
      return { id, kind: 'species', icon: '❔', text: `The first ever photo of a mystery critter on <b>${x.planet.name}</b>. <i>${x.hint}</i>`, reward: pay(120), subject: x.id, planet: x.planet.index };
    },
    () => {
      const s = species.filter((x) => known(x) && !taken('speciesDoing', (r) => r.subject === x.id));
      if (!s.length) return null;
      const x = pick(s);
      const tags = ['Sleeping', ...(x.gait !== 'swim' && x.gait !== 'float' && x.behavior !== 'giant' ? ['Snacking'] : []), ...(x.behavior === 'curious' ? ['Happy'] : []), ...x.acts.map((a) => ACT_TAGS[a]?.label).filter(Boolean) as string[]];
      const tag = pick(tags);
      return { id, kind: 'speciesDoing', icon: '🎯', text: `A <b>${x.name}</b> ${DOING[tag] ?? 'caught ' + tag.toLowerCase()}`, reward: pay(150), subject: x.id, tag, planet: x.planet.index };
    },
    () => {
      const p = pick(open);
      return taken('nightCreature') ? null : { id, kind: 'nightCreature', icon: '🌙', text: `Any creature on <b>${p.name}</b>, photographed at night`, reward: pay(110), planet: p.index };
    },
    () => (taken('twoSpecies') ? null : { id, kind: 'twoSpecies', icon: '👯', text: 'Two different species in one photo', reward: pay(140) }),
    () => {
      const p = pick(open);
      return taken('threeStars') ? null : { id, kind: 'threeStars', icon: '⭐', text: `A ★★★ photo of anything on <b>${p.name}</b>`, reward: pay(120), planet: p.index };
    },
    () => (taken('sunsetCreature') ? null : { id, kind: 'sunsetCreature', icon: '🌅', text: 'A creature in front of a sunset or sunrise', reward: pay(170) }),
    () => {
      const p = pick(open);
      return taken('landmarkNight') ? null : { id, kind: 'landmarkNight', icon: '🏛️', text: `A landmark on <b>${p.name}</b>, at night`, reward: pay(110), planet: p.index };
    },
    () => (taken('group') ? null : { id, kind: 'group', icon: '🐾', text: 'A group shot: three or more of the same critter', reward: pay(120) }),
    () => (taken('baby') ? null : { id, kind: 'baby', icon: '🍼', text: 'A baby critter (they tag along after their parents)', reward: pay(140) }),
    () => (taken('social') ? null : { id, kind: 'social', icon: '💬', text: 'Two critters chatting, or playing chase', reward: pay(150) }),
    () => (taken('posing') ? null : { id, kind: 'posing', icon: '😎', text: 'A critter posing for the camera (hold your camera up nearby and wait)', reward: pay(130) }),
    () => (taken('trick') ? null : { id, kind: 'trick', icon: '🎪', text: 'Any critter in the middle of a trick: a dance, a twirl, a roll…', reward: pay(130) }),
    () => (taken('anyEvent') ? null : { id, kind: 'anyEvent', icon: '📡', text: 'Any rare event (watch the star chart for reports)', reward: pay(160) }),
  ];
  for (let tries = 0; tries < 20; tries++) {
    const r = pick(options)();
    if (r) { pr.nextRequestId++; return r; }
  }
  return null;
}

/** Keep three regular requests on the board. */
export function refillRequests(sys: SolarSystem, pr: Progress) {
  while (pr.requests.filter((r) => !r.urgent).length < 3) {
    const r = newRequest(sys, pr);
    if (!r) break;
    pr.requests.push(r);
  }
}

/** An urgent request for an announced event. */
export function eventRequest(e: RareEvent, pr: Progress): Request {
  const info = EVENTS[e.kind];
  return {
    id: pr.nextRequestId++, kind: 'event', icon: info.icon, urgent: true, eventUid: e.uid,
    text: `Urgent: the <b>${info.name}</b> ${info.scope !== 'space' ? `on <b>${e.planet.name}</b>` : info.where === 'sun' ? 'by the sun' : info.where === 'far' ? 'from space' : `in space near <b>${e.planet.name}</b>`}, before it's over!`,
    reward: pay(220), planet: e.planet.index, event: e.id,
  };
}
