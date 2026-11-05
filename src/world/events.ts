import * as THREE from 'three';
import { glowTexture, toon, addOutline } from '../core/gfx';
import { Rng } from '../core/rng';
import type { Planet } from './planet';
import type { PlanetType, Biome } from './planetTypes';
import type { PlanetContent } from './planetContent';
import { Creature, type Species } from './creatures';
import { STAR, type StarKind } from './stars';

/** Rare events: spectacles that turn up on planets for a few minutes. Some are announced on the star chart, some just happen. */
export type EventKind =
  | 'meteors' | 'comet' | 'skyWhale'
  | 'migration' | 'ghostParade' | 'fireflies' | 'petals' | 'bubbles' | 'snowfall' | 'rainbow' | 'dustDevil' | 'spores' | 'lavaFountain' | 'crystalChorus' | 'powerSurge' | 'silverSwirl' | 'skyKoi'
  | 'moonbow' | 'butterflies' | 'glowingTide'
  // out in space (see spaceEvents.ts)
  | 'spaceComet' | 'asteroids' | 'supernova' | 'whalePod' | 'worldTurtle' | 'nebula' | 'solarFlare' | 'starJellies'
  | 'ghostShip' | 'roguePlanet' | 'wormhole' | 'mantas' | 'crystals' | 'lanterns' | 'probe' | 'dandelions'
  // each kind of star has one of its own
  | 'twinEclipse' | 'flareRibbons' | 'starNursery' | 'stardustSpiral';

type PT = PlanetType['id'];
const ALL: PT[] = ['verdant', 'dune', 'glacia', 'ember', 'mycel', 'aqua', 'prism', 'rad', 'spooky', 'greenhouse', 'barren', 'cyber', 'reef', 'moss'];

export interface EventInfo {
  name: string;
  icon: string;
  types: PT[];
  /** Sky events can be seen from anywhere on the planet; ground events happen at one spot; space events float out in space. */
  scope: 'sky' | 'ground' | 'space';
  /** Space events: near the sun, or far away in another star system (default: near a planet). */
  where?: 'sun' | 'far';
  /** Only around this kind of star: its signature. */
  star?: StarKind;
  /** The name is plural ("Star Mantas"). */
  plural?: boolean;
  /** Only happens (and only shows) at night. */
  night?: boolean;
  /** Only happens (and only shows) by day. */
  day?: boolean;
  /** Ground events: which biomes the spot must be in (default lowlands, highlands, shores). */
  biomes?: Biome[];
  base: number;
  lore: string;
  hint: string;
}

export const EVENTS: Record<EventKind, EventInfo> = {
  meteors: { name: 'Meteor Shower', icon: '☄️', types: ALL, scope: 'sky', night: true, base: 90, lore: 'Streaks of light raining across the night sky. Make a wish!', hint: 'Happens at night. Look up!' },
  comet: { name: 'Comet', icon: '💫', types: ALL, scope: 'sky', base: 80, lore: 'A visiting comet, its glowing tail stretched across the sky.', hint: 'It hangs in space near its planet. Look up from the ground, or fly out for a closer look.' },
  skyWhale: { name: 'Sky Whale', icon: '🐋', types: ['verdant', 'aqua', 'prism', 'mycel', 'dune', 'glacia', 'reef'], scope: 'sky', base: 150, lore: 'A gentle giant that swims through the sky, singing as it goes.', hint: 'It glides right around the planet, high above the ground. Listen for its song.' },
  migration: { name: 'Herd Migration', icon: '🦬', types: ['verdant', 'dune', 'glacia', 'aqua', 'prism', 'mycel', 'rad', 'ember', 'greenhouse', 'cyber', 'reef', 'moss'], scope: 'ground', base: 120, lore: 'A long parade of critters on the move, all heading somewhere together.', hint: 'Fit at least four of the travellers in one shot.' },
  ghostParade: { name: 'Ghost Parade', icon: '👻', types: ['spooky'], scope: 'ground', night: true, base: 130, lore: 'A procession of little ghosts floating through the night, giggling.', hint: 'Spooky worlds, at night. Fit at least four ghosts in one shot.' },
  fireflies: { name: 'Firefly Swarm', icon: '✨', types: ['verdant', 'aqua', 'mycel', 'spooky', 'prism', 'greenhouse', 'moss'], scope: 'ground', night: true, base: 85, lore: 'Thousands of tiny glowing lights drifting low over the ground.', hint: 'Only at night, on gentle worlds.' },
  petals: { name: 'Petal Storm', icon: '🌸', types: ['verdant', 'prism', 'aqua', 'greenhouse', 'moss'], scope: 'ground', base: 80, lore: 'A warm wind lifts a whirl of petals high into the air.', hint: 'Garden-like worlds.' },
  bubbles: { name: 'Bubble Bloom', icon: '🫧', types: ['aqua', 'verdant', 'prism', 'reef'], scope: 'ground', base: 85, lore: 'Giant shimmering bubbles rise from the ground and float away.', hint: 'Watery and garden worlds.' },
  snowfall: { name: 'First Snow', icon: '❄️', types: ['glacia', 'verdant', 'spooky', 'prism'], scope: 'ground', base: 70, lore: 'Soft, fat snowflakes drifting quietly down.', hint: 'Cold and gentle worlds.' },
  rainbow: { name: 'Rainbow Shower', icon: '🌈', types: ['verdant', 'aqua', 'dune', 'prism', 'greenhouse'], scope: 'ground', base: 95, lore: 'A warm rain shower, and then a perfect rainbow.', hint: 'Wait for the rain to stop, then look for the rainbow.' },
  dustDevil: { name: 'Dust Devil', icon: '🌪️', types: ['dune', 'rad', 'ember'], scope: 'ground', base: 90, lore: 'A spinning column of sand, dancing its way across the land.', hint: 'Dusty worlds. It wanders about, so follow it.' },
  spores: { name: 'Spore Bloom', icon: '🍄', types: ['mycel', 'rad', 'spooky', 'greenhouse'], scope: 'ground', base: 85, lore: 'Clouds of glowing spores puff up out of the ground and drift skyward.', hint: 'Fungal, radioactive and spooky worlds.' },
  lavaFountain: { name: 'Lava Fountain', icon: '🌋', types: ['ember'], scope: 'ground', base: 110, lore: 'A vent bursts open and flings glowing lava high into the air.', hint: 'Volcanic worlds only.' },
  moonbow: { name: 'Moonbow', icon: '🌙', types: ['verdant', 'aqua', 'prism', 'glacia'], scope: 'ground', night: true, base: 120, lore: 'A rainbow made of moonlight: pale, silvery and very rarely seen.', hint: 'Only on clear nights, on gentle worlds.' },
  butterflies: { name: 'Butterfly Cloud', icon: '🦋', types: ['verdant', 'aqua', 'prism', 'mycel', 'greenhouse', 'moss'], scope: 'ground', day: true, base: 85, lore: 'Hundreds of bright little wings, tumbling and looping together in the sunshine.', hint: 'Sunny days on garden-like worlds.' },
  glowingTide: { name: 'Glowing Tide', icon: '🌊', types: ['aqua', 'verdant', 'prism', 'dune'], scope: 'ground', night: true, biomes: ['beach'], base: 110, lore: 'The shallows light up blue with every ripple, as if the sea were full of stars.', hint: 'On the shore, at night.' },
  silverSwirl: { name: 'Silver Swirl', icon: '🐟', types: ['reef'], scope: 'ground', base: 150, lore: 'Thousands of tiny fish, all turning at once in a great glittering ball. Nobody knows who decides which way.', hint: 'Look up for the glitter: it hangs in the air above the coral.' },
  skyKoi: { name: 'Sky Koi', icon: '🎏', types: ['moss'], scope: 'ground', base: 170, lore: 'Once in a while, the koi leave their pond and swim up into the air in a great slow spiral. Then they go home again, and nobody mentions it.', hint: 'Look for the circle of bright fish above the moss.' },
  powerSurge: { name: 'Power Surge', icon: '⚡', types: ['cyber'], scope: 'ground', base: 150, lore: "Somewhere under the ruins, an old generator wakes up for a moment. Rings of light race out across the ground, and every neon sign for miles flickers.", hint: 'Look for the column of light rising out of the ruins.' },
  crystalChorus: { name: 'Crystal Chorus', icon: '🔔', types: ['prism', 'glacia'], scope: 'ground', base: 100, lore: 'The crystals start to hum, sending rings of light rolling across the ground.', hint: 'Crystal and frozen worlds. Listen for the chimes.' },

  spaceComet: { name: 'Great Comet', icon: '🌠', types: ALL, scope: 'space', base: 130, lore: 'A great comet sweeping through the system, its tail streaming kilometres behind it.', hint: 'It keeps moving, so you may have to chase it.' },
  asteroids: { name: 'Asteroid Drift', icon: '🪨', types: ALL, scope: 'space', base: 100, lore: 'A lazy cloud of tumbling space rocks, drifting by.', hint: 'Fit the whole drift in, or get in close among the rocks.' },
  supernova: { name: 'Supernova', icon: '💥', types: ALL, scope: 'space', where: 'far', base: 160, lore: 'A star in a faraway system, going out with the brightest bang there is.', hint: 'Visible from anywhere out in space. Look for the new bright star.' },
  whalePod: { name: 'Star Whale Pod', icon: '🐳', types: ALL, scope: 'space', base: 180, lore: 'A family of enormous star whales, swimming through the dark together and singing.', hint: 'Fit at least two of them in one shot. Listen for their song.' },
  worldTurtle: { name: 'World Turtle', icon: '🐢', types: ALL, scope: 'space', base: 200, lore: 'An ancient turtle paddling through space with a whole tiny world on its shell. Somebody lives up there!', hint: 'Slow and steady. Get close enough to see the little world on its back.' },
  nebula: { name: 'Nebula Bloom', icon: '🌌', types: ALL, scope: 'space', base: 120, lore: 'A cloud of glowing gas, blooming in pinks and blues where there was nothing before.', hint: 'Huge, so it\'s easy to spot. Hang back and fit it all in.' },
  solarFlare: { name: 'Solar Flare', icon: '🔥', types: ALL, scope: 'space', where: 'sun', base: 150, lore: 'A huge loop of fire leaping off the sun and falling back again.', hint: 'Fly towards the sun (carefully!) and watch its edge.' },
  starJellies: { name: 'Star Jellies', icon: '🪼', types: ALL, scope: 'space', plural: true, base: 130, lore: 'Glowing jellies pulsing gently through space, trailing ribbons of light.', hint: 'Fit at least three of them in one shot.' },
  ghostShip: { name: 'Ghost Ship', icon: '⛵', types: ALL, scope: 'space', base: 170, lore: 'An old sailing ship from who-knows-where, drifting along with glowing sails. Spooky, but friendly.', hint: 'It drifts quietly along. Look for the glowing lantern.' },
  roguePlanet: { name: 'Rogue Planet', icon: '🌑', types: ALL, scope: 'space', base: 160, lore: 'A lonely little world with no sun of its own, wandering between the stars.', hint: 'Dark and hard to spot: look for the glowing cracks in its ice.' },
  wormhole: { name: 'Wormhole', icon: '🌀', types: ALL, scope: 'space', base: 170, lore: 'A swirling doorway in space. Where does it go? Better not to find out.', hint: 'Look for the swirl of light. Best seen face-on.' },
  mantas: { name: 'Star Mantas', icon: '🪽', types: ALL, scope: 'space', plural: true, base: 140, lore: 'A flock of glowing mantas gliding through space on wide, slow wings.', hint: 'They glide in a big circle. Fit at least three in one shot.' },
  crystals: { name: 'Crystal Drift', icon: '💎', types: ALL, scope: 'space', base: 120, lore: 'Giant crystals tumbling slowly through space, glittering in the sunlight.', hint: 'Catch them with the sun shining through.' },
  lanterns: { name: 'Lantern Drift', icon: '🏮', types: ALL, scope: 'space', base: 130, lore: 'Thousands of little lanterns, let go at a festival down below, drifting up into space.', hint: 'Look just above the planet\'s atmosphere.' },
  probe: { name: 'Friendly Probe', icon: '🛰️', types: ALL, scope: 'space', base: 110, lore: 'A curious little probe, wandering the system on its own. It always turns to watch you go by. Beep boop!', hint: 'Tiny, and always on the move. Look for its soft golden glow, then get close.' },
  dandelions: { name: 'Star Dandelions', icon: '🌼', types: ALL, scope: 'space', plural: true, base: 120, lore: 'Fluffy star-seed puffs drifting along, glowing softly. Make a wish!', hint: 'Fit at least three puffs in one shot.' },

  twinEclipse: { name: 'Twin Eclipse', icon: '🌘', types: ALL, scope: 'space', where: 'sun', star: 'binary', base: 190, lore: 'A wandering dark moon slides across one of the twin suns, and a ring of fire blazes out around it.', hint: 'Only around binary suns. Look towards them from anywhere in space.' },
  flareRibbons: { name: 'Flare Ribbons', icon: '🎀', types: ALL, scope: 'space', where: 'sun', star: 'redDwarf', plural: true, base: 190, lore: 'Long, slow ribbons of fire looping off a red dwarf and curling back again, like a great burning flower.', hint: 'Only around red dwarfs. Fly in towards the star and fit them all in.' },
  starNursery: { name: 'Star Nursery', icon: '🐣', types: ALL, scope: 'space', star: 'nebula', base: 190, lore: 'Inside a warm knot of cloud, baby stars are blinking on for the very first time.', hint: 'Only inside a nebula. Hang back a little and fit the whole cloud in.' },
  stardustSpiral: { name: 'Stardust Spiral', icon: '🕳️', types: ALL, scope: 'space', where: 'sun', star: 'blackHole', base: 190, lore: 'A long ribbon of stardust, spiralling round and round on its way down into the dark.', hint: 'Only around black holes. Look towards the hole from anywhere in space.' },
};
export const SPACE_KINDS = (Object.keys(EVENTS) as EventKind[]).filter((k) => EVENTS[k].scope === 'space');
export const EVENT_KINDS = Object.keys(EVENTS) as EventKind[];
/** What goes before an event's name in a sentence: "a Comet", "an Asteroid Drift", just "Star Mantas". */
export const articleFor = (info: EventInfo) => (info.plural ? '' : /^[AEIOU]/.test(info.name) ? 'an ' : 'a ');

/** What the camera is doing this frame. */
export interface CamInfo {
  world: THREE.Vector3;
  /** Planet-local position and up (radial), when the camera is at this event's planet. */
  local: THREE.Vector3 | null;
  up: THREE.Vector3;
  night: boolean;
  /** For photos: is the line from the camera to this world point unblocked (ground, ship, cabin walls)? */
  clear?: (world: THREE.Vector3) => boolean;
  /** For photos of space events: the same, but planets and the sun get in the way too. */
  clearSpace?: (world: THREE.Vector3) => boolean;
  /** The camera's at this event's planet (on it, or in its sky), not just looking at it from further off. */
  here?: boolean;
}

/** Arguments to build a space event: what, its neighbourhood planet, when, reported or not, its offset, the hooks. */
export type SpaceArgs = [kind: EventKind, planet: Planet, start: number, end: number, announced: boolean, offset: THREE.Vector3, hooks: EventHooks];
/** Space events register their builders here (from spaceEvents.ts), so this module needn't import them. */
export const spaceFactories: Partial<Record<EventKind, (...a: SpaceArgs) => RareEvent>> = {};

/** Things an event needs from the game. */
export interface EventHooks {
  scene: THREE.Scene;
  contentOf: (p: Planet) => PlanetContent;
  sound: (kind: 'whale' | 'chime' | 'rumble', vol: number) => void;
}

export const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
let uid = 0;

export function inFrame(camera: THREE.Camera, world: THREE.Vector3, margin = 1): boolean {
  _w.copy(world).project(camera);
  return _w.z < 1 && Math.abs(_w.x) < margin && Math.abs(_w.y) < margin;
}

/** A cloud of point sprites with per-particle colour (for brightness/blinking). */
export class Swarm {
  readonly points: THREE.Points;
  readonly pos: Float32Array;
  readonly col: Float32Array;
  readonly data: Float32Array;
  readonly mat: THREE.PointsMaterial;
  constructor(readonly n: number, size: number, opts: { additive?: boolean; map?: THREE.Texture; opacity?: number } = {}) {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3);
    this.col = new Float32Array(n * 3).fill(1);
    this.data = new Float32Array(n * 4);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.mat = new THREE.PointsMaterial({
      size, map: opts.map ?? glowTexture(), vertexColors: true, transparent: true, depthWrite: false,
      opacity: opts.opacity ?? 1, blending: opts.additive === false ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
  }
  setColor(i: number, c: THREE.Color, k = 1) { this.col[i * 3] = c.r * k; this.col[i * 3 + 1] = c.g * k; this.col[i * 3 + 2] = c.b * k; }
  flush() {
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
let petalTex: THREE.Texture | null = null;
const petalTexture = () => petalTex ??= canvasTex(32, 32, (g) => { g.fillStyle = '#fff'; g.beginPath(); g.ellipse(16, 16, 14, 8, 0.6, 0, Math.PI * 2); g.fill(); });
let bubbleTex: THREE.Texture | null = null;
const bubbleTexture = () => bubbleTex ??= canvasTex(128, 128, (g) => {
  const grd = g.createRadialGradient(64, 64, 40, 64, 64, 62);
  grd.addColorStop(0, 'rgba(255,255,255,0.05)');
  grd.addColorStop(0.75, 'rgba(200,240,255,0.25)');
  grd.addColorStop(0.92, 'rgba(255,200,255,0.8)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.beginPath(); g.ellipse(44, 40, 14, 8, -0.7, 0, Math.PI * 2); g.fill();
});
let moonbowTex: THREE.Texture | null = null;
const moonbowTexture = () => moonbowTex ??= canvasTex(512, 256, (g) => {
  const cols = ['#ffffff', '#f2eaff', '#e8f4ff', '#eafff2', '#fff8e0'];
  cols.forEach((c, i) => {
    g.strokeStyle = c;
    g.globalAlpha = 0.55 - i * 0.06;
    g.lineWidth = 18;
    g.beginPath();
    g.arc(256, 256, 248 - i * 18, Math.PI, 0);
    g.stroke();
  });
});
let rainbowTex: THREE.Texture | null = null;
const rainbowTexture = () => rainbowTex ??= canvasTex(512, 256, (g) => {
  const cols = ['#ff5f6d', '#ffa64d', '#ffe35a', '#7fe08a', '#5fc8f0', '#8a7fff', '#c88aff'];
  const r0 = 250, w = 16;
  cols.forEach((c, i) => {
    g.strokeStyle = c;
    g.globalAlpha = 0.75;
    g.lineWidth = w;
    g.beginPath();
    g.arc(256, 256, r0 - i * w, Math.PI, 0);
    g.stroke();
  });
});

// ================================================================ base

export abstract class RareEvent {
  // (space events extend this in spaceEvents.ts)
  readonly uid = ++uid;
  readonly info: EventInfo;
  /** Ground events live in a tangent frame at `dir` (local y = up). */
  readonly frame = new THREE.Group();
  /** Fade in/out factor (0..1), updated each frame. */
  protected fade = 0;

  constructor(readonly kind: EventKind, readonly planet: Planet, readonly start: number, readonly end: number, readonly announced: boolean, public dir: THREE.Vector3 | null, protected hooks: EventHooks) {
    this.info = EVENTS[kind];
    if (dir) {
      this.frame.position.copy(dir).multiplyScalar(planet.groundRadius(dir));
      this.frame.quaternion.setFromUnitVectors(UP, dir);
      planet.group.add(this.frame);
    }
  }

  get id() { return `E-${this.kind}`; }

  /** What the ship bumps into (world-space spheres): nothing, for most events. */
  solids(): { c: THREE.Vector3; r: number }[] { return []; }

  /** Can it be seen right now? (The bed can skip a spot straight into the wrong time of day.) A locator should only ever point at something that's there. */
  get onShow(): boolean {
    if (!this.dir || (!this.info.day && !this.info.night)) return true;
    const el = this.planet.sunElevation(this.dir);
    return this.info.day ? el >= -0.1 : el <= -0.1;
  }
  timeLeft(t: number) { return Math.max(0, this.end - t); }

  /** Height of the ground (in frame-local y) under frame-local (x, z). */
  protected groundY(x: number, z: number): number {
    const p = _v.set(x, 0, z).applyQuaternion(this.frame.quaternion).add(this.frame.position);
    const d = p.clone().normalize();
    return d.multiplyScalar(this.planet.groundRadius(d)).sub(this.frame.position).dot(this.dir!);
  }

  /** Planet-local position of the event's focus (for markers and distance checks). */
  focusLocal(out: THREE.Vector3): THREE.Vector3 {
    return this.dir ? out.copy(this.frame.position) : out.set(0, 0, 0);
  }

  /** World position of the event's focus. */
  focusWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.planet.group.localToWorld(this.focusLocal(out));
  }

  tick(dt: number, t: number, cam: CamInfo) {
    const u = (t - this.start) / (this.end - this.start);
    this.fade = THREE.MathUtils.smoothstep(u, 0, 0.06) * (1 - THREE.MathUtils.smoothstep(u, 0.92, 1));
    const here = !!cam.local;
    this.frame.visible = here && (!this.dir || cam.local!.distanceTo(this.frame.position) < 1500);
    if (here) this.update(dt, t, cam, u);
    else this.offstage();
  }

  /** The player isn't at this planet: hide anything that follows the camera. */
  protected offstage() {}

  protected abstract update(dt: number, t: number, cam: CamInfo, u: number): void;
  /** Would a photo taken right now include this event? */
  abstract seen(camera: THREE.Camera, cam: CamInfo): boolean;

  /** A ground event is in the photo if its focus is close, in frame, and (if it's a night event) it's dark. */
  protected seenAround(camera: THREE.Camera, cam: CamInfo, local: THREE.Vector3, range: number): boolean {
    if (!cam.local || (this.info.night && !cam.night) || (this.info.day && cam.night) || this.fade < 0.5) return false;
    if (cam.local.distanceTo(local) > range) return false;
    // a few metres up, where the show is
    const w = this.planet.group.localToWorld(local.clone().setLength(local.length() + 3));
    return inFrame(camera, w, 1.05) && this.clear(cam, w);
  }

  /** Is this world point in plain view of the camera (when the photo code can tell)? */
  protected clear(cam: CamInfo, world: THREE.Vector3): boolean {
    return !cam.clear || cam.clear(world);
  }

  dispose() {
    this.frame.removeFromParent();
  }
}

// ================================================================ sky events

class Meteors extends RareEvent {
  private streaks: { m: THREE.Mesh; head: THREE.Sprite; vel: THREE.Vector3; life: number }[] = [];
  private sky = new THREE.Group();
  /** The way this whole shower is falling: every streak keeps within 15° of it. */
  private heading = new THREE.Vector3();
  constructor(...a: ConstructorParameters<typeof RareEvent>) {
    super(...a);
    this.planet.group.add(this.sky);
    const a0 = Math.random() * Math.PI * 2;
    this.heading.set(Math.cos(a0), -0.45, Math.sin(a0)).normalize();
    // a tapering tail behind the head: wide end at the origin, thin end 45 m back along -Y
    const tail = new THREE.ConeGeometry(0.9, 45, 6, 1, true);
    tail.rotateX(Math.PI);
    tail.translate(0, -22.5, 0);
    const mat = new THREE.MeshBasicMaterial({ color: '#fff3c4', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const hmat = new THREE.SpriteMaterial({ map: glowTexture(), color: '#ffffff', blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(tail, mat);
      const head = new THREE.Sprite(hmat);
      head.scale.setScalar(7);
      m.visible = head.visible = false;
      this.sky.add(m, head);
      this.streaks.push({ m, head, vel: new THREE.Vector3(), life: 0 });
    }
  }
  protected update(dt: number, _t: number, cam: CamInfo) {
    // the shower is drawn in a sky dome that follows the camera
    this.sky.position.copy(cam.local!);
    this.sky.quaternion.setFromUnitVectors(UP, cam.up);
    this.sky.visible = cam.night && this.fade > 0;
    for (const s of this.streaks) {
      s.life -= dt;
      if (s.life <= 0) {
        if (Math.random() > dt * 3 * this.fade) { s.m.visible = s.head.visible = false; continue; }
        s.head.position.set((Math.random() - 0.5) * 600, 220 + Math.random() * 120, (Math.random() - 0.5) * 600);
        // tilt off the heading by up to 15°, in any direction
        const off = _v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).projectOnPlane(this.heading).normalize();
        const tilt = Math.tan(THREE.MathUtils.degToRad(15) * Math.random());
        s.vel.copy(this.heading).addScaledVector(off, tilt).normalize();
        s.m.quaternion.setFromUnitVectors(UP, s.vel);
        s.vel.multiplyScalar(115 + Math.random() * 15);
        s.life = 1.1 + Math.random() * 0.8;
        s.m.visible = s.head.visible = true;
      }
      s.head.position.addScaledVector(s.vel, dt);
      s.m.position.copy(s.head.position);
    }
  }
  protected offstage() { this.sky.visible = false; }
  seen(camera: THREE.Camera, cam: CamInfo) {
    // (the shower is drawn in the sky round the camera, so it's only there to see from this planet)
    if (!cam.local || !cam.here || !cam.night || this.fade < 0.5) return false;
    const fwd = _v.set(0, 0, -1).applyQuaternion(camera.quaternion);
    if (fwd.dot(this.planet.group.localToWorld(cam.up.clone().add(cam.local)).sub(cam.world).normalize()) <= 0.2) return false;
    // the sky ahead, not a hillside
    return this.clear(cam, fwd.multiplyScalar(2000).add(cam.world));
  }
  dispose() { super.dispose(); this.sky.removeFromParent(); }
}

class Comet extends RareEvent {
  private g = new THREE.Group();
  private offset: THREE.Vector3;
  private head: THREE.Sprite;
  constructor(...a: ConstructorParameters<typeof RareEvent>) {
    super(...a);
    const R = this.planet.R;
    const r = new Rng(this.uid * 7919);
    this.offset = new THREE.Vector3(...r.dir()).setLength(R * 7);
    this.head = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#bff4ff', blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.head.scale.setScalar(R * 0.45);
    const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#ffffff', blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    core.scale.setScalar(R * 0.12);
    this.g.add(this.head, core);
    for (const [len, rad, op] of [[R * 3.2, R * 0.32, 0.22], [R * 5, R * 0.5, 0.1]] as const) {
      const cone = new THREE.ConeGeometry(rad, len, 16, 1, true);
      cone.translate(0, -len / 2, 0);
      const tail = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ color: '#9fe7ff', transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      tail.name = 'tail';
      this.g.add(tail);
    }
    this.hooks.scene.add(this.g);
  }
  tick(dt: number, t: number, cam: CamInfo) {
    super.tick(dt, t, cam);
    // lives in space near the planet, its tail streaming away from the sun
    this.g.position.copy(this.planet.group.position).add(this.offset);
    const away = this.g.position.clone().normalize();
    for (const c of this.g.children) if (c.name === 'tail') c.quaternion.setFromUnitVectors(UP, away.clone().negate());
    this.g.visible = this.fade > 0;
    this.g.scale.setScalar(Math.max(0.01, this.fade));
  }
  protected update() {}
  seen(camera: THREE.Camera, cam: CamInfo) {
    if (!cam.local || this.fade < 0.5) return false;
    const upW = cam.up.clone().applyQuaternion(this.planet.group.quaternion);
    const above = this.g.position.clone().sub(cam.world).normalize().dot(upW) > 0;
    const near = this.g.position.distanceTo(cam.world) < this.planet.R * 16;
    return near && inFrame(camera, this.g.position, 0.95) && (above || !cam.here) && this.clear(cam, this.g.position);
  }
  dispose() { super.dispose(); this.g.removeFromParent(); }
}

/** A big friendly whale (about 36 m long, facing +Z): its tail and fins flap. */
export function buildWhale(r: Rng): { whale: THREE.Group; tail: THREE.Group; fins: THREE.Object3D[] } {
  const whale = new THREE.Group();
  const tail = new THREE.Group();
  const fins: THREE.Object3D[] = [];
  const body = toon(r.pick(['#9fc8ff', '#b8a8ff', '#9fe8d0', '#ffc2e8']));
  const belly = toon('#fffaf2');
  const sph = new THREE.SphereGeometry(1, 24, 16);
  const m = (mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number, outline = 0) => {
    const e = new THREE.Mesh(sph, mat);
    e.scale.set(sx, sy, sz);
    e.position.set(x, y, z);
    if (outline) addOutline(e, outline);
    return e;
  };
  whale.add(m(body, 7, 6, 18, 0, 0, 0, 0.5), m(belly, 5.5, 3.5, 15, 0, -3, 1.5));
  const eyeMat = toon('#2a2140');
  for (const side of [-1, 1]) {
    whale.add(m(eyeMat, 0.9, 1.1, 0.5, side * 5.2, 1.2, 12.5));
    whale.add(m(new THREE.MeshBasicMaterial({ color: '#ffffff' }), 0.3, 0.3, 0.2, side * 5.4, 1.6, 12.8));
    const fin = new THREE.Group();
    fin.position.set(side * 6, -1.5, 4);
    fin.add(m(body, 5, 0.5, 2.5, side * 4, 0, 0));
    whale.add(fin);
    fins.push(fin);
  }
  for (let i = 0; i < 6; i++) whale.add(m(belly, 0.7, 0.7, 0.3, (i % 2 ? 1 : -1) * (1 + i * 0.4), 5.6 - i * 0.2, 6 - i * 3));
  tail.position.set(0, 0.5, -17);
  for (const side of [-1, 1]) tail.add(m(body, 6, 0.6, 3, side * 4.5, 0, -2.5));
  whale.add(tail);
  return { whale, tail, fins };
}

class SkyWhale extends RareEvent {
  private whale: THREE.Group;
  private tail: THREE.Group;
  private fins: THREE.Object3D[];
  private axis: THREE.Vector3;
  private from: THREE.Vector3;
  private songT = 2;
  constructor(...a: ConstructorParameters<typeof RareEvent>) {
    super(...a);
    const r = new Rng(this.uid * 104729);
    this.axis = new THREE.Vector3(...r.dir());
    this.from = new THREE.Vector3(...r.dir()).projectOnPlane(this.axis).normalize();
    ({ whale: this.whale, tail: this.tail, fins: this.fins } = buildWhale(r));
    this.planet.group.add(this.whale);
  }
  /** It keeps swimming whether you're here or not (you might be watching from space). */
  tick(dt: number, t: number, cam: CamInfo) {
    super.tick(dt, t, cam);
    if (!cam.local) this.update(dt, t, cam);
  }
  protected update(dt: number, t: number, cam: CamInfo) {
    const R = this.planet.R;
    const a = (t - this.start) * (14 / (R + 200));
    const pos = this.from.clone().applyAxisAngle(this.axis, a).multiplyScalar(R + 200);
    const ahead = this.from.clone().applyAxisAngle(this.axis, a + 0.01).multiplyScalar(R + 200);
    const m = new THREE.Matrix4().lookAt(ahead, pos, pos.clone().normalize());
    this.whale.position.copy(pos);
    this.whale.quaternion.setFromRotationMatrix(m);
    this.whale.visible = this.fade > 0;
    this.whale.scale.setScalar(Math.max(0.01, this.fade));
    this.tail.rotation.x = Math.sin(t * 0.9) * 0.3;
    this.fins.forEach((f, i) => (f.rotation.z = (i ? -1 : 1) * Math.sin(t * 0.9 + 1) * 0.25));
    this.songT -= dt;
    if (this.songT <= 0) {
      this.songT = 7 + Math.random() * 5;
      const d = cam.local ? cam.local.distanceTo(pos) : Infinity;
      if (d < 700) this.hooks.sound('whale', 0.25 * (1 - d / 700));
    }
  }
  seen(camera: THREE.Camera, cam: CamInfo) {
    if (!cam.local || this.fade < 0.5) return false;
    const w = this.whale.getWorldPosition(new THREE.Vector3());
    const d = w.distanceTo(cam.world);
    const above = this.whale.position.clone().sub(cam.local).dot(cam.up) > 0;
    return d < 1100 && inFrame(camera, w, 1) && (above || !cam.here) && this.clear(cam, w);
  }
  focusLocal(out: THREE.Vector3) { return out.copy(this.whale.position); }
  solids() { return this.fade > 0.3 ? [{ c: this.whale.getWorldPosition(new THREE.Vector3()), r: 22 * this.whale.scale.x }] : []; }
  dispose() { super.dispose(); this.whale.removeFromParent(); }
}

// ================================================================ ground events

/** A herd (or a ghost parade) passing through. */
class Migration extends RareEvent {
  private herd: Creature[] = [];
  constructor(species: Species, ...a: ConstructorParameters<typeof RareEvent>) {
    super(...a);
    const p = this.planet;
    const R = p.R;
    const d = this.dir!;
    const routeDir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).projectOnPlane(d).normalize();
    const side = routeDir.clone().cross(d).normalize();
    const to = d.clone().addScaledVector(routeDir, 260 / R).normalize();
    const r = new Rng(this.uid * 31337);
    for (let i = 0; i < 16; i++) {
      const home = d.clone().addScaledVector(routeDir, (-60 - i * 4.5) / R).addScaledVector(side, r.range(-6, 6) / R).normalize();
      if (species.gait !== 'float' && p.isLiquidAt(home)) continue;
      const c = new Creature(species, home, r, { migrant: true });
      c.setRoute(to);
      this.herd.push(c);
    }
    this.hooks.contentOf(p).addVisitors(this.herd);
  }
  protected update() {}
  focusLocal(out: THREE.Vector3) {
    out.set(0, 0, 0);
    let n = 0;
    for (const c of this.herd) { out.add(c.dir); n++; }
    if (!n) return out.copy(this.frame.position);
    out.normalize();
    return out.multiplyScalar(this.planet.groundRadius(out));
  }
  seen(camera: THREE.Camera, cam: CamInfo) {
    if (!cam.local || (this.info.night && !cam.night)) return false;
    let n = 0;
    for (const c of this.herd) {
      if (!c.active || c.rig.root.position.distanceTo(cam.local) > 160) continue;
      const lp = c.rig.root.position;
      const w = this.planet.group.localToWorld(_v.copy(lp).setLength(lp.length() + 1));
      if (inFrame(camera, w, 1) && this.clear(cam, w)) n++;
    }
    return n >= 4;
  }
  dispose() { super.dispose(); this.hooks.contentOf(this.planet).removeVisitors(this.herd); }
}

class Fireflies extends RareEvent {
  private s = new Swarm(240, 0.5);
  private c = new THREE.Color('#d8ff8a');
  constructor(...a: ConstructorParameters<typeof RareEvent>) {
    super(...a);
    this.frame.add(this.s.points);
    for (let i = 0; i < this.s.n; i++) {
      const a2 = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 28;
      const x = Math.cos(a2) * r, z = Math.sin(a2) * r;
      this.s.data.set([x, this.groundY(x, z) + 0.5 + Math.random() * 3.5, z, Math.random() * 10], i * 4);
    }
  }
  protected update(_dt: number, t: number, cam: CamInfo) {
    const s = this.s;
    const k = cam.night ? this.fade : 0;
    for (let i = 0; i < s.n; i++) {
      const [x, y, z, ph] = s.data.subarray(i * 4, i * 4 + 4);
      s.pos.set([x + Math.sin(t * 0.5 + ph) * 1.6, y + Math.sin(t * 0.9 + ph * 2) * 0.6, z + Math.cos(t * 0.4 + ph) * 1.6], i * 3);
      s.setColor(i, this.c, k * Math.max(0, Math.sin(t * 2.2 + ph * 3)) ** 2);
    }
    s.flush();
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.seenAround(camera, cam, this.frame.position, 110); }
}

class Petals extends RareEvent {
  private s = new Swarm(280, 0.45, { additive: false, map: petalTexture() });
  constructor(...a: ConstructorParameters<typeof RareEvent>) {
    super(...a);
    this.frame.add(this.s.points);
    const cols = ['#ffb3c7', '#ffffff', '#ffd6e8', '#ff8fb1'].map((c) => new THREE.Color(c));
    for (let i = 0; i < this.s.n; i++) {
      this.s.data.set([(Math.random() - 0.5) * 60, Math.random() * 16, (Math.random() - 0.5) * 60, Math.random() * 10], i * 4);
      this.s.setColor(i, cols[i % cols.length]);
    }
  }
  protected update(dt: number, t: number) {
    const s = this.s;
    s.mat.opacity = this.fade;
    for (let i = 0; i < s.n; i++) {
      const o = i * 4;
      const d = s.data;
      d[o] += (3 + Math.sin(t * 0.7 + d[o + 3]) * 1.5) * dt;
      d[o + 1] += (Math.sin(t * 1.3 + d[o + 3]) * 0.8 - 0.4) * dt;
      d[o + 2] += Math.cos(t * 0.6 + d[o + 3]) * 1.2 * dt;
      if (d[o] > 30) d[o] -= 60;
      if (d[o + 1] < 0) d[o + 1] += 16;
      s.pos.set([d[o], d[o + 1] + this.groundY(0, 0), d[o + 2]], i * 3);
    }
    s.flush();
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.seenAround(camera, cam, this.frame.position, 110); }
}

/** An old generator wakes up: rings of light race out over the ground around a column of light, and sparks rise. */
class PowerSurge extends RareEvent {
  private rings: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private column: THREE.MeshBasicMaterial;
  private s = new Swarm(200, 0.5);
  private cols = ['#5ff0ff', '#ff5fd8', '#ffffff'].map((c) => new THREE.Color(c));
  constructor(...a: ConstructorParameters<typeof RareEvent>) {
    super(...a);
    const ringGeo = new THREE.TorusGeometry(1, 0.012, 6, 64);
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: i % 2 ? '#ff5fd8' : '#5ff0ff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const m = new THREE.Mesh(ringGeo, mat);
      m.rotation.x = Math.PI / 2;
      this.frame.add(m);
      this.rings.push({ m, mat });
    }
    this.column = new THREE.MeshBasicMaterial({ color: '#8fd8ff', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const col = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 3, 90, 16, 1, true), this.column);
    col.position.y = 44 + this.groundY(0, 0);
    this.frame.add(col);
    this.frame.add(this.s.points);
    for (let i = 0; i < this.s.n; i++) {
      const a2 = Math.random() * Math.PI * 2, r = Math.random() * 14;
      this.s.data.set([Math.cos(a2) * r, Math.random() * 40, Math.sin(a2) * r, Math.random() * 10], i * 4);
    }
  }
  protected update(dt: number, t: number) {
    this.rings.forEach(({ m, mat }, i) => {
      const u = (t * 0.22 + i / this.rings.length) % 1;
      const r = 3 + u * 60;
      m.scale.set(r, r, 16);
      m.position.y = this.groundY(0, 0) + 1 + u * 2;
      mat.opacity = (1 - u) * this.fade * 0.8;
    });
    this.column.opacity = this.fade * (0.28 + Math.sin(t * 7) * 0.08 + (Math.sin(t * 2.3) > 0.8 ? 0.12 : 0));
    const s = this.s;
    for (let i = 0; i < s.n; i++) {
      const o = i * 4;
      s.data[o + 1] = (s.data[o + 1] + (3 + (i % 5)) * dt) % 40;
      s.pos.set([s.data[o] + Math.sin(t * 3 + s.data[o + 3]) * 0.6, s.data[o + 1] + this.groundY(0, 0), s.data[o + 2] + Math.cos(t * 3 + s.data[o + 3]) * 0.6], i * 3);
      s.setColor(i, this.cols[i % 3], this.fade * (1 - s.data[o + 1] / 40));
    }
    s.flush();
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.seenAround(camera, cam, this.frame.position.clone().addScaledVector(this.dir!, 12), 170); }
}

/** A great ball of tiny fish, hanging in the air and turning as one. */
class SilverSwirl extends RareEvent {
  private s = new Swarm(650, 0.55, { additive: false });
  private cols = ['#e8f4ff', '#b8d8f0', '#ffffff', '#a8c8e8'].map((c) => new THREE.Color(c));
  constructor(...a: ConstructorParameters<typeof RareEvent>) {
    super(...a);
    this.frame.add(this.s.points);
    for (let i = 0; i < this.s.n; i++) {
      this.s.data.set([Math.random() * Math.PI * 2, Math.acos(2 * Math.random() - 1), 7 + Math.random() * 7, Math.random() * 10], i * 4);
      this.s.setColor(i, this.cols[i % 4]);
    }
  }
  protected update(_dt: number, t: number) {
    const s = this.s;
    s.mat.opacity = this.fade;
    // the ball drifts about, and now and then squeezes as they all turn
    const squeeze = 0.8 + Math.sin(t * 0.7) * 0.2;
    const cy = this.groundY(0, 0) + 15 + Math.sin(t * 0.3) * 2;
    const cx = Math.sin(t * 0.2) * 5, cz = Math.cos(t * 0.17) * 5;
    for (let i = 0; i < s.n; i++) {
      const o = i * 4;
      const a = s.data[o] + t * (0.9 + (i % 7) * 0.04);
      const tilt = s.data[o + 1] + Math.sin(t * 0.4 + s.data[o + 3]) * 0.2;
      const r = s.data[o + 2] * squeeze;
      s.pos.set([cx + Math.cos(a) * Math.sin(tilt) * r, cy + Math.cos(tilt) * r * 0.75, cz + Math.sin(a) * Math.sin(tilt) * r], i * 3);
    }
    s.flush();
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.seenAround(camera, cam, this.frame.position.clone().addScaledVector(this.dir!, 15), 150); }
}

/** The koi leave their pond and swim up into the sky, in a great slow spiral. */
class SkyKoi extends RareEvent {
  private koi: { g: THREE.Group; a: number; r: number; y: number; v: number; tail: THREE.Object3D }[] = [];
  private center = new THREE.Vector3();
  constructor(...a: ConstructorParameters<typeof RareEvent>) {
    super(...a);
    const body = new THREE.SphereGeometry(1, 14, 10);
    const white = toon('#fff4ec');
    const patches = ['#ff7f4f', '#ff5f3f', '#ffa84f', '#2a2a30'].map((c) => toon(c));
    for (let i = 0; i < 16; i++) {
      const g = new THREE.Group();
      const s = 0.8 + Math.random() * 0.5;
      const main = new THREE.Mesh(body, white);
      main.scale.set(0.42 * s, 0.34 * s, 1.1 * s);
      addOutline(main, 0.03);
      g.add(main);
      const patch = patches[i % 4];
      for (const [x, y, z, k] of [[0, 0.3, 0.3, 0.3], [0.2, 0.22, -0.35, 0.22]]) {
        const p = new THREE.Mesh(body, patch);
        p.scale.setScalar(k * s);
        p.position.set(x * s, y * s, z * s);
        g.add(p);
      }
      const tail = new THREE.Group();
      tail.position.z = -1.05 * s;
      const fin = new THREE.Mesh(body, patch);
      fin.scale.set(0.04 * s, 0.42 * s, 0.5 * s);
      fin.position.z = -0.35 * s;
      tail.add(fin);
      g.add(tail);
      for (const side of [-1, 1]) {
        const f = new THREE.Mesh(body, patch);
        f.scale.set(0.28 * s, 0.03 * s, 0.16 * s);
        f.position.set(side * 0.38 * s, -0.05 * s, 0.35 * s);
        f.rotation.z = -side * 0.4;
        g.add(f);
      }
      this.frame.add(g);
      this.koi.push({ g, a: (i / 16) * Math.PI * 2, r: 9 + (i % 4) * 2.5, y: 5 + i * 1.5, v: 0.4 + (i % 3) * 0.05, tail });
    }
  }
  protected update(_dt: number, t: number) {
    const base = this.groundY(0, 0);
    const look = new THREE.Vector3();
    for (const k of this.koi) {
      const a = k.a + t * k.v;
      const rise = Math.sin(t * 0.15 + k.a) * 3;
      k.g.position.set(Math.cos(a) * k.r, base + (k.y + rise) * this.fade, Math.sin(a) * k.r);
      k.g.scale.setScalar(Math.max(0.01, this.fade));
      look.set(Math.cos(a + 0.2) * k.r, k.g.position.y + 0.1, Math.sin(a + 0.2) * k.r);
      k.g.lookAt(this.frame.localToWorld(look.clone()));
      k.tail.rotation.y = Math.sin(t * 6 + k.a * 4) * 0.5;
    }
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.seenAround(camera, cam, this.frame.position.clone().addScaledVector(this.dir!, 14), 130); }
}

class Bubbles extends RareEvent {
  private bubbles: { s: THREE.Sprite; x: number; z: number; y: number; v: number; ph: number }[] = [];
  constructor(...a: ConstructorParameters<typeof RareEvent>) {
    super(...a);
    const mat = new THREE.SpriteMaterial({ map: bubbleTexture(), transparent: true, depthWrite: false });
    for (let i = 0; i < 45; i++) {
      const s = new THREE.Sprite(mat);
      s.scale.setScalar(1 + Math.random() * 2.5);
      this.frame.add(s);
      this.bubbles.push({ s, x: (Math.random() - 0.5) * 50, z: (Math.random() - 0.5) * 50, y: Math.random() * 40, v: 1.2 + Math.random() * 2, ph: Math.random() * 6 });
    }
  }
  protected update(dt: number, t: number) {
    (this.bubbles[0].s.material as THREE.SpriteMaterial).opacity = this.fade;
    for (const b of this.bubbles) {
      b.y += b.v * dt;
      if (b.y > 45) { b.y = 0; b.x = (Math.random() - 0.5) * 50; b.z = (Math.random() - 0.5) * 50; }
      b.s.position.set(b.x + Math.sin(t + b.ph) * 1.2, this.groundY(b.x, b.z) + b.y + 1, b.z + Math.cos(t * 0.8 + b.ph));
    }
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.seenAround(camera, cam, this.frame.position.clone().add(this.dir!.clone().multiplyScalar(12)), 120); }
}

/** Weather (snow, rain) falls in a box that follows the camera while it's inside the weather's area. */
class Weather extends RareEvent {
  protected s: Swarm;
  protected box = new THREE.Group();
  protected area = 320;
  constructor(n: number, size: number, color: string, ...a: ConstructorParameters<typeof RareEvent>) {
    super(...a);
    this.s = new Swarm(n, size, { additive: false });
    const c = new THREE.Color(color);
    for (let i = 0; i < n; i++) { this.s.data.set([(Math.random() - 0.5) * 70, Math.random() * 35, (Math.random() - 0.5) * 70, Math.random() * 6], i * 4); this.s.setColor(i, c); }
    this.box.add(this.s.points);
    this.planet.group.add(this.box);
  }
  protected inside(cam: CamInfo) { return cam.local!.distanceTo(this.frame.position) < this.area; }
  protected fall(dt: number, t: number, cam: CamInfo, speed: number, sway: number, on = true) {
    this.box.visible = on && this.inside(cam) && this.fade > 0;
    if (!this.box.visible) return;
    this.box.position.copy(cam.local!).addScaledVector(cam.up, -6);
    this.box.quaternion.setFromUnitVectors(UP, cam.up);
    this.s.mat.opacity = this.fade * 0.9;
    const d = this.s.data;
    for (let i = 0; i < this.s.n; i++) {
      const o = i * 4;
      d[o + 1] -= speed * dt;
      if (d[o + 1] < 0) d[o + 1] += 35;
      this.s.pos.set([d[o] + Math.sin(t * 0.8 + d[o + 3]) * sway, d[o + 1], d[o + 2] + Math.cos(t * 0.6 + d[o + 3]) * sway], i * 3);
    }
    this.s.flush();
  }
  protected update(dt: number, t: number, cam: CamInfo, _u: number) { this.fall(dt, t, cam, 1.8, 1.2); }
  protected offstage() { this.box.visible = false; }
  seen(_c: THREE.Camera, cam: CamInfo) { return !!cam.local && this.fade > 0.5 && this.inside(cam); }
  dispose() { super.dispose(); this.box.removeFromParent(); }
}

class Snowfall extends Weather {
  constructor(...a: ConstructorParameters<typeof RareEvent>) { super(900, 0.35, '#ffffff', ...a); }
}

class RainbowShower extends Weather {
  private arc: THREE.Mesh;
  constructor(...a: ConstructorParameters<typeof RareEvent>) {
    super(700, 0.18, '#bfe6ff', ...a);
    this.arc = new THREE.Mesh(new THREE.PlaneGeometry(180, 90), new THREE.MeshBasicMaterial({ map: rainbowTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0 }));
    this.arc.geometry.translate(0, 45, 0);
    this.frame.add(this.arc);
  }
  protected update(dt: number, t: number, cam: CamInfo, u: number) {
    // first the rain, then the rainbow
    this.fall(dt, t, cam, 16, 0.2, u < 0.45);
    const k = THREE.MathUtils.smoothstep(u, 0.42, 0.55) * this.fade;
    (this.arc.material as THREE.MeshBasicMaterial).opacity = k * 0.85;
    this.arc.visible = k > 0.01;
    // turn to face the camera (around the local up axis)
    const camInFrame = this.frame.worldToLocal(this.planet.group.localToWorld(cam.local!.clone()));
    this.arc.rotation.y = Math.atan2(camInFrame.x, camInFrame.z);
    this.arc.position.y = this.groundY(0, 0) - 8;
  }
  seen(camera: THREE.Camera, cam: CamInfo) {
    if (!cam.local || !this.arc.visible || (this.arc.material as THREE.MeshBasicMaterial).opacity < 0.4) return false;
    const top = this.arc.localToWorld(new THREE.Vector3(0, 70, 0));
    return cam.local.distanceTo(this.frame.position) < 700 && inFrame(camera, top, 1) && this.clear(cam, top);
  }
}

class DustDevil extends RareEvent {
  private s = new Swarm(300, 0.7, { additive: false });
  private at = new THREE.Vector3();
  constructor(...a: ConstructorParameters<typeof RareEvent>) {
    super(...a);
    this.frame.add(this.s.points);
    const cols = ['#e8c690', '#d9a86a', '#f2dcae'].map((c) => new THREE.Color(c));
    for (let i = 0; i < this.s.n; i++) this.s.setColor(i, cols[i % 3]);
  }
  protected update(_dt: number, t: number) {
    // it wanders slowly about its area
    this.at.set(Math.sin(t * 0.05) * 30, 0, Math.cos(t * 0.037) * 30);
    const gy = this.groundY(this.at.x, this.at.z);
    this.s.mat.opacity = this.fade * 0.85;
    for (let i = 0; i < this.s.n; i++) {
      const h = (t * 3 + i * 0.37) % 30;
      const a = t * 4 + i * 0.7;
      const r = 0.8 + h * 0.15;
      this.s.pos.set([this.at.x + Math.cos(a) * r, gy + h, this.at.z + Math.sin(a) * r], i * 3);
    }
    this.s.flush();
  }
  focusLocal(out: THREE.Vector3) { return out.copy(this.at).applyQuaternion(this.frame.quaternion).add(this.frame.position); }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.seenAround(camera, cam, this.focusLocal(new THREE.Vector3()).addScaledVector(this.dir!, 10), 160); }
}

class Spores extends RareEvent {
  private s = new Swarm(320, 0.55);
  constructor(...a: ConstructorParameters<typeof RareEvent>) {
    super(...a);
    this.frame.add(this.s.points);
    const glow = this.planet.type.flora.filter((f) => f.glow).flatMap((f) => f.colors);
    const cols = (glow.length ? glow : ['#c88aff', '#9dff7a']).map((c) => new THREE.Color(c));
    for (let i = 0; i < this.s.n; i++) {
      const x = (Math.random() - 0.5) * 50, z = (Math.random() - 0.5) * 50;
      this.s.data.set([x, Math.random() * 20, z, this.groundY(x, z)], i * 4);
      this.s.setColor(i, cols[i % cols.length]);
    }
  }
  protected update(dt: number, t: number) {
    this.s.mat.opacity = this.fade;
    const d = this.s.data;
    for (let i = 0; i < this.s.n; i++) {
      const o = i * 4;
      d[o + 1] += (0.7 + (i % 5) * 0.12) * dt;
      if (d[o + 1] > 22) d[o + 1] = 0;
      this.s.pos.set([d[o] + Math.sin(t * 0.6 + i) * 0.8, d[o + 3] + d[o + 1], d[o + 2] + Math.cos(t * 0.5 + i) * 0.8], i * 3);
    }
    this.s.flush();
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.seenAround(camera, cam, this.frame.position.clone().addScaledVector(this.dir!, 6), 120); }
}

class LavaFountain extends RareEvent {
  private s = new Swarm(260, 1.1);
  private glow: THREE.Sprite;
  private rumbleT = 1;
  constructor(...a: ConstructorParameters<typeof RareEvent>) {
    super(...a);
    this.frame.add(this.s.points);
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#ff7a2a', blending: THREE.AdditiveBlending, depthWrite: false }));
    this.glow.scale.setScalar(16);
    this.frame.add(this.glow);
    const cols = ['#ffd84a', '#ff9a3c', '#ff5a10'].map((c) => new THREE.Color(c));
    for (let i = 0; i < this.s.n; i++) { this.s.setColor(i, cols[i % 3]); this.s.data[i * 4 + 3] = -1; }
  }
  private vel = new Float32Array(260 * 3);
  protected update(dt: number, _t: number, cam: CamInfo) {
    const s = this.s, d = s.data, v = this.vel;
    const gy = this.groundY(0, 0);
    this.glow.position.y = gy + 1;
    (this.glow.material as THREE.SpriteMaterial).opacity = this.fade;
    s.mat.opacity = this.fade;
    for (let i = 0; i < s.n; i++) {
      const o = i * 4;
      if (d[o + 3] < 0 || d[o + 1] < gy - 1) {
        if (Math.random() > dt * 20 * this.fade) { s.pos.set([0, -9999, 0], i * 3); continue; }
        d.set([0, gy + 1, 0, 1], o);
        v.set([(Math.random() - 0.5) * 7, 18 + Math.random() * 12, (Math.random() - 0.5) * 7], i * 3);
      }
      v[i * 3 + 1] -= 12 * dt;
      d[o] += v[i * 3] * dt; d[o + 1] += v[i * 3 + 1] * dt; d[o + 2] += v[i * 3 + 2] * dt;
      s.pos.set([d[o], d[o + 1], d[o + 2]], i * 3);
    }
    s.flush();
    this.rumbleT -= dt;
    if (this.rumbleT <= 0) {
      this.rumbleT = 2 + Math.random() * 2;
      const dist = cam.local!.distanceTo(this.frame.position);
      if (dist < 250) this.hooks.sound('rumble', 0.4 * (1 - dist / 250));
    }
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.seenAround(camera, cam, this.frame.position.clone().addScaledVector(this.dir!, 15), 220); }
}

class CrystalChorus extends RareEvent {
  private rings: THREE.Mesh[] = [];
  private s = new Swarm(150, 0.45);
  private next = 0;
  constructor(...a: ConstructorParameters<typeof RareEvent>) {
    super(...a);
    const glow = this.planet.type.flora.find((f) => f.kind === 'crystal')?.colors ?? ['#9fe7ff'];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.15, 6, 64), new THREE.MeshBasicMaterial({ color: glow[i % glow.length], transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.rotation.x = Math.PI / 2;
      m.userData.t = -1;
      this.frame.add(m);
      this.rings.push(m);
    }
    this.frame.add(this.s.points);
    const c = new THREE.Color(glow[0]);
    for (let i = 0; i < this.s.n; i++) {
      const x = (Math.random() - 0.5) * 50, z = (Math.random() - 0.5) * 50;
      this.s.data.set([x, this.groundY(x, z) + Math.random() * 6, z, Math.random() * 10], i * 4);
      this.s.setColor(i, c);
    }
  }
  protected update(dt: number, t: number, cam: CamInfo) {
    const gy = this.groundY(0, 0);
    if (t > this.next && this.fade > 0.5) {
      this.next = t + 3;
      const r = this.rings.find((m) => m.userData.t < 0);
      if (r) r.userData.t = 0;
      const dist = cam.local!.distanceTo(this.frame.position);
      if (dist < 200) this.hooks.sound('chime', 1 - dist / 200);
    }
    for (const m of this.rings) {
      if (m.userData.t < 0) continue;
      m.userData.t += dt / 3;
      const k = m.userData.t;
      m.scale.setScalar(1 + k * 34);
      m.position.y = gy + 0.5;
      (m.material as THREE.MeshBasicMaterial).opacity = (1 - k) * this.fade;
      if (k >= 1) { m.userData.t = -1; (m.material as THREE.MeshBasicMaterial).opacity = 0; }
    }
    const d = this.s.data;
    for (let i = 0; i < this.s.n; i++) {
      const o = i * 4;
      this.s.pos.set([d[o], d[o + 1] + Math.sin(t + d[o + 3]) * 0.5, d[o + 2]], i * 3);
    }
    this.s.mat.opacity = this.fade * (0.6 + Math.sin(t * 3) * 0.3);
    this.s.flush();
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.seenAround(camera, cam, this.frame.position.clone().addScaledVector(this.dir!, 3), 120); }
}

/** A pale, silvery rainbow by moonlight. */
class Moonbow extends RareEvent {
  private arc: THREE.Mesh;
  constructor(...a: ConstructorParameters<typeof RareEvent>) {
    super(...a);
    this.arc = new THREE.Mesh(new THREE.PlaneGeometry(200, 100), new THREE.MeshBasicMaterial({ map: moonbowTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0, blending: THREE.AdditiveBlending, fog: false }));
    this.arc.geometry.translate(0, 50, 0);
    this.frame.add(this.arc);
  }
  protected update(_dt: number, _t: number, cam: CamInfo) {
    (this.arc.material as THREE.MeshBasicMaterial).opacity = (cam.night ? 0.9 : 0) * this.fade;
    const c = this.frame.worldToLocal(this.planet.group.localToWorld(cam.local!.clone()));
    this.arc.rotation.y = Math.atan2(c.x, c.z);
    this.arc.position.y = this.groundY(0, 0) - 8;
  }
  seen(camera: THREE.Camera, cam: CamInfo) {
    if (!cam.local || !cam.night || this.fade < 0.5) return false;
    const top = this.arc.localToWorld(new THREE.Vector3(0, 75, 0));
    return cam.local.distanceTo(this.frame.position) < 700 && inFrame(camera, top, 1) && this.clear(cam, top);
  }
}

/** A tumbling cloud of bright butterflies, by day. */
class Butterflies extends RareEvent {
  private s = new Swarm(180, 0.75, { additive: false, map: petalTexture() });
  constructor(...a: ConstructorParameters<typeof RareEvent>) {
    super(...a);
    this.frame.add(this.s.points);
    const cols = ['#ff8fb1', '#ffd84a', '#7fd8ff', '#b99cff', '#ff9a5c', '#9fffa8'].map((c) => new THREE.Color(c));
    for (let i = 0; i < this.s.n; i++) {
      const x = (Math.random() - 0.5) * 40, z = (Math.random() - 0.5) * 40;
      this.s.data.set([x, this.groundY(x, z) + 0.6, z, Math.random() * 10], i * 4);
      this.s.setColor(i, cols[i % cols.length]);
    }
  }
  protected update(_dt: number, t: number, cam: CamInfo) {
    const s = this.s, d = s.data;
    s.mat.opacity = (cam.night ? 0 : 1) * this.fade;
    for (let i = 0; i < s.n; i++) {
      const o = i * 4, ph = d[o + 3];
      // loopy, fluttery paths that bob up and down
      s.pos.set([
        d[o] + Math.sin(t * 0.7 + ph) * 4 + Math.sin(t * 7 + ph * 3) * 0.15,
        d[o + 1] + Math.abs(Math.sin(t * 1.3 + ph)) * 2.5 + Math.sin(t * 11 + ph) * 0.1,
        d[o + 2] + Math.cos(t * 0.55 + ph) * 4,
      ], i * 3);
    }
    s.flush();
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.seenAround(camera, cam, this.frame.position.clone().addScaledVector(this.dir!, 2), 90); }
}

/** Bioluminescent shallows: the sea sparkles blue at night. */
class GlowingTide extends RareEvent {
  private s = new Swarm(600, 1.5);
  private c = new THREE.Color('#7ffcff');
  private wet: number[] = [];
  constructor(...a: ConstructorParameters<typeof RareEvent>) {
    super(...a);
    this.frame.add(this.s.points);
    this.s.points.renderOrder = 5; // after the (see-through) sea, or the water would hide the glow
    const p = this.planet;
    for (let i = 0; i < this.s.n; i++) {
      const x = (Math.random() - 0.5) * 90, z = (Math.random() - 0.5) * 90;
      const w = _v.set(x, 0, z).applyQuaternion(this.frame.quaternion).add(this.frame.position).normalize();
      if (!p.isLiquidAt(w)) { this.s.pos.set([0, -9999, 0], i * 3); continue; }
      this.s.pos.set([x, this.groundY(x, z) + 0.25, z], i * 3);
      this.s.data[i * 4 + 3] = Math.random() * 10;
      this.wet.push(i);
    }
    this.s.flush();
  }
  protected update(_dt: number, t: number, cam: CamInfo) {
    const k = cam.night ? this.fade : 0;
    for (const i of this.wet) {
      const x = this.s.pos[i * 3], z = this.s.pos[i * 3 + 2];
      // ripples of light rolling in towards the shore
      const wave = Math.max(0, Math.sin(t * 1.4 - (x * 0.12 + z * 0.09)) * 0.7 + Math.sin(t * 3 + this.s.data[i * 4 + 3]) * 0.3);
      this.s.setColor(i, this.c, k * wave * 1.6);
    }
    this.s.flush();
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.wet.length > 30 && this.seenAround(camera, cam, this.frame.position, 140); }
}

// ================================================================ manager

/** Starts, runs and ends rare events across the system. */
export class EventManager {
  readonly active: RareEvent[] = [];
  /** Reports come rarely (one every 8–15 minutes of play) so each one feels special. */
  private nextAnnounce = 480 + Math.random() * 420;
  private nextLocal = 90;
  private nextSpace = 60;
  /** No more reports or surprises for now. */
  quiet() {
    this.nextAnnounce = this.nextLocal = this.nextSpace = Infinity;
  }

  /** Back to normal after `quiet`: the same timings as a new game. */
  wake(time: number) {
    this.nextAnnounce = time + 480 + Math.random() * 420;
    this.nextLocal = time + 90;
    this.nextSpace = time + 60;
  }

  onStart: ((e: RareEvent) => void) | null = null;
  onEnd: ((e: RareEvent) => void) | null = null;

  constructor(private planets: Planet[], private hooks: EventHooks) {}

  /** Can this event happen on this planet right now? (Parades and migrations need someone to march.) */
  private possible(kind: EventKind, p: Planet): boolean {
    if (!EVENTS[kind].types.includes(p.type.id)) return false;
    if (EVENTS[kind].star && EVENTS[kind].star !== STAR.id) return false;
    if (kind === 'solarFlare' && STAR.id === 'blackHole') return false; // (nothing to flare)
    if (kind === 'migration') return !!this.marcher(p, false);
    if (kind === 'ghostParade') return !!this.marcher(p, true);
    return true;
  }

  private marcher(p: Planet, ghosts: boolean): Species | null {
    const sp = this.hooks.contentOf(p).species;
    return (ghosts
      ? sp.find((s) => s.form === 'ghost')
      : sp.find((s) => s.behavior === 'grazer' && s.special === 'none' && s.gait !== 'float' && s.gait !== 'swim')
        ?? sp.find((s) => (s.gait === 'walk' || s.gait === 'hop') && s.special === 'none')) ?? null;
  }

  /**
   * How long something that only shows by day (or by night) would stay on show at this spot, as the planet turns. Measured a
   * little inside the real limits, as you might be standing some way from its middle.
   */
  private showsFor(p: Planet, info: EventInfo, d: THREE.Vector3, time: number, limit: number): number {
    for (let t = 0; t < limit; t += 6) {
      const el = p.sunElevationAt(d, time + t);
      if (info.day ? el < 0.1 : el > -0.3) return t;
    }
    return limit;
  }

  /**
   * Find a spot on land for a ground event, and how long it can last there (`want` seconds, if it can). One that only shows by
   * day or by night goes where that lasts longest, and ends before its spot turns into the wrong time of day.
   */
  private spot(p: Planet, info: EventInfo, time: number, want: number, near?: THREE.Vector3): { dir: THREE.Vector3; lasts: number } | null {
    const biomes = info.biomes ?? ['low', 'high', 'beach'];
    const d = new THREE.Vector3();
    let best: THREE.Vector3 | null = null;
    let lasts = 0;
    for (let i = 0; i < 300; i++) {
      if (near) {
        const off = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).projectOnPlane(near).normalize();
        d.copy(near).addScaledVector(off, (60 + Math.random() * 70) / p.R).normalize();
      } else d.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      const h = p.heightAt(d);
      const b = p.biomeAt(d.x, d.y, d.z, h);
      if (!biomes.includes(b)) continue;
      if (!info.day && !info.night) return { dir: d.clone(), lasts: want };
      const here = this.showsFor(p, info, d, time, want);
      if (here > lasts) { lasts = here; best = d.clone(); }
      if (lasts >= want) break;
    }
    // (too short to be worth going to: leave it for another time)
    return best && lasts >= want * 0.45 ? { dir: best, lasts } : null;
  }

  start(kind: EventKind, p: Planet, time: number, announced: boolean, near?: THREE.Vector3): RareEvent | null {
    if (!this.possible(kind, p)) return null;
    const info = EVENTS[kind];
    if (info.scope === 'space') return this.startSpace(kind, p, time, announced, near);
    let dur = announced ? (info.scope === 'sky' ? 240 : 210) : 130;
    let dir: THREE.Vector3 | null = null;
    if (info.scope === 'ground') {
      const place = this.spot(p, info, time, dur, near);
      if (!place) return null;
      dir = place.dir;
      dur = place.lasts;
    }
    const args = [kind, p, time, time + dur, announced, dir, this.hooks] as const;
    let e: RareEvent;
    switch (kind) {
      case 'meteors': e = new Meteors(...args); break;
      case 'comet': e = new Comet(...args); break;
      case 'skyWhale': e = new SkyWhale(...args); break;
      case 'migration': e = new Migration(this.marcher(p, false)!, ...args); break;
      case 'ghostParade': e = new Migration(this.marcher(p, true)!, ...args); break;
      case 'fireflies': e = new Fireflies(...args); break;
      case 'petals': e = new Petals(...args); break;
      case 'bubbles': e = new Bubbles(...args); break;
      case 'snowfall': e = new Snowfall(...args); break;
      case 'rainbow': e = new RainbowShower(...args); break;
      case 'dustDevil': e = new DustDevil(...args); break;
      case 'spores': e = new Spores(...args); break;
      case 'lavaFountain': e = new LavaFountain(...args); break;
      case 'crystalChorus': e = new CrystalChorus(...args); break;
      case 'powerSurge': e = new PowerSurge(...args); break;
      case 'silverSwirl': e = new SilverSwirl(...args); break;
      case 'skyKoi': e = new SkyKoi(...args); break;
      case 'moonbow': e = new Moonbow(...args); break;
      case 'butterflies': e = new Butterflies(...args); break;
      case 'glowingTide': e = new GlowingTide(...args); break;
      default: return null;
    }
    this.active.push(e);
    this.onStart?.(e);
    return e;
  }

  /**
   * A space event. Reported ones float a few kilometres out from planet `p` (on the side away from the sun), by the sun, or
   * far away in another star system; surprises turn up at `near` (a world position, just ahead of the ship).
   */
  private startSpace(kind: EventKind, p: Planet, time: number, announced: boolean, near?: THREE.Vector3): RareEvent | null {
    const make = spaceFactories[kind];
    if (!make) return null;
    const info = EVENTS[kind];
    const dur = announced ? 360 : 150;
    const rnd = () => new THREE.Vector3(Math.random() - 0.5, (Math.random() - 0.5) * 0.3, Math.random() - 0.5).normalize();
    let offset: THREE.Vector3;
    if (info.where === 'sun') offset = rnd().multiplyScalar(STAR.radius);
    else if (info.where === 'far') offset = new THREE.Vector3(Math.random() - 0.5, 0.15 + Math.random() * 0.35, Math.random() - 0.5).normalize().multiplyScalar(150000);
    else if (near) offset = near.clone().sub(p.group.position);
    else {
      // out of the planet's neighbourhood but not towards the sun; lanterns rise from just above the atmosphere
      const out = p.group.position.clone().normalize();
      let d = rnd();
      for (let i = 0; i < 20 && d.dot(out) < 0; i++) d = rnd();
      offset = d.multiplyScalar(kind === 'lanterns' ? p.R * 2.6 : p.R * 5 + 800 + Math.random() * 1600);
    }
    const e = make(kind, p, time, time + dur, announced, offset, this.hooks);
    this.active.push(e);
    this.onStart?.(e);
    return e;
  }

  /**
   * @param here the planet the player is at (on foot or in the ship), with camera info; null in deep space
   * @param travel aboard the ship out in space: where it is, which way it's heading and how fast (surprise space events turn up ahead)
   */
  update(dt: number, time: number, here: { planet: Planet; cam: CamInfo; playerDir: THREE.Vector3 | null } | null, camWorld: THREE.Vector3, travel: { pos: THREE.Vector3; dir: THREE.Vector3; speed: number } | null = null) {
    // end finished events
    for (let i = this.active.length - 1; i >= 0; i--) {
      const e = this.active[i];
      if (time >= e.end) { e.dispose(); this.active.splice(i, 1); this.onEnd?.(e); }
    }
    // reports on the star chart every few minutes
    if (time > this.nextAnnounce && !this.active.some((e) => e.announced)) {
      const p = this.planets[Math.floor(Math.random() * this.planets.length)];
      // about two in five reports are of something out in space
      const space = Math.random() < 0.4;
      const kinds = EVENT_KINDS.filter((k) => (EVENTS[k].scope === 'space') === space && this.possible(k, p) && !this.active.some((e) => e.kind === k));
      // this star's own signature comes up about half the time, when it's a report from space
      const signature = space && Math.random() < 0.5 ? kinds.find((k) => EVENTS[k].star) : undefined;
      const e = kinds.length ? this.start(signature ?? kinds[Math.floor(Math.random() * kinds.length)], p, time, true) : null;
      // if nothing could start (no suitable spot), try again shortly rather than waiting another 5–10 minutes
      this.nextAnnounce = time + (e ? 480 + Math.random() * 420 : 20);
    }
    // surprises while exploring: something just starts happening nearby
    if (here?.playerDir && time > this.nextLocal) {
      this.nextLocal = time + 90 + Math.random() * 90;
      const p = here.planet;
      const busy = this.active.some((e) => e.planet === p && !e.announced);
      if (!busy && Math.random() < 0.4) {
        const night = p.sunElevation(here.playerDir) < -0.15;
        const kinds = EVENT_KINDS.filter((k) => this.possible(k, p) && (EVENTS[k].scope === 'ground' || (k === 'meteors' && night)) && (!EVENTS[k].night || night) && (!EVENTS[k].day || !night));
        if (kinds.length) this.start(kinds[Math.floor(Math.random() * kinds.length)], p, time, false, here.playerDir);
      }
    }
    // surprises out in space: something drifts across your path (every minute or two, about half the time)
    if (travel && time > this.nextSpace) {
      this.nextSpace = time + 80 + Math.random() * 70;
      const busy = this.active.some((e) => e.info.scope === 'space' && !e.announced);
      if (!busy && Math.random() < 0.55) {
        const side = new THREE.Vector3(Math.random() - 0.5, (Math.random() - 0.5) * 0.4, Math.random() - 0.5).projectOnPlane(travel.dir).normalize();
        // ahead and off to one side, far enough off (however fast you're going) to grow into being and be spotted before you reach it
        const at = travel.pos.clone().addScaledVector(travel.dir, Math.max(2500, travel.speed * (12 + Math.random() * 8))).addScaledVector(side, 300 + Math.random() * 450);
        // not inside the sun, nor a planet
        const clear = at.length() > 3500 && this.planets.every((p) => p.group.position.distanceTo(at) > p.R * 3);
        const kinds = SPACE_KINDS.filter((k) => !EVENTS[k].where && k !== 'lanterns' && (!EVENTS[k].star || EVENTS[k].star === STAR.id) && !this.active.some((e) => e.kind === k));
        if (clear && kinds.length) {
          const near = this.planets.reduce((a, b) => (a.group.position.distanceTo(at) < b.group.position.distanceTo(at) ? a : b));
          this.start(kinds[Math.floor(Math.random() * kinds.length)], near, time, false, at);
        }
      }
    }
    for (const e of this.active) {
      const cam = e.info.scope !== 'space' && here && here.planet === e.planet ? here.cam : { world: camWorld, local: null, up: UP, night: false };
      e.tick(dt, time, cam);
    }
  }

  /**
   * Planet events showing in a photo taken now: from that planet or from anywhere else, if it's in frame and near enough.
   * `cams` gives the camera relative to each event's planet.
   */
  seen(camera: THREE.Camera, cams: (p: Planet) => CamInfo): RareEvent[] {
    return this.active.filter((e) => e.info.scope !== 'space' && e.seen(camera, cams(e.planet)));
  }

  /** Big solid things out in space the ship can't fly through (world-space spheres). */
  solids(): { c: THREE.Vector3; r: number }[] {
    return this.active.flatMap((e) => e.solids());
  }

  /** Space events showing in a photo taken now (from anywhere). */
  seenSpace(camera: THREE.Camera, cam: CamInfo): RareEvent[] {
    return this.active.filter((e) => e.info.scope === 'space' && e.seen(camera, cam));
  }
}
