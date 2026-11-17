import * as THREE from 'three';
import { toon, glowTexture, heartTexture } from '../core/gfx';
import { Rng, cuteName, damp } from '../core/rng';
import { buildRig, RigAnimator, ACT_SOUND, type Rig, type Plan, type Act, type Voice, type CreatureSound } from './creatureRig';
import type { BotKind } from './creatureBot';
import type { Planet } from './planet';
import type { Biome } from './planetTypes';
import type { Subject } from '../game/subject';

export type Behavior = 'grazer' | 'curious' | 'skittish' | 'flyer' | 'swimmer' | 'giant';
export type Special = 'none' | 'uv' | 'bait' | 'nocturnal';

/** A critter's extras, beyond its body plan (see creatureParts.ts). */
export interface Parts {
  hair: 'none' | 'tuft' | 'spikes' | 'mane' | 'tendrils' | 'sprout' | 'acorn' | 'leafHat';
  mouth: 'smile' | 'cat' | 'beak' | 'open' | 'buck';
  eyeStyle: 'round' | 'sleepy' | 'sparkle' | 'lash' | 'visor';
  /** What its wings look like, if it has any. */
  wings: 'plain' | 'butterfly' | 'dragonfly' | 'feather' | 'dragon';
  feet: 'plain' | 'paws' | 'duck' | 'boots';
  arms: 'none' | 'stubby' | 'tentacle';
  extra: 'none' | 'bow' | 'flower' | 'sail' | 'moss';
  mark: 'none' | 'hearts' | 'stars' | 'patch';
  cheeks: 'blush' | 'puffy' | 'freckles';
}

export interface Species {
  id: string;
  name: string;
  planet: Planet;
  behavior: Behavior;
  special: Special;
  rarity: number;
  baseValue: number;
  size: number;
  speed: number;
  gait: 'hop' | 'walk' | 'float' | 'swim';
  legs: number;
  shape: 'ball' | 'egg' | 'bean' | 'long';
  color: string;
  belly: string;
  accent: string;
  glow: string;
  ears: 'none' | 'cat' | 'bunny' | 'round' | 'antenna' | 'horns' | 'antlers' | 'floppy' | 'unicorn' | 'ram' | 'crown' | 'bulb' | 'coil' | 'moth' | 'leaf' | 'finEars';
  /** Overall build: blob, four-legged with a head, long neck, stacked, tall, segmented, shelled, tentacled, and the newer ones. */
  plan: Plan;
  /** Extras (from generator version 7: older critters, and pets made from them, have none). */
  parts?: Parts;
  /** What sort of robot it is (when its plan is 'bot'). */
  bot?: BotKind;
  /** How high it floats, if not high in the sky (metres, lowest and highest). */
  cruise?: [number, number];
  deco: { crest: boolean; snoot: boolean; whiskers: boolean; collar: boolean; stripes: boolean };
  /** Its favourite little idle acts. */
  acts: Act[];
  voice: Voice;
  tail: 'none' | 'puff' | 'long' | 'fin' | 'curly' | 'spade' | 'ribbon' | 'lantern' | 'fan' | 'fishtail';
  wings: boolean;
  eyes: number;
  eyeSize: number;
  spots: boolean;
  /** Body plan beyond the usual blob. */
  form: 'normal' | 'pumpkin' | 'ghost' | 'bat';
  fangs: boolean;
  /** Eye glow colour (spooky critters), or null for normal shiny eyes. */
  glowEyes: string | null;
  /** Spots and accents glow (radioactive critters). */
  glowSpots: boolean;
  /** Awake at night, asleep by day (ghosts and bats). */
  nightOwl: boolean;
  pitch: number;
  biomes: Biome[];
  groups: number;
  groupSize: [number, number];
  hint: string;
}

/** Multiplier on creature group counts (planets also shrank ~28%, so per-area density is ~2.2× the first build). */
export const CREATURE_DENSITY = 1.15;

const PASTELS = ['#ffb3c7', '#ffd59e', '#fff1a1', '#b8f2a6', '#a6e8f2', '#b8c6ff', '#d8b8ff', '#ffc2e8', '#ffffff', '#ffcf8a', '#9fe8d0', '#f7a8a8', '#c8a2ff', '#9fd4ff'];
const ACCENTS = ['#ff6f91', '#ff9a3c', '#6c5ce7', '#00b8a9', '#f8c630', '#e84a5f', '#3fa7d6', '#ff7eb6'];
const GLOWS = ['#7ffcff', '#ff7ff0', '#b6ff7f', '#ffe97f', '#a98bff'];
const SPOOKY_COLORS = ['#9fe870', '#b68cff', '#7fe0c8', '#ff9ad0', '#ffb36b', '#8fa8ff'];
const RAD_COLORS = ['#d8ff8a', '#b8f27a', '#fff38a', '#9fffd0', '#e6ffb0', '#c8ffb0'];
const RAD_GLOWS = ['#9dff4a', '#e8ff4a', '#4affb0'];

function spookyName(rng: Rng): string {
  return rng.pick(['Boo', 'Grim', 'Gloom', 'Hob', 'Spook', 'Murk', 'Fang', 'Wisp', 'Batty', 'Pump', 'Ghoul', 'Creep', 'Shade', 'Mope', 'Hex'])
    + rng.pick(['ly', 'kin', 'bit', 'let', 'sy', 'ums', 'bo', 'wig', 'ble', 'kins', 'nubs']);
}

function botName(rng: Rng): string {
  return rng.pick(['Bit', 'Zip', 'Volt', 'Pixel', 'Servo', 'Cog', 'Nano', 'Beep', 'Widget', 'Gizmo', 'Byte', 'Sprocket', 'Diode', 'Blip', 'Giga', 'Tinker', 'Whirr', 'Kilo'])
    + rng.pick(['-3', '-7', '-42', '-X', '-9', 'bot', 'let', 'ette', 'y', ' Jr', ' Mk II', 'o']);
}

const HINTS: Record<Behavior, string> = {
  grazer: 'Grazes in herds on open ground.',
  curious: 'Friendly and curious. Might come say hi.',
  skittish: 'Very shy. Crouch (C) and approach slowly.',
  flyer: 'Flutters high above the ground.',
  swimmer: 'Lives in the sea. Sometimes leaps out!',
  giant: 'A gentle giant. Rarely seen.',
};
const SPECIAL_HINTS: Record<Special, string> = {
  none: '',
  uv: 'Only visible through a UV filter.',
  bait: 'Hides in burrows. Lured out by bait.',
  nocturnal: 'Only comes out at night.',
};

/** Generate the creature roster for a planet. */
export function makeSpecies(planet: Planet, rng: Rng, special: Special, tier: number, version: number): Species[] {
  const list: Species[] = [];
  if (planet.type.fauna === 'none') return list;
  const waterOk = planet.hasLiquid && planet.type.water?.kind === 'water';
  // swimmers need a real sea to live in: some dry worlds' seas are tiny, or missing altogether
  const swim = waterOk && rng.chance(0.6) && planet.biomeShare('sea') > 0.03;
  const kinds: Behavior[] = ['grazer', 'curious', 'skittish', swim ? 'swimmer' : 'flyer'];
  if (special !== 'none') kinds.push(rng.pick(['grazer', 'curious', 'skittish'] as Behavior[]));
  if (rng.chance(0.6)) kinds.push('giant');
  kinds.forEach((behavior, i) => {
    const sp = i === 4 && special !== 'none' ? special : 'none';
    const r = rng.fork('sp' + i);
    const rarity = behavior === 'giant' ? 3 : sp !== 'none' ? 3 : behavior === 'skittish' || behavior === 'flyer' || behavior === 'swimmer' ? 2 : 1;
    const base = [0, 20, 40, 85][rarity] * tier + (behavior === 'giant' ? 30 : 0);
    const size =
      behavior === 'giant' ? r.range(3.2, 4.5) :
      behavior === 'grazer' ? r.range(0.7, 1.1) :
      behavior === 'swimmer' ? r.range(1.0, 2.0) :
      behavior === 'curious' ? r.range(0.32, 0.5) : r.range(0.4, 0.7);
    const gait: Species['gait'] = behavior === 'flyer' ? 'float' : behavior === 'swimmer' ? 'swim' : r.chance(0.45) ? 'hop' : 'walk';
    const legs = gait === 'walk' ? r.pick([2, 4, 4, 6]) : gait === 'hop' ? r.pick([0, 0, 2]) : 0;
    const color = r.pick(PASTELS);
    list.push({
      id: `${planet.index}-${i}`,
      name: cuteName(r),
      planet,
      behavior,
      special: sp,
      rarity,
      baseValue: Math.round(base),
      size,
      speed: (behavior === 'giant' ? 1.6 : behavior === 'skittish' ? 4.5 : behavior === 'swimmer' ? 3.5 : 2.4) * (0.8 + r.next() * 0.4),
      gait,
      legs,
      shape: r.pick(['ball', 'egg', 'bean', 'long'] as const),
      color,
      belly: r.pick(['#ffffff', '#fff6e0', '#ffe8f0']),
      accent: r.pick(ACCENTS),
      glow: r.pick(GLOWS),
      ears: behavior === 'swimmer' ? 'none' : r.pick(['none', 'cat', 'bunny', 'round', 'antenna', 'horns'] as const),
      tail: behavior === 'swimmer' ? 'fin' : r.pick(['none', 'puff', 'long', 'puff'] as const),
      wings: behavior === 'flyer',
      eyes: r.chance(0.12) ? 1 : r.chance(0.08) ? 3 : 2,
      eyeSize: r.range(0.9, 1.35),
      spots: r.chance(0.45),
      form: 'normal',
      plan: 'blob',
      deco: { crest: false, snoot: false, whiskers: false, collar: false, stripes: false },
      acts: [],
      voice: 'chirp',
      fangs: false,
      glowEyes: null,
      glowSpots: false,
      nightOwl: false,
      pitch: behavior === 'giant' ? 0.05 : 1 - Math.min(1, size) * 0.6 + r.range(-0.1, 0.1),
      biomes: behavior === 'swimmer' ? ['sea'] : behavior === 'giant' ? ['low', 'high'] : r.chance(0.3) ? ['low', 'high', 'beach'] : ['low', 'beach'],
      groups: Math.round((behavior === 'grazer' ? 12 : behavior === 'giant' ? 3 : sp !== 'none' ? 7 : 9) * CREATURE_DENSITY),
      groupSize: behavior === 'grazer' ? [3, 6] : behavior === 'giant' ? [1, 1] : behavior === 'curious' ? [1, 3] : [1, 3],
      hint: [HINTS[behavior], SPECIAL_HINTS[sp]].filter(Boolean).join(' '),
    });
    shapeBody(list[list.length - 1], r.fork('body'));
    if (version >= 7) dressUp(list[list.length - 1], r.fork('parts'));
  });
  if (planet.type.polarCaps) for (const s of list) if (s.behavior === 'grazer' && rng.chance(0.4)) s.biomes = ['polar', 'low'];
  // every creature lives somewhere this world really has (its field notes say where, so that had better exist)
  const real = (b: Biome) => planet.biomeShare(b) > 0.01;
  for (const s of list) {
    if (s.gait === 'swim') continue;
    const ok = s.biomes.filter(real);
    s.biomes = ok.length ? ok : (['low', 'high', 'beach', 'peak', 'polar'] as Biome[]).filter(real).slice(0, 2);
  }
  if (planet.type.fauna === 'spooky') list.forEach((s, i) => spookify(s, rng.fork('spooky' + i)));
  if (planet.type.fauna === 'radiant') list.forEach((s, i) => irradiate(s, rng.fork('rad' + i)));
  if (planet.type.fauna === 'robot') list.forEach((s, i) => cyberize(s, rng.fork('bot' + i)));
  if (planet.type.fauna === 'sea') list.forEach((s, i) => seaify(s, rng.fork('sea' + i)));
  if (planet.type.fauna === 'spirit') list.forEach((s, i) => spiritize(s, rng.fork('spirit' + i)));
  // no two critters on a world share a name: the first keeps it, and any others get new ones
  const names = new Set<string>();
  for (const s of list) {
    while (names.has(s.name)) s.name = planet.type.fauna === 'spooky' ? spookyName(rng) : planet.type.fauna === 'robot' ? botName(rng) : cuteName(rng);
    names.add(s.name);
  }
  return list;
}

const PLANS: Record<Behavior, Plan[]> = {
  grazer: ['quad', 'quad', 'longneck', 'shell', 'blob', 'segmented', 'stack'],
  curious: ['blob', 'stack', 'tall', 'quad', 'octo', 'blob'],
  skittish: ['blob', 'quad', 'tall', 'segmented', 'blob', 'stack'],
  flyer: ['blob', 'blob', 'tall', 'longneck'],
  swimmer: ['blob', 'blob', 'segmented', 'octo'],
  giant: ['longneck', 'quad', 'shell', 'stack', 'tall'],
};
const WALK_ACTS: Act[] = ['wiggle', 'spin', 'sniff', 'stretch', 'dance', 'shake', 'look', 'sit'];

/** Pick a body plan, decorations, favourite acts and a voice (drawn from the species' own rng, so names and colours stay put). */
function shapeBody(s: Species, r: Rng) {
  s.plan = r.pick(PLANS[s.behavior]);
  // plans that need particular legs or gaits
  if (s.gait !== 'float' && s.gait !== 'swim') {
    if (s.plan === 'quad' || s.plan === 'longneck') { s.gait = 'walk'; s.legs = 4; }
    else if (s.plan === 'segmented' || s.plan === 'octo') { s.gait = 'walk'; s.legs = 0; }
    else if (s.plan === 'shell') { s.gait = 'walk'; s.legs = r.chance(0.5) ? 0 : 4; s.speed *= 0.6; }
    else if (s.plan === 'stack' || s.plan === 'tall') s.legs = s.gait === 'hop' ? 0 : 2;
  } else s.legs = 0;
  if (s.plan === 'shell' && s.legs === 0) s.ears = 'antenna'; // snail eye-stalks
  if ((s.plan === 'quad' || s.plan === 'longneck' || s.behavior === 'giant') && s.ears === 'horns' && r.chance(0.5)) s.ears = 'antlers';
  const swim = s.gait === 'swim';
  s.deco = {
    crest: r.chance(0.25),
    snoot: !swim && r.chance(0.4),
    whiskers: r.chance(0.5),
    collar: r.chance(0.3),
    stripes: !s.spots && r.chance(0.3),
  };
  const pool: Act[] = s.gait === 'float' ? ['loop', 'spin', 'wiggle'] : swim ? ['spin', 'wiggle', 'shake']
    : [...WALK_ACTS, ...(s.plan === 'blob' && s.shape === 'ball' ? ['roll' as Act] : [])];
  s.acts = r.shuffle([...pool]).slice(0, 3);
  s.voice = s.behavior === 'giant' ? 'honk' : s.size < 0.5 ? r.pick(['squeak', 'chirp', 'trill'] as Voice[]) : r.pick(['chirp', 'boop', 'trill', 'squeak'] as Voice[]);
}

/** Bodies from generator version 7 on: about half of each kind of critter gets one, the rest stay with the older ones. */
const NEW_PLANS: Record<Behavior, Plan[]> = {
  grazer: ['fluff', 'fluff', 'chick', 'snail', 'dragon', 'stilt', 'mushroom'],
  curious: ['chick', 'chick', 'mushroom', 'fluff', 'stilt', 'dragon'],
  skittish: ['chick', 'stilt', 'fluff', 'mushroom'],
  flyer: ['puffer', 'jelly', 'jelly', 'dragon', 'chick'],
  swimmer: ['jelly', 'puffer', 'jelly'],
  giant: ['dragon', 'dragon', 'mushroom', 'fluff', 'snail', 'stilt'],
};

/** Give a critter a newer body perhaps, and extras either way. (From its own stream of numbers: nothing else changes.) */
function dressUp(s: Species, r: Rng) {
  const swim = s.gait === 'swim';
  const float = s.gait === 'float';
  const ground = !swim && !float;
  if (r.chance(0.55)) {
    s.plan = r.pick(NEW_PLANS[s.behavior]);
    if (ground) {
      switch (s.plan) {
        case 'chick': s.legs = 2; break;
        case 'fluff': if (s.gait === 'walk') s.legs = 4; else s.legs = 0; break;
        case 'snail': s.gait = 'walk'; s.legs = 0; s.speed *= 0.55; break;
        case 'dragon': case 'stilt': s.gait = 'walk'; s.legs = 4; break;
        case 'mushroom': s.legs = s.gait === 'walk' ? 2 : 0; break;
      }
    }
    if (s.acts.includes('roll')) s.acts = s.acts.map((a) => (a === 'roll' ? 'wiggle' : a));
  }
  const p: Parts = {
    hair: 'none', mouth: 'smile', eyeStyle: 'round', wings: 'plain', feet: 'plain', arms: 'none', extra: 'none', mark: 'none', cheeks: 'blush',
  };
  const plan = s.plan;
  // ears and antennae, in far more kinds
  if (!swim && plan !== 'mushroom') {
    if (plan === 'snail') s.ears = r.pick(['bulb', 'antenna', 'coil'] as const);
    else if (plan === 'jelly') s.ears = r.pick(['none', 'none', 'bulb'] as const);
    else if (plan === 'puffer') s.ears = r.pick(['none', 'none', 'finEars', 'coil', 'bulb'] as const);
    else if (plan === 'dragon') s.ears = r.pick(['horns', 'horns', 'ram', 'unicorn', 'finEars'] as const);
    else if (r.chance(0.65)) s.ears = r.pick(['cat', 'bunny', 'round', 'floppy', 'floppy', 'unicorn', 'ram', 'bulb', 'bulb', 'coil', 'moth', 'moth', 'leaf', 'finEars', 'antenna', 'crown'] as const);
  } else if (swim && plan === 'jelly') s.ears = 'none';
  else if (swim && r.chance(0.5)) s.ears = r.pick(['finEars', 'bulb', 'none'] as const);
  else if (plan === 'mushroom') s.ears = 'none';
  // tails
  if (plan === 'dragon') s.tail = 'spade';
  else if (plan === 'chick') s.tail = r.pick(['fan', 'fan', 'puff', 'none'] as const);
  else if (plan === 'puffer') s.tail = 'fin';
  else if (plan === 'mushroom' || plan === 'jelly' || plan === 'snail') s.tail = 'none';
  else if (!swim && r.chance(0.55)) s.tail = r.pick(['curly', 'curly', 'spade', 'ribbon', 'lantern', 'fan', 'puff', 'long'] as const);
  else if (swim && r.chance(0.3)) s.tail = 'lantern';
  // wings: a flyer always has them, and now and then a little ground critter does too
  if (plan === 'dragon') { s.wings = true; p.wings = 'dragon'; }
  else if (plan === 'puffer' || plan === 'jelly') s.wings = false;
  else if (float) p.wings = r.pick(['butterfly', 'butterfly', 'dragonfly', 'feather', 'plain'] as const);
  else if (ground && s.behavior !== 'giant' && plan !== 'snail' && plan !== 'fluff' && r.chance(0.15)) { s.wings = true; p.wings = r.pick(['butterfly', 'feather', 'dragonfly'] as const); }
  // heads and faces
  if (plan === 'chick') p.mouth = r.chance(0.8) ? 'beak' : 'smile';
  else p.mouth = r.pick(['smile', 'smile', 'cat', 'cat', 'open', 'buck'] as const);
  p.eyeStyle = s.eyes === 1 ? r.pick(['round', 'sparkle'] as const) : r.pick(['round', 'round', 'sparkle', 'sparkle', 'sleepy', 'lash'] as const);
  p.cheeks = r.pick(['blush', 'blush', 'blush', 'puffy', 'freckles'] as const);
  if (plan !== 'mushroom' && plan !== 'jelly' && plan !== 'puffer' && !swim && r.chance(0.42)) {
    p.hair = plan === 'fluff' ? r.pick(['tuft', 'sprout'] as const) : r.pick(['tuft', 'tuft', 'spikes', 'mane', 'tendrils', 'tendrils', 'sprout'] as const);
  }
  // limbs
  if (plan === 'chick') p.feet = 'duck';
  else if (plan === 'dragon' || plan === 'fluff' || plan === 'quad' || plan === 'longneck') p.feet = r.pick(['paws', 'paws', 'plain'] as const);
  else if (s.legs) p.feet = r.pick(['plain', 'paws', 'boots', 'duck'] as const);
  if (ground && (plan === 'blob' || plan === 'mushroom')) p.arms = r.pick(['none', 'stubby', 'stubby', 'tentacle'] as const);
  else if (swim && plan === 'blob') p.arms = r.pick(['none', 'tentacle'] as const);
  // little extras
  if (r.chance(0.3) && plan !== 'jelly' && plan !== 'puffer') {
    p.extra = plan === 'snail' || plan === 'mushroom' || plan === 'fluff' ? r.pick(['bow', 'flower'] as const) : r.pick(['bow', 'flower', 'sail'] as const);
  }
  if (plan !== 'jelly' && plan !== 'puffer' && plan !== 'snail' && plan !== 'fluff' && plan !== 'mushroom' && r.chance(0.3)) {
    p.mark = r.pick(['hearts', 'stars', 'patch'] as const);
    if (p.mark !== 'patch') s.spots = false;
  }
  if (plan === 'dragon') s.deco.crest = s.deco.snoot = true;
  // (these don't show any spots or tails, so their field notes shouldn't mention them)
  if (plan === 'puffer' || plan === 'jelly' || plan === 'snail' || plan === 'fluff' || plan === 'mushroom') s.spots = false;
  if (plan === 'segmented' || plan === 'octo') s.tail = 'none';
  s.parts = p;
}

/** Halloween restyle: grazers become walking pumpkins, curious ones ghosts, flyers bats, the rest fanged little monsters. */
function spookify(s: Species, r: Rng) {
  s.name = spookyName(r);
  s.spots = false;
  switch (s.behavior) {
    case 'grazer':
      Object.assign(s, { form: 'pumpkin', plan: 'blob', wings: false, parts: undefined, acts: ['wiggle', 'spin', 'sit'], shape: 'ball', color: r.pick(['#ff9a3c', '#ffa94d', '#f5822a', '#f4efe4']), ears: 'none', tail: 'none', eyes: 2, glowEyes: '#ffd84a' });
      if (s.gait === 'hop') s.legs = 0;
      s.hint = s.hint.replace('Grazes in herds', 'Waddles about in pumpkin patches');
      break;
    case 'curious':
      Object.assign(s, { form: 'ghost', plan: 'blob', wings: false, parts: undefined, acts: ['spin', 'wiggle', 'look'], voice: 'boop', nightOwl: true, gait: 'float', legs: 0, shape: 'egg', color: '#f6f2ff', belly: '#ffffff', ears: 'none', tail: 'none', eyes: 2, eyeSize: r.range(1.2, 1.5) });
      s.hint = s.hint.replace('Friendly and curious', 'A friendly little ghost') + ' Naps by day, floats about at night.';
      break;
    case 'flyer':
      Object.assign(s, { form: 'bat', plan: 'blob', wings: true, parts: undefined, acts: ['loop', 'spin', 'wiggle'], voice: 'squeak', nightOwl: true, shape: 'ball', color: r.pick(['#5a4282', '#4a3570', '#634590']), belly: '#7a63a8', ears: 'cat', tail: 'none', eyes: 2, fangs: true, glowEyes: r.pick(['#ffd84a', '#ff7a7a', '#9dff7a']) });
      s.hint = 'Flaps about on leathery wings after dark.';
      break;
    case 'giant':
      Object.assign(s, { color: r.pick(['#8a6fcb', '#6fbf8a', '#5a4a8a']), eyes: 1, eyeSize: 1.35, ears: 'horns', tail: 'long', fangs: true, spots: true });
      s.hint = 'A big, grumpy-looking monster. Actually a total softie.';
      break;
    default:
      Object.assign(s, { color: r.pick(SPOOKY_COLORS), eyes: r.pick([1, 3, 3, 2]), ears: r.pick(['horns', 'antenna', 'horns'] as const), fangs: true, spots: r.chance(0.5), glowEyes: r.chance(0.4) ? '#d8ff6a' : null });
  }
}

/** Which robots each kind of critter can be. */
const BOTS: Record<Behavior, BotKind[]> = {
  grazer: ['mech', 'mech', 'tread', 'walker'],
  curious: ['wheel', 'wheel', 'walker', 'tread'],
  skittish: ['spider', 'spider', 'wheel'],
  flyer: ['drone'],
  swimmer: ['drone'],
  giant: ['mech', 'walker', 'tread', 'spider'],
};
const BOT_HINTS: Partial<Record<Behavior, string>> = {
  grazer: 'Trundles about in packs, scanning the ground.',
  curious: 'Friendly and nosy. It really wants to scan you.',
  skittish: 'Scuttles away from sudden moves. Crouch (C) and approach slowly.',
  flyer: 'A little drone, buzzing high above the ruins.',
  giant: 'A huge old machine. Rarely seen, and still running after all this time.',
};
const METALS = ['#e4e7f4', '#ccd4ec', '#bce4ec', '#ecdcf4', '#f4e8d8', '#c4ccdc', '#dcf4e8', '#f4d4e0'];
const NEONS = ['#5ff5ff', '#ff6fe0', '#b8ff6f', '#ffd84a', '#a98bff', '#ff8f6f'];

/** Cyber restyle: nearly everyone's a little robot; the rest are critters with a machine or two built in. */
function cyberize(s: Species, r: Rng) {
  s.name = botName(r);
  s.color = r.pick(METALS);
  s.glow = r.pick(NEONS);
  s.glowSpots = true;
  s.spots = false;
  s.wings = false;
  const hint = BOT_HINTS[s.behavior];
  if (hint) s.hint = [hint, SPECIAL_HINTS[s.special]].filter(Boolean).join(' ');
  const part: Parts = s.parts ?? { hair: 'none', mouth: 'smile', eyeStyle: 'round', wings: 'plain', feet: 'plain', arms: 'none', extra: 'none', mark: 'none', cheeks: 'blush' };
  s.parts = { ...part, hair: 'none', extra: 'none', mark: 'none', arms: 'none', wings: 'plain', feet: 'plain', cheeks: 'blush' };
  const cyborg = (['blob', 'quad', 'tall', 'stack', 'chick', 'stilt', 'longneck'] as Plan[]).includes(s.plan) && s.behavior !== 'flyer' && r.chance(0.22);
  if (cyborg) {
    // (lines around its body, a visor, and something electric on its head)
    s.deco = { ...s.deco, stripes: true, crest: false, collar: false, whiskers: false };
    s.parts.eyeStyle = 'visor';
    s.parts.mouth = 'smile';
    s.eyes = 2;
    s.ears = r.pick(['coil', 'bulb', 'antenna'] as const);
    if (s.tail !== 'none') s.tail = 'curly';
    s.glowEyes = s.glow;
    s.acts = s.acts.map((a) => (a === 'roll' ? 'wiggle' : a));
    return;
  }
  s.plan = 'bot';
  s.bot = r.pick(BOTS[s.behavior]);
  s.deco = { crest: false, snoot: false, whiskers: false, collar: false, stripes: false };
  s.ears = r.pick(['antenna', 'antenna', 'bulb', 'coil', 'coil', 'none', 'crown'] as const);
  s.tail = s.bot === 'mech' || s.bot === 'walker' ? r.pick(['curly', 'none'] as const) : 'none';
  s.eyes = r.chance(0.2) ? 1 : r.chance(0.08) ? 3 : 2;
  s.parts.eyeStyle = r.pick(['round', 'round', 'sparkle', 'lash', 'visor'] as const);
  s.acts = s.acts.map((a) => (a === 'roll' ? 'wiggle' : a));
  s.voice = s.size < 0.5 ? r.pick(['squeak', 'boop'] as Voice[]) : s.behavior === 'giant' ? 'honk' : 'boop';
  if (s.gait === 'float') { s.legs = 0; return; }
  s.gait = 'walk';
  s.legs = s.bot === 'mech' ? 4 : s.bot === 'walker' ? 2 : s.bot === 'spider' ? 6 : 0;
}

const NO_PARTS: Parts = { hair: 'none', mouth: 'smile', eyeStyle: 'round', wings: 'plain', feet: 'plain', arms: 'none', extra: 'none', mark: 'none', cheeks: 'blush' };
const REEF_COLORS = ['#ffb36b', '#ff8fa8', '#8fd8ff', '#ffe27f', '#b8a8ff', '#7fe8c8', '#ffffff', '#ff9fd0'];
const SEA_HINTS: Partial<Record<Behavior, string>> = {
  grazer: 'Scuttles about the reef in little crowds.',
  curious: 'Swims right through the thick air. Might come over for a look.',
  skittish: 'Darts away if you rush at it. Crouch (C) and approach slowly.',
  flyer: 'Glides high overhead, as if the whole sky were sea.',
  giant: 'A huge, gentle shape cruising over the coral. Rarely seen.',
};

/** Sky Reef restyle: fish, rays and jellies swim through the air; crabs and snails keep to the sand. */
function seaify(s: Species, r: Rng) {
  s.color = r.pick(REEF_COLORS);
  s.parts = { ...NO_PARTS, eyeStyle: r.pick(['round', 'sparkle', 'sparkle'] as const), cheeks: r.pick(['blush', 'blush', 'puffy'] as const), mouth: r.pick(['smile', 'cat', 'open'] as const) };
  s.wings = false;
  s.spots = r.chance(0.4);
  s.deco = { crest: false, snoot: false, whiskers: false, collar: false, stripes: !s.spots && r.chance(0.7) };
  s.ears = 'none';
  s.tail = 'none';
  s.eyes = 2;
  const swimmers: Record<Behavior, Plan[]> = {
    grazer: ['crab', 'crab', 'snail'],
    curious: ['fish', 'fish', 'puffer', 'seahorse'],
    skittish: ['fish', 'seahorse', 'seahorse'],
    flyer: ['ray', 'ray', 'jelly'],
    swimmer: ['fish'],
    giant: ['ray', 'fish', 'jelly'],
  };
  s.plan = r.pick(swimmers[s.behavior]);
  if (s.plan === 'crab' || s.plan === 'snail') {
    s.gait = 'walk';
    s.legs = s.plan === 'crab' ? 6 : 0;
    s.ears = s.plan === 'crab' ? 'antenna' : r.pick(['bulb', 'antenna'] as const);
    if (s.plan === 'snail') s.speed *= 0.55;
  } else {
    s.gait = 'float';
    s.legs = 0;
    if (s.behavior === 'giant') s.size = r.range(2.6, 3.8);
    s.acts = r.shuffle<Act>(['loop', 'spin', 'wiggle']).slice(0, 3);
    s.biomes = ['low', 'high'];
    // (they're down among the coral, mostly: within reach of a camera)
    s.cruise = s.behavior === 'flyer' ? [8, 16] : s.behavior === 'giant' ? [14, 24] : [2.5, 7];
    if (s.plan === 'fish') { s.tail = 'fishtail'; s.deco.stripes = !s.spots; }
    if (s.plan === 'ray') { s.tail = 'long'; s.spots = r.chance(0.5); s.deco.stripes = false; }
  }
  if (s.acts.includes('roll')) s.acts = s.acts.map((a) => (a === 'roll' ? 'wiggle' : a));
  const hint = SEA_HINTS[s.behavior];
  if (hint) s.hint = [hint, SPECIAL_HINTS[s.special]].filter(Boolean).join(' ');
}

const SPIRIT_COLORS = ['#f4f0e0', '#e8f4dc', '#f8ecd8', '#e4ecf4', '#f4e4e8'];
const SPIRIT_HINTS: Partial<Record<Behavior, string>> = {
  grazer: 'Plods about the moss in slow little groups.',
  curious: 'A shy little forest spirit. It may toddle over if you keep still.',
  skittish: 'Hops off at the first sudden move. Crouch (C) and approach slowly.',
  flyer: 'A soft little light, drifting among the trees.',
  swimmer: 'A koi, lazily circling the pond. Sometimes it leaps!',
  giant: 'Very old, and covered in moss. It seems to be thinking about something.',
};

/** Moss Garden restyle: little forest spirits and frogs, mossy tortoises, wisps of light, and koi in the ponds. */
function spiritize(s: Species, r: Rng) {
  s.parts = { ...NO_PARTS, eyeStyle: r.pick(['round', 'sparkle', 'sleepy'] as const), cheeks: 'blush', mouth: r.pick(['smile', 'cat', 'smile'] as const) };
  s.wings = false;
  s.spots = false;
  s.deco = { crest: false, snoot: false, whiskers: false, collar: false, stripes: false };
  s.eyes = 2;
  s.tail = 'none';
  s.ears = 'none';
  const hint = SPIRIT_HINTS[s.behavior];
  if (hint) s.hint = [hint, SPECIAL_HINTS[s.special]].filter(Boolean).join(' ');
  if (s.acts.includes('roll')) s.acts = s.acts.map((a) => (a === 'roll' ? 'wiggle' : a));
  switch (s.behavior) {
    case 'grazer':
      // a tortoise with a garden on its back
      s.plan = 'shell';
      s.gait = 'walk';
      s.legs = 4;
      s.speed *= 0.5;
      s.color = r.pick(['#a8c88f', '#b8c8a0', '#c8c8a0']);
      s.accent = '#7f9f6a';
      s.parts.extra = 'moss';
      s.parts.feet = 'paws';
      break;
    case 'curious':
      s.plan = 'spirit';
      s.gait = 'hop';
      s.legs = 0;
      s.color = r.pick(SPIRIT_COLORS);
      s.belly = s.color;
      s.parts.hair = r.pick(['acorn', 'leafHat', 'sprout'] as const);
      s.parts.arms = r.pick(['stubby', 'none'] as const);
      break;
    case 'skittish':
      if (r.chance(0.5)) {
        s.plan = 'frog';
        s.gait = 'hop';
        s.legs = 0;
        s.color = r.pick(['#8fd87f', '#a8e08f', '#7fc8a0', '#c8e07f']);
        s.parts.mouth = 'smile';
      } else {
        s.plan = 'spirit';
        s.gait = 'hop';
        s.legs = 0;
        s.color = r.pick(SPIRIT_COLORS);
        s.belly = s.color;
        s.parts.hair = r.pick(['acorn', 'leafHat'] as const);
      }
      break;
    case 'flyer':
      s.plan = 'wisp';
      s.gait = 'float';
      s.legs = 0;
      s.color = r.pick(['#fff4c8', '#d8fff0', '#ffe8f4']);
      s.glow = r.pick(['#ffe88f', '#a8ffd8', '#ffc8e8']);
      s.glowSpots = true;
      s.cruise = [2, 7];
      s.acts = ['spin', 'wiggle', 'loop'];
      break;
    case 'swimmer':
      s.plan = 'fish';
      s.color = r.pick(['#fff4ec', '#ffe8d8', '#ffffff']);
      s.accent = r.pick(['#ff7f4f', '#ff5f3f', '#ffa84f']);
      s.tail = 'fishtail';
      s.spots = true;
      break;
    case 'giant':
      if (r.chance(0.6)) {
        s.plan = 'shell';
        s.gait = 'walk';
        s.legs = 4;
        s.speed *= 0.6;
        s.color = r.pick(['#a8b890', '#98b090']);
        s.accent = '#6f8f60';
        s.parts.extra = 'moss';
        s.parts.feet = 'paws';
      } else {
        // a great forest deer
        s.plan = 'longneck';
        s.gait = 'walk';
        s.legs = 4;
        s.color = r.pick(['#c8b89a', '#d8c8b0']);
        s.ears = 'antlers';
        s.parts.extra = 'moss';
        s.parts.hair = 'sprout';
      }
      break;
  }
}

/** Radioactive restyle: zesty colours, glowing spots, and the odd extra eye. */
function irradiate(s: Species, r: Rng) {
  if (s.special === 'uv') return;
  s.color = r.pick(RAD_COLORS);
  s.glow = r.pick(RAD_GLOWS);
  s.spots = true;
  s.glowSpots = true;
  if (r.chance(0.35)) s.eyes = 3;
}

export interface CreatureContext {
  /** Player position in this planet's local space (null if not on foot here). */
  player: THREE.Vector3 | null;
  playerSprinting: boolean;
  playerCrouched: boolean;
  playerFlying: boolean;
  uvOn: boolean;
  baits: { dir: THREE.Vector3; until: number }[];
  time: number;
  sound: (kind: CreatureSound, pitch: number, worldPos: THREE.Vector3) => void;
  /** The player is holding the camera up, looking along `camDir` (planet-local). */
  framing: boolean;
  camDir: THREE.Vector3 | null;
  /** Game time of the last critter whistle. */
  whistleAt: number;
  /** Is there something solid here that it can't walk through? (Worlds with buildings.) */
  solid?: (dir: THREE.Vector3) => boolean;
}

type State = 'idle' | 'wander' | 'flee' | 'approach' | 'play' | 'sleep' | 'eat' | 'hidden' | 'breach' | 'goHome' | 'social' | 'migrate';

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

/** One living creature on a planet surface. */
export class Creature implements Subject {
  readonly kind = 'creature' as const;
  readonly rig: Rig;
  dir: THREE.Vector3;
  heading: THREE.Vector3;
  /** Which way the body faces: turns towards `heading` smoothly (never snaps round). */
  private face = new THREE.Vector3();
  home: THREE.Vector3;
  state: State = 'idle';
  private timer = 0;
  private target = new THREE.Vector3();
  readonly anim: RigAnimator;
  private alt = 0;
  private vAlt = 0;
  private speedNow = 0;
  private emergedUntil = 0;
  private sparkle: THREE.Sprite | null = null;
  private flyAlt: number;
  private nextBreach = 5 + Math.random() * 15;
  active = false;
  isNight = false;
  private burrow: THREE.Mesh | null = null;
  /** Rig scale (babies are smaller) and voice pitch (babies are squeakier). */
  readonly scale: number;
  readonly pitch: number;
  /** A baby follows its parent around. */
  readonly parent: Creature | null;
  /** Visitors passing through in a migration event: they keep walking towards `target`. */
  readonly migrant: boolean;
  private partner: Creature | null = null;
  private socialKind: 'chat' | 'chase' = 'chat';
  private socialLead = false;
  private nextBeat = 0;
  /** Until this time it stops to look at the player (whistle, posing). */
  private attentiveUntil = 0;
  private lastWhistle = 0;
  /** Woken by a pat: stays up until then, even in its bedtime. */
  private awakeUntil = 0;
  /** Happy hops still to do after a pat. */
  private loveHops = 0;
  /** Hearts that float up after a pat (made the first time it's petted). */
  private hearts: { s: THREE.Sprite; life: number }[] | null = null;

  constructor(readonly species: Species, home: THREE.Vector3, rng: Rng, opts: { parent?: Creature; migrant?: boolean } = {}) {
    this.parent = opts.parent ?? null;
    this.migrant = !!opts.migrant;
    this.scale = species.size * (this.parent ? 0.55 : 1);
    this.pitch = Math.min(1.2, species.pitch + (this.parent ? 0.3 : 0));
    this.rig = buildRig(species);
    this.rig.root.scale.setScalar(this.scale);
    this.anim = new RigAnimator(this.rig, species);
    this.home = home.clone();
    this.dir = home.clone();
    const t = new THREE.Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1));
    this.heading = t.sub(this.dir.clone().multiplyScalar(t.dot(this.dir))).normalize();
    this.face.copy(this.heading);
    this.flyAlt = species.form === 'ghost' ? rng.range(0.5, 1.4) : species.cruise ? rng.range(species.cruise[0], species.cruise[1]) : rng.range(9, 20);
    this.state = species.special === 'bait' ? 'hidden' : 'idle';
    if (species.special === 'uv') {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: species.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.scale.setScalar(0.6);
      this.sparkle = sp;
    }
  }

  get id() { return this.species.id; }
  get name() { return this.species.name; }
  get base() { return this.species.baseValue; }
  get radius() { return this.scale * this.rig.extent; }
  get planet() { return this.species.planet; }
  get object() { return this.rig.root; }

  /** Attach the rig (and burrow, sparkle) to the planet group. */
  mount(parent: THREE.Object3D) {
    parent.add(this.rig.root);
    if (this.sparkle) parent.add(this.sparkle);
    if (this.species.special === 'bait') {
      const mound = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), toon('#8a6a4f'));
      const hole = new THREE.Mesh(new THREE.CircleGeometry(0.45, 12), toon('#2a1f1a'));
      hole.rotation.x = -Math.PI / 2;
      hole.position.y = 0.42;
      mound.add(hole);
      mound.scale.set(this.species.size * 1.6, this.species.size * 0.5, this.species.size * 1.6);
      const p = this.home.clone().multiplyScalar(this.planet.groundRadius(this.home) - 0.1);
      mound.position.copy(p);
      mound.quaternion.setFromUnitVectors(UP, this.home);
      parent.add(mound);
      this.burrow = mound;
    }
    this.place();
  }

  unmount() {
    this.rig.root.removeFromParent();
    this.sparkle?.removeFromParent();
    if (this.hearts) for (const h of this.hearts) h.s.removeFromParent();
    this.hearts = null;
    this.burrow?.removeFromParent();
  }

  /** Is the creature out and photographable right now? */
  photographable(uvOn: boolean): boolean {
    if (!this.active || this.state === 'hidden') return false;
    if (this.species.special === 'uv' && !uvOn) return false;
    return true;
  }

  behaviorTag(): { label: string; mult: number } | null {
    switch (this.state) {
      case 'sleep': return { label: 'Sleeping', mult: 1.5 };
      case 'eat': return { label: 'Snacking', mult: 1.5 };
      case 'breach': return { label: 'Splash!', mult: 1.8 };
      case 'play': return this.anim.tag() ?? { label: 'Happy', mult: 1.3 };
      case 'social': return this.socialKind === 'chat' ? { label: 'Chatting', mult: 1.3 } : { label: 'Playing chase', mult: 1.5 };
    }
    const act = this.anim.tag();
    if (act) return act;
    if (this.species.special === 'nocturnal' && this.isNight) return { label: 'Glowing', mult: 1.3 };
    if (this.species.behavior === 'flyer' && this.alt > 4) return { label: 'In flight', mult: 1.2 };
    if (this.parent) return { label: 'Baby!', mult: 1.35 };
    return null;
  }

  /** How much the creature faces a world point: 1 = looking right at it. */
  facing(worldPoint: THREE.Vector3): number {
    const fwd = _v.set(0, 0, 1).applyQuaternion(this.rig.root.getWorldQuaternion(new THREE.Quaternion()));
    const to = _v2.copy(worldPoint).sub(this.rig.root.getWorldPosition(new THREE.Vector3())).normalize();
    return fwd.dot(to);
  }

  worldCenter(out: THREE.Vector3): THREE.Vector3 {
    return this.rig.body.getWorldPosition(out);
  }

  update(dt: number, ctx: CreatureContext) {
    const s = this.species;
    const planet = s.planet;
    this.isNight = planet.sunElevation(this.dir) < -0.05;
    let speed = 0;
    this.timer -= dt;

    const p = ctx.player;
    const pDist = p ? _v.copy(this.dir).multiplyScalar(planet.R).distanceTo(p) : Infinity;

    // --- schedule-level states (sleep / hidden) ---
    const nocturnal = s.special === 'nocturnal';
    const restTime = nocturnal || s.nightOwl ? !this.isNight : this.isNight;
    if (s.special === 'bait') {
      if (this.state === 'hidden') {
        const bait = ctx.baits.find((b) => b.dir.angleTo(this.home) * planet.R < 45);
        if (bait) {
          this.emergedUntil = ctx.time + 45;
          this.emerge();
          this.state = 'idle';
          ctx.sound(s.voice, this.pitch, this.rig.root.getWorldPosition(_v2));
        }
      } else if (ctx.time > this.emergedUntil && (this.state === 'idle' || this.state === 'wander')) {
        this.state = 'goHome';
      }
    } else if (restTime && s.behavior !== 'swimmer' && !this.migrant) {
      if (nocturnal) { if (this.state !== 'hidden') { this.state = 'hidden'; } }
      else if (this.state !== 'sleep' && this.state !== 'flee' && ctx.time >= this.awakeUntil) { this.state = 'sleep'; this.alt = 0; }
    } else if (this.state === 'sleep' || this.state === 'hidden') {
      this.state = 'idle';
      this.timer = 1;
    }

    const here = () => this.rig.root.getWorldPosition(_v2);
    // --- the critter whistle: everyone nearby stops and looks your way ---
    if (p && ctx.whistleAt > this.lastWhistle && pDist < 45 && this.state !== 'hidden' && this.state !== 'sleep' && this.state !== 'flee') {
      this.lastWhistle = ctx.whistleAt;
      this.anim.stopAct();
      this.endSocial();
      if (!this.migrant) {
        this.state = s.behavior === 'curious' ? 'approach' : 'idle';
        this.timer = 3.5;
      }
      this.attentiveUntil = ctx.time + 3.5;
      if (Math.random() < 0.4) ctx.sound(s.voice, this.pitch, here());
    }
    // --- posing: some critters notice the camera and strike a pose ---
    if (p && ctx.framing && ctx.camDir && pDist < 22 && (this.state === 'idle' || this.state === 'wander') && s.behavior !== 'skittish' && !this.anim.act && Math.random() < dt * 0.35) {
      _v.copy(this.rig.root.position).sub(p).normalize();
      if (_v.dot(ctx.camDir) > 0.9) { this.state = 'idle'; this.timer = 3; this.attentiveUntil = ctx.time + 2.6; this.perform('pose', ctx); }
    }
    // --- babies stay close to their parent ---
    if (this.parent && this.parent.active && (this.state === 'idle' || this.state === 'wander')) {
      if (this.parent.state === 'flee') { this.state = 'flee'; this.timer = 3; }
      else if (this.dir.angleTo(this.parent.dir) * planet.R > 3) { this.state = 'wander'; this.target.copy(this.parent.dir); this.timer = 2; }
    }

    // --- reactions to the player ---
    if (p && this.state !== 'hidden' && this.state !== 'sleep') {
      if (s.behavior === 'skittish' || s.behavior === 'grazer') {
        // shy ones are brave while snacking (they only bolt if you get right up close); grazers only mind you if you rush them,
        // and while snacking, only if you rush right up (so you can walk up and pet them)
        const eating = this.state === 'eat';
        const fleeR = s.behavior === 'skittish'
          ? (eating ? (ctx.playerSprinting ? 4 : 2.5) : ctx.playerCrouched ? 7 : ctx.playerSprinting || ctx.playerFlying ? 26 : 16)
          : (ctx.playerSprinting || ctx.playerFlying ? (eating ? 4 : 9) : 0);
        const frozen = ctx.time < this.attentiveUntil && pDist > 4; // a whistle stops even shy ones for a moment
        if (pDist < fleeR && this.state !== 'flee' && !frozen) {
          this.state = 'flee';
          this.timer = 3 + Math.random() * 2;
          ctx.sound(s.voice, this.pitch, this.rig.root.getWorldPosition(_v2));
        }
      } else if (s.behavior === 'curious' && this.state !== 'eat') {
        if (pDist < 30 && pDist > 4.5 && this.state !== 'approach' && this.state !== 'play' && Math.random() < dt * 0.8) {
          this.state = 'approach';
          ctx.sound(s.voice, this.pitch, this.rig.root.getWorldPosition(_v2));
        }
      }
    }

    // --- bait attraction for ordinary walkers ---
    if (this.state !== 'hidden' && this.state !== 'flee' && this.state !== 'eat' && !this.migrant && s.gait !== 'swim' && s.gait !== 'float' && s.behavior !== 'giant') {
      for (const b of ctx.baits) {
        const d = b.dir.angleTo(this.dir) * planet.R;
        if (d < (s.special === 'bait' ? 60 : 28)) { this.target.copy(b.dir); this.state = 'eat'; break; }
      }
    }

    switch (this.state) {
      case 'idle': {
        if (this.migrant) { this.state = 'migrate'; break; }
        const attentive = ctx.time < this.attentiveUntil;
        if (p && (attentive || (pDist < 15 && s.behavior !== 'skittish'))) this.turnToward(p.clone().normalize(), dt, attentive ? 6 : 2);
        // hold still while performing a little act (or looking at you); now and then, start one
        if (this.anim.act || attentive) { this.timer = Math.max(this.timer, 0.5); break; }
        if (this.active && Math.random() < dt * 0.12) { this.perform(this.pickAct(), ctx); break; }
        if (this.timer <= 0) { this.pickWander(); this.state = 'wander'; this.timer = 4 + Math.random() * 6; }
        break;
      }
      case 'wander':
        speed = s.speed * 0.5;
        this.turnToward(this.target, dt, 1.5);
        if (this.dir.angleTo(this.target) * planet.R < 1.5 || this.timer <= 0) { this.state = 'idle'; this.timer = 2 + Math.random() * 5; }
        break;
      case 'flee':
        this.anim.stopAct();
        speed = s.speed * 2.2;
        if (p) {
          const away = _v2.copy(this.dir).multiplyScalar(planet.R).sub(p).add(this.dir.clone().multiplyScalar(planet.R));
          this.turnToward(away.normalize(), dt, 6);
        }
        if (this.timer <= 0) { this.state = this.migrant ? 'migrate' : 'idle'; this.timer = 1 + Math.random() * 3; }
        break;
      case 'social': {
        const q = this.partner;
        if (!q || q.partner !== this || q.state !== 'social' || !q.active || this.timer <= 0) { this.endSocial(); break; }
        if (this.socialKind === 'chat') {
          // face each other and take turns chirping, with the odd wiggle
          this.turnToward(q.dir, dt, 4);
          if (ctx.time > this.nextBeat) {
            this.nextBeat = ctx.time + 0.8 + Math.random() * 0.6;
            if (Math.random() < 0.55) {
              ctx.sound(s.voice, this.pitch, here());
              if (Math.random() < 0.35) this.anim.start(Math.random() < 0.5 ? 'wiggle' : 'look');
            }
          }
        } else if (this.socialLead) {
          // play chase: the leader zig-zags about, giggling
          speed = s.speed * 1.4;
          if (ctx.time > this.nextBeat) { this.nextBeat = ctx.time + 1.2 + Math.random(); this.pickWander(14); if (Math.random() < 0.4) ctx.sound('giggle', this.pitch, here()); }
          this.turnToward(this.target, dt, 4);
        } else {
          speed = s.speed * 1.5;
          this.turnToward(q.dir, dt, 5);
        }
        if (this.socialKind === 'chase' && this.alt <= 0.001 && Math.random() < dt * 1.5) this.vAlt = 3 + Math.random() * 1.5;
        break;
      }
      case 'migrate':
        speed = s.speed * 0.9;
        this.turnToward(this.target, dt, 1.2);
        break;
      case 'approach':
        speed = s.speed * 1.1;
        if (p) {
          this.turnToward(_v2.copy(p).normalize(), dt, 4);
          if (pDist < 4) { this.state = 'play'; this.timer = 6 + Math.random() * 6; }
          if (pDist > 40) this.state = 'idle';
        } else this.state = 'idle';
        break;
      case 'play':
        if (p) this.turnToward(_v2.copy(p).normalize(), dt, 5);
        if (this.anim.act) break;
        if (Math.random() < dt * 0.5) { this.perform(s.acts.includes('dance') ? 'dance' : this.pickAct(), ctx); break; }
        if (this.alt <= 0.001 && Math.random() < dt * 2.5) { this.vAlt = 4 + Math.random() * 2; if (Math.random() < 0.3) ctx.sound(s.voice, this.pitch, this.rig.root.getWorldPosition(_v2)); }
        if (this.timer <= 0 || pDist > 12) { this.state = 'idle'; this.timer = 4; }
        break;
      case 'eat': {
        const b = ctx.baits.find((b) => b.dir.angleTo(this.target) < 1e-4);
        if (!b) { this.state = s.special === 'bait' ? 'wander' : 'idle'; this.pickWander(); this.timer = 5; break; }
        const dist = this.dir.angleTo(b.dir) * planet.R;
        if (dist > 1.2 + s.size) { speed = s.speed * 1.2; this.turnToward(b.dir, dt, 4); }
        else this.turnToward(b.dir, dt, 4);
        break;
      }
      case 'goHome': {
        const dist = this.dir.angleTo(this.home) * planet.R;
        speed = s.speed * 0.8;
        this.turnToward(this.home, dt, 3);
        if (dist < 1) {
          if (s.special === 'bait') { this.state = 'hidden'; this.hide(); }
          else this.state = 'idle';
        }
        break;
      }
      case 'sleep':
      case 'hidden':
        break;
    }

    // swimmers: breach occasionally
    if (s.gait === 'swim' && this.state !== 'breach' && !restTime) {
      this.nextBreach -= dt;
      if (this.nextBreach <= 0) {
        this.state = 'breach'; this.vAlt = 9 + Math.random() * 3; this.alt = 0.01; this.nextBreach = 10 + Math.random() * 15;
        if (Math.random() < 0.5) this.anim.start('loop'); // a flip!
        ctx.sound(s.voice, this.pitch, this.rig.root.getWorldPosition(_v2));
      }
    }
    if (this.state === 'breach') {
      speed = s.speed * 2;
      if (this.alt <= 0 && this.vAlt < 0) { this.state = 'wander'; this.pickWander(); this.timer = 6; ctx.sound('splash', this.pitch, this.rig.root.getWorldPosition(_v2)); }
    }

    // --- turning: the body swings round towards the heading; on a big turn it slows right down and turns in place ---
    const turnLeft = this.turnBody(dt);
    const turnSlow = THREE.MathUtils.clamp(1.4 - Math.abs(turnLeft), 0.08, 1);

    // --- movement on the sphere ---
    this.speedNow += (speed * turnSlow - this.speedNow) * damp(5, dt);
    if (this.speedNow > 0.01) {
      const next = _v2.copy(this.dir).addScaledVector(this.heading, (this.speedNow * dt) / planet.R).normalize();
      const blocked = s.gait === 'swim' ? !planet.isLiquidAt(next) || planet.heightAt(next) > planet.seaLevel - 1.5 : planet.isLiquidAt(next) || (s.gait !== 'float' && !!ctx.solid?.(next));
      if (blocked) {
        this.heading.negate();
        if (this.state === 'wander') this.pickWander();
      } else this.dir.copy(next);
      // keep near home (except fleeing)
      if (this.state === 'wander' && this.dir.angleTo(this.home) * planet.R > 60) this.target.copy(this.home);
    }
    // re-project heading onto tangent plane
    this.heading.addScaledVector(this.dir, -this.heading.dot(this.dir)).normalize();

    // --- vertical motion: hops, flying, breaching ---
    const gravity = 18;
    if (s.gait === 'float') {
      const ghost = s.form === 'ghost';
      const want = this.state === 'sleep' ? 0 : this.flyAlt + Math.sin(ctx.time * (ghost ? 1.4 : 0.7) + this.anim.phase) * (ghost ? 0.35 : 2) + (p && pDist < 12 && s.behavior === 'flyer' ? 8 : 0);
      this.alt += (want - this.alt) * damp(1.2, dt);
    } else if (this.state === 'breach') {
      this.vAlt -= gravity * dt;
      this.alt += this.vAlt * dt;
      if (this.alt < 0) this.alt = 0;
    } else {
      if (s.gait === 'hop' && this.speedNow > 0.3 && this.alt <= 0) this.vAlt = 3 + this.speedNow * 0.4;
      if (this.loveHops > 0 && this.alt <= 0 && this.vAlt <= 0) { this.vAlt = 3.4; this.loveHops--; }
      this.vAlt -= gravity * dt;
      this.alt += this.vAlt * dt;
      if (this.alt < 0) { this.alt = 0; this.vAlt = 0; }
    }

    this.animate(dt, ctx);
    this.place();
  }

  private pickWander(around = 0) {
    const planet = this.species.planet;
    if (this.parent && !around) { this.target.copy(this.parent.dir); return; }
    const rand = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar((around || 50) / planet.R);
    this.target.copy(around ? this.dir : this.home).add(rand).normalize();
  }

  /** Free to start chatting or playing with another critter? */
  canSocialise(): boolean {
    const s = this.species;
    return this.active && !this.migrant && (this.state === 'idle' || this.state === 'wander') && !this.anim.act
      && s.gait !== 'swim' && s.gait !== 'float' && s.behavior !== 'giant' && s.special !== 'uv';
  }

  startSocial(q: Creature, kind: 'chat' | 'chase', lead: boolean, time: number) {
    this.partner = q;
    this.socialKind = kind;
    this.socialLead = lead;
    this.state = 'social';
    this.timer = kind === 'chat' ? 5 + Math.random() * 3 : 4 + Math.random() * 3;
    this.nextBeat = time + (lead ? 0 : 0.5);
    this.anim.stopAct();
  }

  private endSocial() {
    if (this.state === 'social') { this.state = 'idle'; this.timer = 2; }
    this.partner = null;
  }

  /** Point a migrant at the far end of its route. */
  setRoute(to: THREE.Vector3) {
    this.target.copy(to);
    this.state = 'migrate';
  }

  /** Swing the body's facing towards the heading at a capped rate (big creatures turn slower). Returns the angle still to go. */
  private turnBody(dt: number): number {
    const up = this.dir;
    this.face.addScaledVector(up, -this.face.dot(up));
    if (this.face.lengthSq() < 1e-8) this.face.copy(this.heading);
    this.face.normalize();
    const cross = _v2.crossVectors(this.face, this.heading).dot(up);
    const a = Math.atan2(cross, this.face.dot(this.heading));
    const maxRate = this.species.behavior === 'giant' ? 1.4 : 4.5;
    const step = THREE.MathUtils.clamp(a * damp(7, dt), -maxRate * dt, maxRate * dt);
    this.face.applyAxisAngle(up, step).normalize();
    return a - step;
  }

  private turnToward(targetDir: THREE.Vector3, dt: number, rate: number) {
    const desired = _v2.copy(targetDir).addScaledVector(this.dir, -targetDir.dot(this.dir));
    if (desired.lengthSq() < 1e-12) return;
    desired.normalize();
    this.heading.lerp(desired, damp(rate, dt)).normalize();
  }

  private emerge() {
    this.rig.root.visible = true;
    this.alt = 0;
    this.vAlt = 6;
  }
  private hide() {
    this.dir.copy(this.home);
  }

  private animate(dt: number, ctx: CreatureContext) {
    const s = this.species;
    const r = this.rig;
    this.anim.update(dt, {
      time: ctx.time, speed: this.speedNow, vAlt: this.vAlt, alt: this.alt, scale: this.scale,
      sleeping: this.state === 'sleep', eating: this.state === 'eat', breach: this.state === 'breach',
    });
    // visibility
    const uvHidden = s.special === 'uv' && !ctx.uvOn;
    r.root.visible = this.active && this.state !== 'hidden' && !uvHidden;
    if (this.sparkle) {
      const vis = this.active && uvHidden && this.state !== 'hidden';
      this.sparkle.visible = vis && Math.sin(ctx.time * 3 + this.anim.phase) > 0.6;
      this.sparkle.position.copy(r.root.position).addScaledVector(this.dir, r.hip * this.scale + 0.3);
      this.sparkle.scale.setScalar(0.3 + Math.random() * 0.3);
    }
    // hearts float up and fade
    if (this.hearts) for (const h of this.hearts) {
      if (h.life <= 0) continue;
      h.life -= dt;
      h.s.position.addScaledVector(this.dir, dt * 0.7);
      h.s.material.opacity = Math.min(1, h.life * 1.5);
      if (h.life <= 0) h.s.visible = false;
    }
  }

  /** Can it be petted right now? (A UV critter only while the UV filter shows it.) */
  pettable(uvOn: boolean): boolean {
    if (!this.active || this.state === 'hidden' || this.state === 'breach') return false;
    return this.species.special !== 'uv' || uvOn;
  }

  /**
   * A pat from the explorer. A sleeper wakes (and dozes off again before long); a shy one runs off; the rest show their love
   * with hearts, a happy sound and a hop or two, and a snacking one goes straight back to its snack.
   */
  pet(ctx: CreatureContext) {
    const s = this.species;
    const at = this.rig.root.getWorldPosition(new THREE.Vector3());
    if (this.state === 'sleep') {
      this.awakeUntil = ctx.time + 12 + Math.random() * 8;
      this.state = 'idle';
      this.timer = 2;
      ctx.sound('yawn', this.pitch, at);
    }
    this.endSocial();
    this.anim.stopAct();
    if (s.behavior === 'skittish') {
      this.state = 'flee';
      this.timer = 3 + Math.random() * 2;
      this.attentiveUntil = 0;
      this.awakeUntil = Math.max(this.awakeUntil, ctx.time + 8);
      ctx.sound(s.voice, this.pitch, at);
      return;
    }
    this.puffHearts(4);
    ctx.sound('giggle', this.pitch, at);
    if (s.gait !== 'float' && s.gait !== 'swim') this.loveHops = this.state === 'eat' ? 1 : 2;
    // (snacking: the hearts and a hop, and it never stopped eating)
    if (this.state === 'eat') return;
    if (!this.migrant) { this.state = 'idle'; this.timer = 3; }
    this.attentiveUntil = ctx.time + 2.5; // looks at you a moment
  }

  private puffHearts(n: number) {
    const parent = this.rig.root.parent;
    if (!parent) return;
    if (!this.hearts) {
      const mat = new THREE.SpriteMaterial({ map: heartTexture(), transparent: true, depthWrite: false });
      this.hearts = [];
      for (let i = 0; i < 6; i++) {
        const sp = new THREE.Sprite(mat.clone());
        sp.visible = false;
        parent.add(sp);
        this.hearts.push({ s: sp, life: 0 });
      }
    }
    const size = Math.max(0.3, Math.min(1.2, this.scale * this.rig.height * 0.35));
    const top = this.scale * this.rig.height + 0.2;
    const side = _v.copy(this.dir).cross(this.face).normalize();
    let k = 0;
    for (const h of this.hearts) {
      if (h.life > 0 || k >= n) continue;
      h.life = 1.3 + k * 0.15;
      h.s.scale.setScalar(size);
      h.s.position.copy(this.rig.root.position).addScaledVector(this.dir, top + k * 0.12).addScaledVector(side, (Math.random() - 0.5) * size * 1.6);
      h.s.material.opacity = 1;
      h.s.visible = true;
      k++;
    }
  }

  private pickAct(): Act {
    const a = this.species.acts;
    return a[Math.floor(Math.random() * a.length)];
  }

  /** Start a little idle performance, with its sound. */
  private perform(a: Act, ctx: CreatureContext) {
    this.anim.start(a);
    const snd = ACT_SOUND[a];
    if (snd) ctx.sound(snd === 'voice' ? this.species.voice : snd, this.pitch, this.rig.root.getWorldPosition(_v2));
  }

  /** Update the rig transform from dir/heading/alt (planet-local). */
  place() {
    const s = this.species;
    const planet = s.planet;
    const ground = planet.groundRadius(this.dir);
    const swimOffset = s.gait === 'swim' ? 0 : 0;
    this.rig.root.position.copy(this.dir).multiplyScalar(ground + this.alt + swimOffset);
    const right = _v.copy(this.dir).cross(this.face).normalize();
    if (right.lengthSq() < 1e-8) right.copy(this.dir).cross(this.heading).normalize();
    _m.makeBasis(right, this.dir, _v2.copy(right).cross(this.dir));
    this.rig.root.quaternion.setFromRotationMatrix(_m);
  }

  setActive(a: boolean) {
    this.active = a;
    if (!a) {
      this.rig.root.visible = false;
      if (this.sparkle) this.sparkle.visible = false;
    }
  }
}
