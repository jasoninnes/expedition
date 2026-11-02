import * as THREE from 'three';
import { Rng, planetName, starName } from '../core/rng';
import { Planet } from './planet';
import { PLANET_TYPES, type PlanetType } from './planetTypes';
import { PlanetContent } from './planetContent';
import type { Special } from './creatures';
import { Station } from './station';
import { Sky } from './sky';
import { PlanetFeatures } from './features';
import { LANDMARK_KINDS, pickLandmarks, type LandmarkKind } from './landmarks';

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

/** The original kinds of world besides the garden. Older generators shuffle exactly this list, so it mustn't change or their seeds would too. */
const CLASSIC: PlanetType['id'][] = ['dune', 'glacia', 'ember', 'mycel', 'aqua', 'prism', 'rad', 'spooky'];

/** Gated worlds tend to sit further out. (Each world draws its place once: a sort that draws random numbers as it goes depends on the browser's sort.) */
function gatedOutward(types: PlanetType['id'][], rng: Rng) {
  const place = new Map(types.map((t) => [t, (PLANET_TYPES[t].requirement ? 1 : 0) + rng.range(-0.6, 0.6)]));
  return types.sort((a, b) => place.get(a)! - place.get(b)!);
}

/**
 * Which kinds of world a system has, inner to outer. The station orbits the second one.
 * Generator version 1 (older saves) made a garden world plus 6 others; version 2 a garden world plus 2–4 others.
 * Version 3 starts you with a garden world, one more you can visit without a suit and one that needs a suit (plus up to two
 * more of anything), so a first system can always be finished. After that, any 3–5 worlds: nothing's promised to be easy.
 */
function pickTypes(rng: Rng, version: number, number: number): PlanetType['id'][] {
  if (version >= 3 && number > 1) return gatedOutward(rng.shuffle<PlanetType['id']>(['verdant', ...CLASSIC]).slice(0, rng.int(3, 5)), rng);
  const others = rng.shuffle([...CLASSIC]);
  let types: PlanetType['id'][];
  if (version >= 3) {
    const open = others.find((t) => !PLANET_TYPES[t].requirement)!;
    const gated = others.find((t) => PLANET_TYPES[t].requirement)!;
    types = [open, gated, ...others.filter((t) => t !== open && t !== gated).slice(0, rng.int(0, 2))];
    gatedOutward(types, rng);
  } else {
    types = others.slice(0, version >= 2 ? rng.int(2, 4) : 6);
    // (older seeds were made like this, so it stays)
    types.sort((a, b) => (PLANET_TYPES[a].requirement ? 1 : 0) - (PLANET_TYPES[b].requirement ? 1 : 0) + rng.range(-0.6, 0.6));
  }
  types.splice(1, 0, 'verdant');
  return types;
}

/** The current generator version (saved with each expedition, so older saves keep the systems they had). */
export const SYSTEM_VERSION = 3;

/** The whole generated solar system. */
export class SolarSystem {
  readonly planets: Planet[] = [];
  readonly contents: PlanetContent[] = [];
  station!: Station;
  sky!: Sky;
  readonly sunLight: THREE.PointLight;
  readonly ambient: THREE.AmbientLight;
  readonly rng: Rng;

  /** @param number which system this is on your journey (1 is where you start) */
  constructor(readonly seed: string, readonly scene: THREE.Scene, readonly version = SYSTEM_VERSION, readonly number = 1) {
    this.rng = new Rng('system:' + seed);
    this.sunLight = new THREE.PointLight('#fff4e0', 3.2, 0, 0);
    this.ambient = new THREE.AmbientLight('#b8c4ff', 0.55);
    scene.add(this.sunLight, this.ambient);
  }

  async build(onProgress: (f: number, label: string) => void) {
    const rng = this.rng;
    this.sky = new Sky(this.scene, rng.fork('sky'));
    const types = pickTypes(rng, this.version, this.number);

    const ungated = types.filter((t) => t !== 'verdant' && !PLANET_TYPES[t].requirement);
    const specials = new Map<string, Special>();
    specials.set('verdant', 'nocturnal');
    ungated.forEach((t, i) => specials.set(t, (['uv', 'bait', 'nocturnal'] as Special[])[i % 3]));
    let k = ungated.length;
    types.forEach((t) => { if (!specials.has(t)) specials.set(t, (['uv', 'bait', 'nocturnal'] as Special[])[(k++ + 1) % 3]); });

    // only ~60% of landmark kinds exist in any one system, so every seed holds surprises
    const enabled = new Set<LandmarkKind>(rng.shuffle([...LANDMARK_KINDS]).slice(0, Math.ceil(LANDMARK_KINDS.length * 0.6)));
    enabled.add('haunted'); // the spooky world always gets its haunted house
    const usedKinds = new Map<LandmarkKind, number>();
    const usedNames = new Set<string>();
    for (let i = 0; i < types.length; i++) {
      const type = PLANET_TYPES[types[i]];
      const pr = rng.fork('planet' + i);
      let name = planetName(pr);
      while (usedNames.has(name)) name = planetName(pr);
      usedNames.add(name);
      const radius = 5600 + i * 3800 + pr.range(-400, 400);
      const period = 2400 * Math.pow(radius / 10000, 1.5);
      onProgress(i / types.length, `Shaping ${name}…`);
      await nextFrame();
      const planet = new Planet(i, name, type, { radius, angle0: pr.range(0, Math.PI * 2), angVel: (Math.PI * 2) / period }, pr);
      planet.build();
      this.scene.add(planet.group);
      this.planets.push(planet);
      planet.update(0);
      onProgress((i + 0.5) / types.length, `Populating ${name}…`);
      await nextFrame();
      const tier = type.id === 'verdant' ? 1 : type.requirement ? 2 : 1.35;
      const fr = pr.fork('features');
      planet.features = new PlanetFeatures(planet, fr, {
        rings: fr.chance(0.3),
        moon: fr.chance(0.4),
        aurora: type.polarCaps && fr.chance(0.6),
      });
      const kinds = pickLandmarks(type.id, enabled, pr.fork('lmkinds'), 3, usedKinds);
      this.contents.push(new PlanetContent(planet, pr.fork('content'), specials.get(type.id)!, tier, kinds));
    }
    this.station = new Station(this.planets[1]);
    this.scene.add(this.station.group);
    this.update(0, 0);
    onProgress(1, 'Ready!');
  }

  get home() { return this.planets[1]; }

  /** (From its own stream of numbers, so naming stars doesn't disturb what any seed generates.) */
  get starName() { return starName(new Rng('star:' + this.seed)); }

  /** Which planet types a seed produces, without building anything (must mirror the start of build()). */
  static planTypes(seed: string, version = SYSTEM_VERSION, number = 1): PlanetType['id'][] {
    const rng = new Rng('system:' + seed);
    rng.fork('sky');
    return pickTypes(rng, version, number);
  }

  update(time: number, dt: number) {
    for (const p of this.planets) p.update(time);
    this.station.update(time, dt);
  }
}
