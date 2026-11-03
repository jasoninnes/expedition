import type { SolarSystem } from '../world/system';
import type { Planet } from '../world/planet';
import type { Biome, PlanetType } from '../world/planetTypes';
import type { Parts, Species } from '../world/creatures';
import { isStone, type LandmarkKind, type Landmark, type RareFloraSpecies } from '../world/landmarks';
import type { Progress } from './progress';
import { itemById } from './items';
import { KB } from '../ui/ui';
import { ACT_TAGS } from '../world/creatureRig';
import { EVENTS, type EventKind } from '../world/events';
import { STAR, STARS } from '../world/stars';

/** What the catalog's details panel shows for one entry. Strings may contain markup (key badges, bold). */
export interface FieldNotes {
  icon: string;
  kind: string;
  /** The opening line: personality or lore when discovered, the riddle when not. */
  lead: string;
  facts: [string, string][];
  tipsTitle: string;
  tips: string[];
}

const LOW_WORDS: Record<PlanetType['id'], string> = {
  cyber: 'neon ruins', reef: 'coral flats', moss: 'mossy gardens', greenhouse: 'steamy jungle', barren: 'dusty plains', verdant: 'grassy meadows', dune: 'rolling dunes', glacia: 'snowfields', ember: 'ash plains', mycel: 'mossy hollows',
  aqua: 'island meadows', prism: 'crystal meadows', rad: 'glowing grasslands', spooky: 'misty graveyards',
};
const BIOME_WORDS: Record<Biome, string> = { sea: 'the open sea', beach: 'the shores', low: 'the lowlands', high: 'the highlands', peak: 'the mountain tops', polar: 'the polar ice' };

function habitat(p: Planet, biomes: Biome[]): string {
  const words = biomes.map((b) => (b === 'low' ? LOW_WORDS[p.type.id] : BIOME_WORDS[b]));
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : words[0];
}

/** Where on the planet a direction lies (planet-local +Y is the spin axis). */
function whereOnPlanet(dir: { y: number }): string {
  return dir.y > 0.75 ? 'near the north pole' : dir.y > 0.3 ? 'in the northern half' : dir.y < -0.75 ? 'near the south pole' : dir.y < -0.3 ? 'in the southern half' : 'near the equator';
}

/** A reminder about the suit a world needs, if the player doesn't own it yet. */
function suitTip(p: Planet, pr: Progress): string[] {
  const req = p.type.requirement;
  return req && !pr.has(req) ? [`You'll need a <b>${itemById(req).name}</b> to go outside on ${p.name} (station shop).`] : [];
}

// ---------------------------------------------------------------- creatures

const PERSONALITY: Record<Species['behavior'], string> = {
  grazer: 'Easy-going and sociable. Spends its days nibbling and wandering about with its herd.',
  curious: 'Friendly and nosy. Stand still for a moment and it will probably wander over to say hello.',
  skittish: 'Shy and jumpy. It bolts at the first sign of a fast-moving explorer.',
  flyer: 'Light and breezy. Drifts high above the ground, dipping lower now and then to explore.',
  swimmer: 'Playful and splashy. Loves to leap clean out of the water.',
  giant: 'Slow, gentle and enormous. Rarely seen, and never in a hurry.',
};
const BOT_PERSONALITY: Record<Species['behavior'], string> = {
  grazer: 'Still doing the job it was built for, long after anyone told it to: scanning the ground and logging everything it finds.',
  curious: 'A helpful little machine with nobody left to help. It is very pleased to meet you.',
  skittish: 'A nervous little machine. Its sensors are far too sensitive, and it knows it.',
  flyer: 'A delivery drone with nothing left to deliver. It keeps doing its rounds anyway.',
  swimmer: 'A little machine that loves the water, against all advice.',
  giant: 'Enormous and very old, and it moves as if it might wake something. It only wants to be useful.',
};
const FORM_PERSONALITY: Partial<Record<Species['form'], string>> = {
  pumpkin: 'Waddles about the pumpkin patch with a candle-bright grin. Mostly harmless. Entirely adorable.',
  ghost: 'A shy-but-friendly little ghost that says "oo!" a lot. Naps through the day and floats about at night.',
  bat: 'A tiny night-flyer with little fangs and big glowing eyes. All squeak, no bite.',
};

function sizeWords(s: Species): [string, string] {
  const h = s.size * (s.legs ? 2.2 : 1.9);
  if (h < 0.9) return ['Tiny', 'about knee-high'];
  if (h < 1.5) return ['Small', 'about waist-high'];
  if (h < 2.6) return ['Medium', 'about as tall as you'];
  if (h < 6) return ['Large', 'twice your height or more'];
  return ['Enormous', 'towering over everything'];
}

function looks(s: Species): string {
  const bits: string[] = [];
  if (s.form === 'pumpkin') bits.push('a carved, glowing face', 'a curly stem');
  if (s.form === 'ghost') bits.push('a wavy little sheet', 'big round eyes');
  if (s.eyes === 1) bits.push('one big eye');
  if (s.eyes === 3) bits.push('three eyes');
  if (s.glowEyes && s.form !== 'pumpkin') bits.push('glowing eyes');
  const body: Partial<Record<Species['plan'], string>> = { chick: 'a round, birdy body', puffer: 'a puffed-up, spiky body', jelly: 'a see-through bell with long ribbons', snail: 'a spiral shell on its back', dragon: 'a tiny dragon\'s build', mushroom: 'a big spotted cap', stilt: 'very long, thin legs', fluff: 'a thick coat of wool', bot: 'a boxy metal body', fish: 'a plump fish\'s body', ray: 'great soft wings', crab: 'two big claws', seahorse: 'a curled-up tail', spirit: 'a small, pale, very calm body', frog: 'a wide smile and bug eyes', wisp: 'a little flame on top' };
  if (body[s.plan]) bits.push(body[s.plan]!);
  const ears: Record<string, string> = { cat: 'pointy ears', bunny: 'long floppy ears', round: 'round ears', antenna: 'bobbly antennae', horns: 'little horns', floppy: 'droopy ears', unicorn: 'a single spiral horn', ram: 'curly horns', crown: 'what looks a lot like a crown', bulb: 'glowing antennae', coil: 'springy antennae', moth: 'feathery antennae', leaf: 'leafy ears', finEars: 'finny ears' };
  if (ears[s.ears]) bits.push(ears[s.ears]);
  const hair: Partial<Record<Parts['hair'], string>> = { tuft: 'a tuft of hair', spikes: 'spiky hair', mane: 'a big fluffy mane', tendrils: 'wiggly tentacle hair', sprout: 'a little sprout on its head' };
  if (s.parts && hair[s.parts.hair]) bits.push(hair[s.parts.hair]!);
  if (s.fangs) bits.push('tiny fangs');
  const wings: Record<Parts['wings'], string> = { plain: 'fluttery wings', butterfly: 'butterfly wings', dragonfly: 'clear, buzzing wings', feather: 'feathery wings', dragon: 'stubby dragon wings' };
  if (s.wings && s.form !== 'ghost') bits.push(s.form === 'bat' ? 'leathery wings' : wings[s.parts?.wings ?? 'plain']);
  if (s.tail === 'puff') bits.push('a puffball tail');
  if (s.tail === 'long') bits.push('a long tail');
  const tails: Partial<Record<Species['tail'], string>> = { fishtail: 'a fishy tail', curly: 'a curly tail', spade: 'a spade-tipped tail', ribbon: 'a tail tied in a bow', lantern: 'a glowing lantern on its tail', fan: 'a fan of a tail' };
  if (tails[s.tail]) bits.push(tails[s.tail]!);
  if (s.plan === 'bot' || s.parts?.eyeStyle === 'visor') bits.push('glowing neon lines');
  if (s.spots) bits.push(s.glowSpots ? 'glowing spots' : 'spots');
  return bits.length ? bits.slice(0, 4).join(', ') : 'a round, squishy body';
}

function movement(s: Species): string {
  if (s.form === 'ghost') return 'Floats just above the ground';
  if (s.plan === 'bot') {
    const ways: Record<NonNullable<Species['bot']>, string> = { walker: 'Clanks along on 2 legs', wheel: 'Rolls along on one wheel', tread: 'Trundles along on treads', spider: 'Scuttles along on 6 thin legs', drone: 'Hovers on a whirring rotor', mech: 'Clanks along on 4 legs' };
    return ways[s.bot ?? 'walker'];
  }
  if (s.plan === 'ray' || s.plan === 'fish' || s.plan === 'seahorse') {
    if (s.gait === 'float') return s.plan === 'ray' ? 'Glides through the thick air' : 'Swims through the thick air';
  }
  if (s.plan === 'crab') return 'Scuttles sideways on 6 legs';
  if (s.plan === 'wisp') return 'Drifts about, flickering';
  if (s.plan === 'jelly' && s.gait === 'float') return 'Drifts through the air, pulsing gently';
  if (s.plan === 'puffer' && s.gait === 'float') return 'Bobs through the air like a balloon';
  if (s.gait === 'float') return 'Flutters through the air';
  if (s.gait === 'swim') return 'Swims, and leaps when happy';
  if (s.gait === 'hop') return 'Bounces along';
  if (s.plan === 'snail') return 'Glides along, in no hurry at all';
  if (s.plan === 'octo') return 'Ambles along on its tentacles';
  if (s.plan === 'segmented') return 'Ripples along the ground';
  if (s.legs === 0) return 'Shuffles along';
  return `Walks on ${s.legs} legs`;
}

function activity(s: Species): string {
  if (s.special === 'nocturnal') return 'Only comes out at night';
  if (s.nightOwl) return 'Awake at night, naps by day';
  if (s.behavior === 'swimmer') return 'Day and night';
  return 'Out by day, sleeps at night';
}

function creatureNotes(s: Species, found: boolean, pr: Progress): FieldNotes {
  const p = s.planet;
  const [size, height] = sizeWords(s);
  const group = s.groupSize[1] <= 1 ? 'Lives alone' : `Groups of ${s.groupSize[0]}–${s.groupSize[1]}`;
  if (found) {
    const tips: string[] = [];
    if (s.behavior !== 'swimmer') tips.push(s.nightOwl || s.special === 'nocturnal' ? 'Catch it napping by day for a <b>Sleeping</b> bonus.' : 'Catch it napping at night for a <b>Sleeping</b> bonus.');
    if (s.gait !== 'swim' && s.gait !== 'float' && s.behavior !== 'giant') tips.push(`Drop a Snack Berry (${KB('bait')}) and snap it <b>Snacking</b>.`);
    if (s.behavior === 'curious') tips.push('Let it come close and play for a <b>Happy</b> bonus.');
    if (s.behavior === 'swimmer') tips.push('Snap it mid-leap for a <b>Splash!</b> bonus.');
    if (s.behavior === 'flyer') tips.push('Frame it high in the air for an <b>In flight</b> bonus.');
    if (s.special === 'nocturnal') tips.push('Its glow at night earns a <b>Glowing</b> bonus.');
    const tricks = s.acts.filter((a) => ACT_TAGS[a]).map((a) => ACT_TAGS[a]!.label.toLowerCase());
    if (tricks.length) tips.push(`Its favourite tricks: <b>${tricks.join(', ')}</b>. Snap it mid-trick for a bonus!`);
    tips.push('Fill the frame and catch it facing you for more stars.');
    return {
      icon: '🐾', kind: `Creature · ${p.name}`,
      lead: FORM_PERSONALITY[s.form] ?? (s.plan === 'bot' ? BOT_PERSONALITY[s.behavior] : PERSONALITY[s.behavior]),
      facts: [
        ['Habitat', habitat(p, s.biomes)],
        ['Size', `${size}, ${height}`],
        ['Gets about', movement(s)],
        ['Looks', looks(s)],
        ['Active', activity(s)],
        ['Social life', group],
        ['Voice', { chirp: 'Cheerful chirps', squeak: 'Tiny squeaks', boop: 'Soft boops', trill: 'Bubbly trills', honk: 'Deep, friendly honks' }[s.voice]],
        ...(s.special === 'uv' ? [['Special', 'Only visible through a UV filter'] as [string, string]] : []),
        ...(s.special === 'bait' ? [['Special', 'Lives in a burrow; loves Snack Berries'] as [string, string]] : []),
      ],
      tipsTitle: '📷 Photo tips', tips,
    };
  }
  const how: Record<Species['behavior'], string> = {
    grazer: "Look for herds out on open ground. They don't mind company, but sprinting will scatter them.",
    curious: 'Wander through its home ground, then stand still: it may well come to you.',
    skittish: `Very shy. Crouch (${KB('down')}) and creep up slowly; it runs if you sprint or use the jetpack.`,
    flyer: 'Look up! It flies 10–20 m overhead. A Zoom Lens helps a lot.',
    swimmer: 'Watch the sea for splashes, especially from the shore.',
    giant: "Rare, but hard to miss once you spot it. Scan the land from your ship as you fly low.",
  };
  const tips = [how[s.behavior]];
  if (s.special === 'uv') tips.push(`Invisible to the naked eye! Look for faint sparkles, then frame them and press ${KB('uv')}${pr.has('uvFilter') ? '' : ' (needs a UV Filter from the shop)'}.`);
  if (s.special === 'bait') tips.push(`Hides in burrows (little dirt mounds). Drop Snack Berries nearby (${KB('bait')}) and wait quietly${pr.has('hydroKit') || pr.bait ? '' : '; grow them with a Hydroponics Kit'}.`);
  if (s.special === 'nocturnal' || s.nightOwl) tips.push("Only out at night. The bed in your ship can sleep until dark.");
  if (!pr.has('detector')) tips.push('A Lifeform Detector (shop) shows undiscovered creatures as pink blips.');
  tips.push(...suitTip(p, pr));
  const temper: Record<Species['behavior'], string> = {
    grazer: 'easy-going, herd-loving', curious: 'friendly, curious', skittish: 'very shy', flyer: 'high-flying', swimmer: 'sea-dwelling', giant: 'gentle',
  };
  const desc = `${size.toLowerCase()}, ${temper[s.behavior]} creature`;
  return {
    icon: '❔', kind: `Creature · ${p.name}`,
    lead: `Somewhere out there lives ${/^[aeiou]/.test(desc) ? 'an' : 'a'} ${desc}. Nobody has photographed it yet!`,
    facts: [['Where', `${habitat(p, s.biomes)} of ${p.name}`], ['When', activity(s)], ['Size', `${size}, ${height}`], ['Social life', group]],
    tipsTitle: '🔎 How to find it', tips,
  };
}

// ---------------------------------------------------------------- rare flora

const FLORA_LORE: Record<RareFloraSpecies['kind'], string> = {
  bellbloom: 'A tall stem hung with little bells that glow softly as the sun goes down.',
  spiralfern: 'A curly fern that unrolls itself in a perfect spiral, a little more each day.',
  orbtree: 'A small tree whose round fruit floats in the air around it, bobbing gently.',
  jellybulb: 'A wobbly, see-through bulb that glows from within. Squishy to the touch.',
  sunflower: 'A big, cheerful flower that turns its face to follow the sun across the sky.',
  fossil: 'A shell the size of a person, from when this world still had seas. Nothing has lived here for a very long time.',
  meteorite: 'A rock that fell from the sky and never left. The crystals inside it soak up starlight and glow.',
  pearlshell: 'A great old oyster, holding up a pearl that glows after dark. It closes if you startle it, or it would if it could.',
  glowfan: 'A fan of soft coral that gathers the light all day and gives it back at night.',
  gearbloom: 'Part flower, part clockwork. Somebody built the first one. Nobody knows who builds the new ones.',
  holotree: 'A tree made of light, from a projector that was left switched on. It flickers when the power dips.',
};

function floraNotes(f: RareFloraSpecies, found: boolean, pr: Progress): FieldNotes {
  const p = f.planet;
  const stone = isStone(f.kind);
  // (no shores on a world with no water)
  const where = habitat(p, stone ? ['low', 'high'] : ['low', 'high', 'beach']);
  const label = stone ? 'Rare find' : 'Rare plant';
  if (found) {
    return {
      icon: stone ? '🪨' : '🌸', kind: `${label} · ${p.name}`, lead: FLORA_LORE[f.kind],
      facts: [[stone ? 'Found on' : 'Habitat', where], ['Rarity', `Only a handful ${stone ? 'lie' : 'grow'} on all of ${p.name}`], ['Glows', f.glow ? 'Softly, especially at night' : stone ? 'No, it\'s only stone' : 'No, but it loves the sun']],
      tipsTitle: '📷 Photo tips',
      tips: [f.glow ? 'It looks its best at night, when the glow shows.' : stone ? 'Catch it in low sun, when the shadows pick out the spiral.' : 'Catch it by day, turned towards the sun.', 'Get close and fill the frame for more stars.'],
    };
  }
  return {
    icon: '❔', kind: `${label} · ${p.name}`, lead: f.hint,
    facts: [['Where', `Scattered across the ${where} of ${p.name}`], ['How many', 'Only about 14 on the whole planet']],
    tipsTitle: '🔎 How to find it',
    tips: [
      ...(f.glow ? ['It glows, so it is much easier to spot at night.'] : []),
      stone
        ? `${pr.has('detector') ? 'Your' : 'A'} Lifeform Detector${pr.has('detector') ? '' : ' (shop)'} shows these as green diamonds too. Nobody's quite sure why.`
        : pr.has('detector') ? 'Your Lifeform Detector shows rare plants as green diamonds.' : 'A Lifeform Detector (shop) shows rare plants as green diamonds.',
      'Fly low and slow over the land and look for something that stands out.',
      ...suitTip(p, pr),
    ],
  };
}

// ---------------------------------------------------------------- landmarks

const LANDMARK_LORE: Record<LandmarkKind, [string, string]> = {
  arch: ['A great stone arch carved by ancient winds.', 'Something you could walk (or fly!) right through.'],
  spire: ['A towering crystal spire that catches the light from miles away.', 'Something very tall and very sparkly.'],
  isles: ['Rocky islands that float high above the ground, held up by who-knows-what.', 'Look up: something hangs in the sky here.'],
  geyser: ['A bubbling vent that erupts in a tall fountain every so often.', 'Something here goes off with a whoosh now and then.'],
  stones: ['A ring of standing stones. Nobody knows who put them there.', 'Something old, arranged in a circle.'],
  bones: ['The giant fossil bones of a creature from long, long ago.', 'Something big that was alive a very long time ago.'],
  bigtree: ['An ancient tree, far taller than any around it.', 'Something tall and leafy, towering over everything.'],
  volcano: ['A rumbling volcano, puffing smoke into the sky.', 'Follow the smoke.'],
  rainbow: ['A rainbow that never fades, arching over the land.', 'Something colourful bridges the sky.'],
  wreck: ['An old rocket that crash-landed here long ago. Someone was here before you!', 'Something here came from the stars, and never left.'],
  statue: ['A giant smiling stone face, gazing at the horizon.', 'Something here is watching the horizon.'],
  fallenStar: ['A fallen star, still twinkling in its crater.', 'Something that fell from the sky, and still twinkles at night.'],
  giantShroom: ['A mushroom the size of a house, glowing gently after dark.', 'Something with a very, very big cap.'],
  skyJellies: ['A drifting swarm of jelly-like somethings, glowing softly as they bob.', 'Something drifts and glows above the ground.'],
  hotSprings: ['Steaming pools of warm water. Very cosy.', 'Look for rising steam.'],
  portal: ['A swirling ring of light. Where does it go?', 'Something round, shimmering and magical.'],
  bigFlower: ['A gigantic flower that opens by day and closes up at night.', 'Something blooms here, but only in daylight.'],
  geode: ['A giant cracked-open crystal egg.', 'Something rocky on the outside, sparkly on the inside.'],
  snowfriend: ['A gigantic snow friend with a scarf and a jaunty hat. Who built it?', 'Someone built something very big out of snow.'],
  haunted: ['A creaky little haunted house with glowing windows. Is anyone home?', 'Something spooky, with a light in the window.'],
  giantClam: ['An enormous clam, open just a crack, with a pearl as big as your ship inside.', 'Something huge has been holding on to a treasure for a long, long time.'],
  sunkenShip: ['An old sailing ship, sitting on the dry seabed where the water left it long ago.', 'Something here sailed once, and has been waiting ever since.'],
  coralTower: ['A tower of coral, built up over a very long time by a great many very small creatures.', 'Something tall and pink, grown rather than built.'],
  sandCastle: ['A sand castle the size of a real one. Whoever built it had a really good day.', 'Somebody had a lot of fun here, with a very big bucket.'],
  sacredGate: ['A great red gate, standing alone in the moss. It doesn\'t seem to lead anywhere. It might, though.', 'Something red you could walk through.'],
  giantBonsai: ['A tiny old tree, except that it isn\'t tiny. Someone has been trimming it, and nobody knows who.', 'A very little tree, very big.'],
  mossPagoda: ['A many-roofed tower, slowly going green. There are bells at the corners, and they ring by themselves.', 'Listen for little bells, high up.'],
  stoneBridge: ['An old arched bridge over nothing at all. Maybe the water will come back.', 'A way across, with nothing to cross.'],
  megaTower: ['The last of the great towers, far taller than anything around it, and somehow still lit.', 'Something very tall, with a beacon on top.'],
  fallenBot: ['The head of an enormous robot, half buried, smiling in its sleep. One hand still reaches out of the ground.', 'Someone very big is having a long nap here.'],
  dataCore: ['A huge glowing cube, turning slowly in mid-air. Everything this civilization ever knew may be in there.', 'Something square, floating, and glowing.'],
  holoBoard: ['A giant billboard, still running its last advert after all this time: one big pink heart.', 'Something big and pink, up on two legs.'],
};

function landmarkNotes(lm: Landmark, found: boolean, pr: Progress): FieldNotes {
  const p = lm.planet;
  const [lore, riddle] = LANDMARK_LORE[lm.kindName];
  const extra: string[] = [];
  if (lm.kindName === 'geyser') extra.push('Wait for an eruption and snap it for an <b>Erupting!</b> bonus.');
  if (lm.kindName === 'bigFlower') extra.push('Photograph it open, by day, for a <b>Blooming</b> bonus.');
  if (lm.nightTag) extra.push(`Even better at night: a <b>${lm.nightTag.label}</b> bonus.`);
  if (found) {
    return {
      icon: '⛰️', kind: `Landmark · ${p.name}`, lead: lore,
      facts: [['Location', `${whereOnPlanet(lm.dir)} of ${p.name}`]],
      tipsTitle: '📷 Photo tips', tips: [...extra, 'Step back to fit the whole thing in, or zoom in on the details.'],
    };
  }
  return {
    icon: '❔', kind: `Landmark · ${p.name}`, lead: riddle,
    facts: [['Where', `Somewhere ${whereOnPlanet(lm.dir)} of ${p.name}`], ['Size', 'Big enough to spot from your ship']],
    tipsTitle: '🔎 How to find it',
    tips: ['Fly low over that part of the planet and look around.', ...suitTip(p, pr)],
  };
}

// ---------------------------------------------------------------- scenery

function sceneryNotes(sys: SolarSystem, id: string, found: boolean, pr: Progress): FieldNotes | null {
  if (id === 'S-ship') {
    return found
      ? { icon: '🚀', kind: 'View', lead: 'Your trusty ship, parked on an alien world. Home sweet home.', facts: [], tipsTitle: '📷 Photo tips', tips: ['Try it at sunset, or with a planet rising behind it.'] }
      : { icon: '❔', kind: 'View', lead: 'A portrait of your ship on a planet.', facts: [], tipsTitle: '🔎 How to get it', tips: ['Land, step outside, walk a little way off, and frame your ship.'] };
  }
  const pm = id.match(/^S-planet-(\d+)$/);
  if (pm) {
    const p = sys.planets[+pm[1]];
    const neighbours = [sys.planets[p.index - 1], sys.planets[p.index + 1]].filter(Boolean).map((n) => n.name);
    return found
      ? { icon: '🪐', kind: 'View', lead: `${p.name}, hanging in the sky of another world.`, facts: [], tipsTitle: '📷 Photo tips', tips: ['It looks biggest from its neighbours.'] }
      : {
        icon: '❔', kind: 'View', lead: `Photograph ${p.name} from the surface of another world.`, facts: [['Closest neighbours', neighbours.join(' and ')]],
        tipsTitle: '🔎 How to get it', tips: [`Stand on another planet and look up: ${p.name} shows as a bright disc. It's biggest from ${neighbours.join(' or ')}.`, 'It has to be above the horizon, so you may need to wait, or walk around the planet.'],
      };
  }
  const m = id.match(/^(\d+)-S-(\w+)$/);
  if (!m) return null;
  const p = sys.planets[+m[1]];
  const f = p.features;
  const kind = `View · ${p.name}`;
  const bed = 'The bed in your ship can skip ahead to morning or night.';
  const notes: Record<string, [string, string, string, string[]]> = {
    sunrise: ['🌅', `The first light of day on ${p.name}.`, 'Catch the sun peeking over the horizon.', ['Be outside as night turns to day, face the sun as it clears the horizon, and frame it.', bed]],
    sunset: ['🌇', `The sun going down over ${p.name}.`, 'Catch the sun going down.', ['Watch for 🌅 Golden hour, then face the sun as it touches the horizon and frame it.', bed]],
    rings: ['💫', `The rings of ${p.name}, sweeping across the sky.`, 'Something sweeps across the sky here…', ['Look up from the surface and frame the rings across the sky.']],
    moon: ['🌙', `${f?.moonName.replace(' (moon)', '') ?? 'A little moon'}, ${p.name}'s little moon.`, 'Something orbits this world…', ['Look up from the surface and wait for it to drift into view.']],
    aurora: ['🌌', `Shimmering curtains of light over ${p.name}'s poles.`, 'Something dances near the poles at night…', ['Head towards either pole at night and look up.', bed]],
  };
  const n = notes[m[2]];
  if (!n) return null;
  return found
    ? { icon: n[0], kind, lead: n[1], facts: [], tipsTitle: '', tips: [] }
    : { icon: '❔', kind, lead: n[2], facts: [], tipsTitle: '🔎 How to get it', tips: [...n[3], ...suitTip(p, pr)] };
}

function spaceNotes(sys: SolarSystem, id: string, found: boolean): FieldNotes | null {
  const window = 'Leave the pilot seat (the autopilot can fly), go to a window and hold right-click.';
  const pm = id.match(/^SP-(orbit|moon|rings)-(\d+)$/);
  const kind = 'Space sight';
  if (pm) {
    const p = sys.planets[+pm[2]];
    const moon = p.features?.moonName.replace(' (moon)', '') ?? 'its moon';
    const n: Record<string, [string, string, string, string[]]> = {
      orbit: ['🪐', `${p.name}, a whole world, round and bright against the dark.`, `See ${p.name} from space, big and round in the frame.`, [`Fly out from ${p.name} (or arrive on autopilot) and photograph it through a window while it fills a good part of the view.`]],
      moon: ['🌙', `${p.name} and little ${moon}, keeping each other company.`, `${p.name} and its moon, together in one shot.`, [`Hang back from ${p.name} until ${moon} drifts into the same view.`]],
      rings: ['💫', `The rings of ${p.name}, a great glittering disc seen from above.`, `${p.name}'s rings from space.`, ['Edge-on, the rings almost vanish: look at them from above or below.']],
    };
    const [icon, lore, riddle, tips] = n[pm[1]];
    return found
      ? { icon, kind: `${kind} · ${p.name}`, lead: lore, facts: [], tipsTitle: '', tips: [] }
      : { icon: '❔', kind: `${kind} · ${p.name}`, lead: riddle, facts: [], tipsTitle: '🔎 How to get it', tips: [...tips, window] };
  }
  const n: Record<string, [string, string, string, string[]]> = {
    'SP-station': ['🛰️', 'Home Station: lights on, kettle on, always glad to see you.', 'The station, from outside.', ['Undock and look back at it through a window, while it fills a good part of the view.']],
    'SP-sun': [STAR.icon, `${STAR.Word}, as close as you'd want to get.`, `Fly close to ${STAR.word} and photograph it.`, ['Head towards the middle of the star chart. The ship will stop you before it gets too hot.']],
    'SP-sunrise': ['🌄', 'Sunrise, seen from space: a sliver of light over the curve of a world.', 'The sun peeking over the edge of a world, from space.', ['Put a planet between you and the sun, then shift until the sun just peeks over its edge.']],
    'SP-pair': ['🪐', 'Two worlds, side by side in the dark.', 'Two planets in one shot.', ['Find a spot where a neighbouring world hangs near the planet you\'re visiting.']],
    'SP-family': ['👪', 'The whole family of worlds, together in one frame.', sys.planets.length < 4 ? 'Every world in the system in one shot.' : 'Four or more planets in one shot.', ['Fly far out, past the outermost orbit, and look back towards the sun with a wide view.']],
  };
  const e = n[id];
  if (!e) return null;
  return found
    ? { icon: e[0], kind, lead: e[1], facts: [], tipsTitle: '', tips: [] }
    : { icon: '❔', kind, lead: e[2], facts: [], tipsTitle: '🔎 How to get it', tips: [...e[3], window] };
}

function eventNotes(sys: SolarSystem, kind: EventKind, found: boolean): FieldNotes {
  const e = EVENTS[kind];
  const where = e.scope === 'space'
    ? (e.star ? `Only around ${STARS[e.star].label.toLowerCase().replace(/^(a|an) /, '')}` : e.where === 'sun' ? `Out in space, by ${STAR.word}` : e.where === 'far' ? 'A faraway star system (look from space)' : 'Out in space, between the worlds')
    : sys.planets.filter((p) => e.types.includes(p.type.id)).map((p) => p.name).join(', ');
  const facts: [string, string][] = [['Where', where], ['When', e.night ? 'At night' : e.scope === 'sky' ? 'Any time (look up!)' : 'Any time']];
  return found
    ? { icon: e.icon, kind: 'Rare event', lead: e.lore, facts, tipsTitle: '📷 Photo tips', tips: [e.hint, 'Events come and go, so when you hear a report, go!'] }
    : {
      icon: '❔', kind: 'Rare event', lead: `${e.icon} ${e.lore}`, facts, tipsTitle: '🔎 How to find it',
      tips: [e.hint, 'Watch the star chart for 📡 reports of events, or keep exploring: sometimes they just start happening around you.'],
    };
}

/** A short clue for a pinned catalog entry: what it is and where to look. */
export function pinClue(sys: SolarSystem, id: string, pr: Progress): { icon: string; title: string; clue: string } | null {
  const n = fieldNotes(sys, id, pr, false);
  if (!n) return null;
  const strip = (t: string) => t.replace(/<[^>]+>/g, '');
  const where = n.facts.find(([k]) => k === 'Where' || k === 'When');
  const kind = n.kind.split(' · ');
  const clue = id.includes('-S-') || id.startsWith('S-') || id.startsWith('E-') || id.startsWith('SP-')
    ? strip(n.tips[0] ?? n.lead)
    : [strip(n.lead).replace(/^Somewhere out there lives (an?) /, 'A ').replace(/\. Nobody has photographed it yet!$/, '.'), where ? strip(where[1]) : ''].filter(Boolean).join(' ');
  return { icon: kind[0] === 'Creature' ? '🐾' : kind[0] === 'Rare plant' ? '🌸' : kind[0] === 'Rare find' ? '🪨' : kind[0] === 'Landmark' ? '⛰️' : kind[0] === 'Rare event' ? '📡' : kind[0] === 'Space sight' ? '🌌' : '🌅', title: n.kind, clue };
}

/** Field notes for a catalog entry: rich details once it's discovered, a fuller hint while it isn't. */
export function fieldNotes(sys: SolarSystem, id: string, pr: Progress, found = !!pr.catalog[id]): FieldNotes | null {
  if (id.startsWith('E-')) return eventNotes(sys, id.slice(2) as EventKind, found);
  if (id.startsWith('SP-')) return spaceNotes(sys, id, found);
  if (id.startsWith('S-') || id.includes('-S-')) return sceneryNotes(sys, id, found, pr);
  const [pi, rest] = [+id.split('-')[0], id.split('-').slice(1).join('-')];
  const c = sys.contents[pi];
  if (!c) return null;
  if (rest === 'F') return floraNotes(c.rareSpecies, found, pr);
  if (rest.startsWith('L')) { const lm = c.landmarks.find((l) => l.id === id); return lm ? landmarkNotes(lm, found, pr) : null; }
  const s = c.species.find((x) => x.id === id);
  return s ? creatureNotes(s, found, pr) : null;
}
