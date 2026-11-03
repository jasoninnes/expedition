import * as THREE from 'three';
import type { Subject } from './subject';
import type { Progress } from './progress';
import type { Planet } from '../world/planet';
import { clamp, hashString } from '../core/rng';
import { BALANCE } from './balance';
import { STAR } from '../world/stars';

export interface SceneryHit {
  id: string;
  name: string;
  label: string;
  value: number;
  isNew: boolean;
}

export interface ShotEval {
  scenery: SceneryHit[];
  primary: Subject | null;
  quality: number;
  stars: number;
  value: number;
  tags: string[];
  isNew: boolean;
  extras: number;
  /** Every subject id in frame (for requests and pinned clues). */
  subjects: string[];
  /** The photo's name when there's no subject to name it after: a pet portrait, the ship's interior, a starscape. */
  title: string | null;
  /** Is this a shot of the outside? (Aboard, that means windows fill most of the frame.) */
  outside: boolean;
  /** How the shot was composed, for requests: 'closeup', 'wide', 'bg-mountains', 'window', 'crescent-2'… */
  facts: string[];
}

/** A photo's sale value after the economy multiplier (see balance.ts). */
const pay = (v: number) => Math.max(0, Math.round(v * BALANCE.photoReward));

const STAR_MULT = [0, 1, 1.6, 2.5];
const _c = new THREE.Vector3();
const _ndc = new THREE.Vector3();
const _l = new THREE.Vector3();
const _d = new THREE.Vector3();

/** World-space spheres that block the view (the ship), and the window check when shooting from aboard; set per evaluation. */
let blockers: { c: THREE.Vector3; r: number }[] = [];
let sight: SceneryContext['sight'] = undefined;

function occluded(planet: Planet, from: THREE.Vector3, to: THREE.Vector3): boolean {
  if (sight && !sight(to)) return true;
  // segment vs blocker spheres
  const seg = to.clone().sub(from);
  const len = seg.length();
  seg.divideScalar(len);
  for (const b of blockers) {
    const t = THREE.MathUtils.clamp(b.c.clone().sub(from).dot(seg), 0, len);
    if (from.clone().addScaledVector(seg, t).distanceTo(b.c) < b.r && b.c.distanceTo(to) > b.r * 1.5) return true;
  }
  return terrainBlocks(planet, planet.group.worldToLocal(from.clone()), planet.group.worldToLocal(to.clone()));
}

/** Is the line between two planet-local points blocked by the ground? Walks all of it that's low enough to hit a hill, every metre and a half. */
function terrainBlocks(planet: Planet, a: THREE.Vector3, b: THREE.Vector3): boolean {
  const len = _d.copy(b).sub(a).length();
  if (len < 1e-3) return false;
  _d.divideScalar(len);
  // only the stretch inside the sphere that holds every mountain can be blocked (a sky target is far beyond it)
  const top = planet.R + planet.maxHeight + 0.5;
  const ad = a.dot(_d);
  const disc = ad * ad - (a.lengthSq() - top * top);
  if (disc <= 0) return false;
  const t0 = Math.max(0, -ad - Math.sqrt(disc));
  const t1 = Math.min(len, -ad + Math.sqrt(disc));
  if (t1 <= t0) return false;
  const n = clamp(Math.ceil((t1 - t0) / 1.5), 12, 320);
  for (let i = 1; i < n; i++) {
    _l.copy(a).addScaledVector(_d, t0 + ((t1 - t0) * i) / n);
    const r = _l.length();
    if (r < planet.R + planet.heightAt(_l.divideScalar(r)) - 0.6) return true;
  }
  return false;
}

/** Can the camera at `from` see the world point `to`? (Ground, the parked ship, and — aboard — the cabin.) For rare events' own checks. */
export function clearLine(planet: Planet, from: THREE.Vector3, to: THREE.Vector3, ctx: Pick<SceneryContext, 'blockers' | 'sight'>): boolean {
  blockers = ctx.blockers;
  sight = ctx.sight;
  return !occluded(planet, from, to);
}

/**
 * Is more than half the frame window? Sampled on a grid of rays, stopping as soon as the answer is certain.
 * With `was`, the last look said yes, so it takes a bit less to stay yes: a tiny nudge at the 50% mark can't flip the shot.
 */
function mostlyWindow(camera: THREE.PerspectiveCamera, camPos: THREE.Vector3, sees: (world: THREE.Vector3) => boolean, was: boolean): boolean {
  const N = 24;
  const need = was ? 11 : 13;
  let out = 0, wall = 0;
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 4; j++) {
      _p.set((i + 0.5) / 3 - 1, (j + 0.5) / 2 - 1, 0.5).unproject(camera).sub(camPos).setLength(40).add(camPos);
      if (sees(_p)) out++;
      else wall++;
      if (out >= need) return true;
      if (wall > N - need) return false;
    }
  }
  return false;
}

/** Following a line of sight on past a subject: what does it end up on? (Mountains being high ground, or a good big rise some way off.) */
function lineEndsOn(planet: Planet, from: THREE.Vector3, through: THREE.Vector3, ground: number): 'sky' | 'sea' | 'mountains' | 'land' {
  const dir = through.clone().sub(from).normalize();
  const top = planet.R + planet.maxHeight + 0.5;
  const ad = through.dot(dir);
  const disc = ad * ad - (through.lengthSq() - top * top);
  const end = disc > 0 ? -ad + Math.sqrt(disc) : 0;
  const p = new THREE.Vector3();
  for (let t = 1; t < end; t += Math.max(1.5, t * 0.03)) {
    p.copy(through).addScaledVector(dir, t);
    const rad = p.length();
    p.divideScalar(rad);
    const g = planet.groundRadius(p);
    if (rad >= g) continue;
    if (planet.isLiquidAt(p)) return 'sea';
    const biome = planet.biomeAt(p.x, p.y, p.z, planet.heightAt(p));
    return biome === 'high' || biome === 'peak' || (t > 15 && g - ground > 12) ? 'mountains' : 'land';
  }
  return 'sky';
}

/** What's behind a subject, seen from the camera: along the line through its middle, and the one just above its head. */
function backgroundOf(planet: Planet, camPos: THREE.Vector3, c: THREE.Vector3, r: number): string[] {
  const cam = planet.group.worldToLocal(camPos.clone());
  const s = planet.group.worldToLocal(c.clone());
  const up = s.clone().normalize();
  const ground = planet.groundRadius(up);
  const past = s.clone().addScaledVector(s.clone().sub(cam).normalize(), r * 1.5 + 0.5);
  const mid = lineEndsOn(planet, cam, past, ground);
  const above = lineEndsOn(planet, cam, past.clone().addScaledVector(up, r * 1.3), ground);
  const out: string[] = [];
  if (mid === 'mountains' || above === 'mountains') out.push('bg-mountains');
  if (mid === 'sea' || above === 'sea') out.push('bg-sea');
  // against the sky means all of it: the line through its middle gets clean away
  if (mid === 'sky') out.push(planet.sunElevation(cam.clone().normalize()) < -0.2 ? 'bg-stars' : 'bg-sky');
  return out;
}

/** How well a sphere is framed: 0–1 (size, centring), or null if it's out of frame or too small to count. */
function framing(camera: THREE.PerspectiveCamera, camPos: THREE.Vector3, tanHalf: number, c: THREE.Vector3, r: number): { q: number; size: number } | null {
  const dist = c.distanceTo(camPos);
  _ndc.copy(c).project(camera);
  if (_ndc.z > 1 || Math.abs(_ndc.x) > 1 || Math.abs(_ndc.y) > 1) return null;
  const size = r / (dist * tanHalf);
  if (size < 0.03) return null;
  const sizeScore = size < 0.28 ? size / 0.28 : size <= 0.85 ? 1 : Math.max(0.45, 1 - (size - 0.85) * 0.8);
  const off = Math.hypot(_ndc.x * camera.aspect, _ndc.y) / camera.aspect;
  return { q: sizeScore * (1 - clamp(off, 0, 1) * 0.5), size };
}

/** Score what the camera currently sees. Cheap enough to run every few frames for the live viewfinder. */
export function evaluateShot(camera: THREE.PerspectiveCamera, subjects: Subject[], uvOn: boolean, progress: Progress, planet: Planet | null, scene: SceneryContext): ShotEval {
  blockers = scene.blockers;
  sight = scene.sight;
  const camPos = camera.getWorldPosition(new THREE.Vector3());
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  // aboard, it's a shot of the outside only when windows fill most of the frame; otherwise it's of the cabin
  const outside = !scene.sight || mostlyWindow(camera, camPos, scene.sight, !!scene.wasOutside);
  const facts: string[] = [];
  if (scene.sight && outside) facts.push('window');
  if (uvOn) facts.push('uv');
  const scenery = !outside ? [] : [
    // views of a planet's sky are from its surface (or low over it); further out, it's space sights
    ...(planet && camera.getWorldPosition(_c).distanceTo(planet.group.position) < planet.R * 1.5 ? evaluateScenery(camera, planet, progress, scene) : []),
    ...evaluateSpace(camera, progress, scene, facts),
    ...eventHits(progress, scene),
  ];
  const sceneryValue = scenery.reduce((a, h) => a + h.value, 0);
  const sceneryTags = scenery.map((h) => h.label + (h.isNew ? ' NEW!' : ''));
  type Cand = { s: Subject; q: number; size: number };
  const cands: Cand[] = [];
  for (const s of planet && outside ? subjects : []) {
    if (!s.photographable(uvOn)) continue;
    s.worldCenter(_c);
    if (_c.distanceTo(camPos) > (s.kind === 'landmark' ? 900 : 220)) continue;
    const f = framing(camera, camPos, tanHalf, _c, s.radius);
    if (!f || occluded(planet!, camPos, _c)) continue;
    let facing = 1;
    if (s.facing) facing = 0.6 + 0.4 * clamp((s.facing(camPos) + 0.2) / 0.9, 0, 1);
    cands.push({ s, q: f.q * facing, size: f.size });
  }
  if (!cands.length) {
    const base = { scenery, primary: null, extras: 0, subjects: [], isNew: scenery.some((h) => h.isNew), outside, facts };
    // your pets, aboard: a portrait under their own names (not a sighting of their species)
    const pets = (scene.pets ?? []).flatMap((p) => {
      const f = framing(camera, camPos, tanHalf, p.c, p.r);
      return f ? [{ name: p.name, q: f.q }] : [];
    }).sort((a, b) => b.q - a.q);
    if (pets.length) {
      const q = pets[0].q;
      const stars = q > 0.7 ? 3 : q > 0.4 ? 2 : 1;
      facts.push('pet');
      if (pets.length >= 3) facts.push('pets');
      const title = pets.length === 1 ? pets[0].name : pets.length === 2 ? `${pets[0].name} & ${pets[1].name}` : `${pets[0].name} & friends`;
      return { ...base, quality: q, stars, value: pay(Math.round(10 * STAR_MULT[stars]) + sceneryValue), tags: ['💖 Pet portrait', ...sceneryTags], title: `❤️ ${title}` };
    }
    // (seen already: worth nothing more, so say why. A sunset where it's no catalog view isn't a repeat of anything.)
    const repeat = scenery.every((h) => progress.known(h.id));
    if (scenery.length) return { ...base, quality: 0, stars: 0, value: pay(sceneryValue), tags: repeat ? [...sceneryTags, 'Duplicate'] : sceneryTags, title: null };
    const title = !outside ? 'Ship interior' : planet ? null : 'Starscape';
    return { ...base, quality: 0, stars: 0, value: pay(4), tags: [title ?? 'Scenery'], title };
  }

  // primary = best expected value
  cands.sort((a, b) => b.q * b.s.base - a.q * a.s.base);
  const best = cands[0];
  const primary = best.s;
  const stars = best.q > 0.7 ? 3 : best.q > 0.4 ? 2 : 1;
  // how it's composed: filling the frame, tiny in a big landscape, and what's behind it
  if (best.size >= 1) facts.push('closeup');
  if (best.size <= 0.12) facts.push('wide');
  facts.push(...backgroundOf(planet!, camPos, primary.worldCenter(new THREE.Vector3()), primary.radius));
  const tags: string[] = [];
  let mult = STAR_MULT[stars];
  const beh = primary.behaviorTag();
  if (beh) { tags.push(beh.label); mult *= beh.mult; }
  const sameKind = cands.filter((c) => c.s.id === primary.id).length;
  if (sameKind >= 3) { tags.push('Group shot'); mult *= 1.4; }
  const otherIds = new Set(cands.filter((c) => c.s.id !== primary.id).map((c) => c.s.id));
  const extras = Math.min(3, otherIds.size);
  if (extras) { tags.push(`+${extras} co-star${extras > 1 ? 's' : ''}`); mult *= 1 + extras * 0.15; }
  const isNew = !progress.known(primary.id);
  if (isNew) { tags.unshift('NEW!'); mult *= 2; }
  else if (stars > progress.bestStars(primary.id)) {
    // pays the difference between this shot and your best one so far (as first photos, so with the new-find bonus)
    const was = progress.bestStars(primary.id);
    tags.unshift(`Better shot! ${'★'.repeat(was)}→${'★'.repeat(stars)}`);
    mult *= 2 * (1 - STAR_MULT[was] / STAR_MULT[stars]) * BALANCE.betterShot;
  }
  else { tags.push('Duplicate'); mult *= BALANCE.duplicate; }
  tags.push(...sceneryTags);
  return {
    scenery, primary, quality: best.q, stars, value: pay(Math.round(primary.base * mult) + sceneryValue), tags,
    isNew: isNew || scenery.some((h) => h.isNew), extras, subjects: [...new Set(cands.map((c) => c.s.id))], title: null, outside, facts,
  };
}

/** Grab the current frame from the WebGL canvas: a small JPEG data URL, or (with `w`) a bigger copy on a canvas. Call right after render. */
export function captureCanvas(src: HTMLCanvasElement, uv: boolean): string {
  return grab(src, uv, 320).toDataURL('image/jpeg', 0.8);
}

/** A full-size JPEG of the current frame (for postcards). Draws synchronously; encodes in the background. */
export function captureFull(src: HTMLCanvasElement, uv: boolean): Promise<Blob | null> {
  const c = grab(src, uv, Math.min(1600, src.width));
  return new Promise((resolve) => c.toBlob((b) => resolve(b), 'image/jpeg', 0.9));
}

function grab(src: HTMLCanvasElement, uv: boolean, w: number): HTMLCanvasElement {
  const h = Math.round((w * src.height) / src.width);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.drawImage(src, 0, 0, w, h);
  if (uv) {
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = '#c89bff';
    g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'source-over';
  }
  return c;
}

// ---------------------------------------------------------------- scenery

export interface SceneryContext {
  planets: Planet[];
  /** Ship centre in world space if it's landed on this planet, else null. */
  shipWorld: THREE.Vector3 | null;
  /** Spheres (world space) that block the camera's view, e.g. the ship hull. */
  blockers: { c: THREE.Vector3; r: number }[];
  /** Rare events in view right now. */
  events?: { id: string; name: string; label: string; base: number }[];
  /** Shooting from inside the ship: can the camera see this world point through a window? */
  sight?: (world: THREE.Vector3) => boolean;
  /** Your pets (world-space spheres) that are near the frame, with nothing in the cabin hiding them. */
  pets?: { name: string; c: THREE.Vector3; r: number }[];
  /** The home station (world-space sphere), for space sights. */
  station?: { c: THREE.Vector3; r: number };
  /** Did the last look at this shot count as outside? */
  wasOutside?: boolean;
}

/** Rare events in the shot (on a planet or out in space): bonus sightings, never catalog sections. */
function eventHits(progress: Progress, ctx: SceneryContext): SceneryHit[] {
  const hits: SceneryHit[] = [];
  for (const e of ctx.events ?? []) {
    if (hits.some((h) => h.id === e.id)) continue;
    const isNew = !progress.known(e.id);
    hits.push({ id: e.id, name: e.name, label: e.label, value: Math.round(e.base * (isNew ? 2 : BALANCE.repeatScenery)), isNew });
  }
  return hits;
}

// ---------------------------------------------------------------- space sights


/** The "Space sights" catalog: every planet from orbit (with its moon, and its rings, if it has them), the station, the sun… */
export function spaceCatalog(planets: Planet[]): { id: string; name: string; hint: string; base: number }[] {
  const l: { id: string; name: string; hint: string; base: number }[] = [];
  for (const p of planets) {
    l.push({ id: `SP-orbit-${p.index}`, name: `${p.name} from orbit`, hint: `See ${p.name} from space, big and round in the frame.`, base: 60 });
    if (p.features?.moon) l.push({ id: `SP-moon-${p.index}`, name: `${p.name} and ${p.features.moonName.replace(' (moon)', '')}`, hint: `A world and its little moon, together in one shot from space.`, base: 75 });
    if (p.features?.rings) l.push({ id: `SP-rings-${p.index}`, name: `The rings of ${p.name}, from space`, hint: 'From up here, the rings look completely different.', base: 75 });
  }
  l.push(
    { id: 'SP-station', name: 'Home Station from space', hint: 'Your home away from home, seen from outside.', base: 40 },
    { id: 'SP-sun', name: `${STAR.Word}, up close`, hint: `Fly as close to ${STAR.word} as you dare (not too close!).`, base: 80 },
    { id: 'SP-sunrise', name: 'Orbital sunrise', hint: 'From space, catch the sun peeking over the edge of a world.', base: 90 },
    { id: 'SP-pair', name: 'Two worlds', hint: 'Two planets in one shot, from space.', base: 70 },
    { id: 'SP-family', name: 'Family portrait', hint: `${familySize(planets) < 4 ? 'Every world in the system' : 'Four or more planets'} in one shot. You'll need to get far away…`, base: 120 },
  );
  return l;
}

/** How many worlds a family portrait needs: four, or every one of them in a smaller system. */
const familySize = (planets: Planet[]) => Math.min(4, planets.length);

/** Does a planet or the sun stand between two world points? (Skipping `except`, the body being photographed.) */
export function bodyBlocks(planets: Planet[], from: THREE.Vector3, to: THREE.Vector3, except?: Planet): boolean {
  const seg = _d.copy(to).sub(from);
  const len = seg.length();
  seg.divideScalar(len);
  const test = (c: THREE.Vector3, r: number) => {
    const t = THREE.MathUtils.clamp(_l.copy(c).sub(from).dot(seg), 0, len);
    return _l.copy(from).addScaledVector(seg, t).distanceTo(c) < r;
  };
  for (const p of planets) if (p !== except && test(p.group.position, p.R + p.maxHeight * 0.5)) return true;
  return to.lengthSq() > 1 && test(_p.set(0, 0, 0), STAR.blocks);
}

/** Space sights in frame: only out in space (well clear of every planet), and only what shows through a window. */
function evaluateSpace(camera: THREE.PerspectiveCamera, progress: Progress, ctx: SceneryContext, facts: string[]): SceneryHit[] {
  const planets = ctx.planets;
  const camPos = camera.getWorldPosition(new THREE.Vector3());
  if (!planets.every((p) => camPos.distanceTo(p.group.position) > p.R * 1.5)) return [];
  const hits: SceneryHit[] = [];
  const cat = spaceCatalog(planets);
  const add = (id: string, label: string) => {
    const e = cat.find((x) => x.id === id);
    if (!e || hits.some((h) => h.id === id)) return;
    const isNew = !progress.known(id);
    hits.push({ id, name: e.name, label, value: Math.round(e.base * (isNew ? 2 : BALANCE.repeatScenery)), isNew });
  };
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const size = (c: THREE.Vector3, r: number) => r / (c.distanceTo(camPos) * tanHalf);
  // a far-off point along the way to `c`, for the window check (the cabin only needs a direction)
  const visible = (c: THREE.Vector3, except?: Planet) => (!ctx.sight || ctx.sight(c)) && !bodyBlocks(planets, camPos, c, except);

  const inView: Planet[] = [];
  for (const p of planets) {
    const c = p.group.position;
    if (!inFrame(camera, c, 0.95) || size(c, p.R) < 0.008 || !visible(c, p)) continue;
    inView.push(p);
    const s = size(c, p.R);
    if (s >= 0.35) {
      add(`SP-orbit-${p.index}`, `🪐 ${p.name} from orbit`);
      // seen from its night side, the lit part is just a sliver
      if (_d.copy(camPos).sub(c).normalize().dot(_l.copy(c).negate().normalize()) < -0.5) facts.push(`crescent-${p.index}`);
    }
    const f = p.features;
    if (f?.moon && s >= 0.12) {
      const mw = f.moon.getWorldPosition(new THREE.Vector3());
      if (inFrame(camera, mw, 0.95) && visible(mw)) add(`SP-moon-${p.index}`, `🌙 ${p.name} & moon`);
    }
    if (f?.rings && s >= 0.2) {
      // the rings show best from above or below, not edge-on
      const normal = new THREE.Vector3(0, 1, 0).applyQuaternion(p.group.quaternion);
      if (Math.abs(_d.copy(camPos).sub(c).normalize().dot(normal)) > 0.25) add(`SP-rings-${p.index}`, '💫 Rings from space');
    }
  }
  if (inView.length >= 2 && inView.filter((p) => size(p.group.position, p.R) >= 0.03).length >= 2) add('SP-pair', '🪐 Two worlds');
  if (inView.length >= familySize(planets)) add('SP-family', '👪 Family portrait');

  // the station
  const st = ctx.station;
  if (st && inFrame(camera, st.c, 0.9) && size(st.c, st.r) >= 0.25 && visible(st.c)) add('SP-station', '🛰️ Home Station');

  // the sun: up close, and rising over the edge of a world
  const sun = _w.set(0, 0, 0);
  if (inFrame(camera, sun, 0.95)) {
    if (camPos.length() < 6500 && visible(sun)) add('SP-sun', `${STAR.icon} ${STAR.Word}, up close`);
    const toSun = camPos.clone().negate().normalize();
    for (const p of inView) {
      const toP = p.group.position.clone().sub(camPos);
      const d = toP.length();
      if (size(p.group.position, p.R) < 0.2) continue;
      // the sun sits right at the planet's edge, as seen from here
      const limb = Math.asin(Math.min(1, p.R / d));
      const a = toSun.angleTo(toP.normalize());
      if (a > limb - 0.04 && a < limb + 0.07) { add('SP-sunrise', '🌄 Orbital sunrise'); break; }
    }
  }
  return hits;
}

const sunView = (p: Planet, kind: 'sunrise' | 'sunset') => (kind === 'sunrise'
  ? { id: `${p.index}-S-sunrise`, name: `Sunrise on ${p.name}`, hint: 'Catch the sun peeking over the horizon.', base: 45 }
  : { id: `${p.index}-S-sunset`, name: `Sunset on ${p.name}`, hint: 'Catch the sun going down.', base: 45 });

/** Catalog entries for scenery shots: per-planet ones, plus global ones (keyed 'global'). */
export function sceneryCatalog(planets: Planet[]): Map<number | 'global', { id: string; name: string; hint: string; base: number }[]> {
  const out = new Map<number | 'global', { id: string; name: string; hint: string; base: number }[]>();
  for (const p of planets) {
    const l: { id: string; name: string; hint: string; base: number }[] = [];
    const f = p.features;
    if (f?.rings) l.push({ id: `${p.index}-S-rings`, name: `Rings of ${p.name}`, hint: 'Something sweeps across the sky here…', base: 60 });
    if (f?.moon) l.push({ id: `${p.index}-S-moon`, name: f.moonName, hint: 'Something orbits this world…', base: 55 });
    if (f?.aurora) l.push({ id: `${p.index}-S-aurora`, name: `Aurora over ${p.name}`, hint: 'Something dances near the poles at night…', base: 75 });
    // a world with nothing special in its sky gets one of these instead
    if (!l.length) l.push(sunView(p, hashString(p.name) % 2 ? 'sunrise' : 'sunset'));
    out.set(p.index, l);
  }
  out.set('global', [
    { id: 'S-ship', name: 'My trusty ship', hint: 'A portrait of your ship on a planet.', base: 30 },
    ...planets.map((p) => ({ id: `S-planet-${p.index}`, name: `${p.name} in the sky`, hint: `Photograph ${p.name} from the surface of another world.`, base: 40 })),
  ]);
  return out;
}

const _w = new THREE.Vector3();
const _p = new THREE.Vector3();

function inFrame(camera: THREE.PerspectiveCamera, world: THREE.Vector3, margin = 1): boolean {
  _p.copy(world).project(camera);
  return _p.z < 1 && Math.abs(_p.x) < margin && Math.abs(_p.y) < margin;
}

/** Things in the sky (and your ship) that earn bonus rewards. */
function evaluateScenery(camera: THREE.PerspectiveCamera, planet: Planet, progress: Progress, ctx: SceneryContext): SceneryHit[] {
  const hits: SceneryHit[] = [];
  const cat = sceneryCatalog([planet]).get(planet.index)!;
  const globals = sceneryCatalog(ctx.planets).get('global')!;
  const add = (id: string, label: string, list = cat) => {
    const e = list.find((x) => x.id === id);
    if (!e) return;
    const isNew = !progress.known(id);
    hits.push({ id, name: e.name, label, value: Math.round(e.base * (isNew ? 2 : BALANCE.repeatScenery)), isNew });
  };
  const camPos = camera.getWorldPosition(new THREE.Vector3());
  const camLocal = planet.group.worldToLocal(camPos.clone());
  const up = camLocal.clone().normalize();
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const upWorld = up.clone().applyQuaternion(planet.group.quaternion);

  // sunrise / sunset: the sun is in frame, low on the horizon and not behind a hill
  const toSun = camPos.clone().negate().normalize();
  const el = planet.sunElevation(up);
  if (el > -0.28 && el < 0.22 && inFrame(camera, _w.copy(camPos).addScaledVector(toSun, 3000))) {
    if (!occluded(planet, camPos, _w.copy(camPos).addScaledVector(toSun, 20000))) {
      // is the sun climbing? (the planet spins about its local Y)
      const later = up.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), planet.spinRate * 5);
      const rising = planet.sunElevation(later) > el;
      const view = sunView(planet, rising ? 'sunrise' : 'sunset');
      const label = rising ? '🌄 Sunrise' : '🌅 Sunset';
      // not a catalog view on most worlds, so it earns nothing there, but requests for a sunset shot still need to see it
      if (cat.some((x) => x.id === view.id)) add(view.id, label);
      else hits.push({ id: view.id, name: view.name, label, value: 0, isNew: false });
    }
  }

  // other planets hanging in the sky
  for (const o of ctx.planets) {
    if (o === planet) continue;
    const c = o.group.position;
    const d = c.distanceTo(camPos);
    if ((o.R / d) / tanHalf < 0.04 || !inFrame(camera, c, 0.95)) continue;
    if (occluded(planet, camPos, c)) continue;
    add(`S-planet-${o.index}`, `🪐 ${o.name}`, globals);
  }

  const f = planet.features;
  if (f?.moon) {
    const mw = f.moon.getWorldPosition(new THREE.Vector3());
    if (inFrame(camera, mw, 0.95) && !occluded(planet, camPos, mw)) add(`${planet.index}-S-moon`, '🌙 Moon');
  }
  if (f?.rings) {
    const r = planet.R * 2;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const w = planet.group.localToWorld(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
      if (inFrame(camera, w, 0.9) && w.clone().sub(camPos).normalize().dot(upWorld) > 0.02 && !occluded(planet, camPos, w)) { add(`${planet.index}-S-rings`, '💫 Rings'); break; }
    }
  }
  if (f?.aurora) {
    aurora: for (let i = 0; i < 128; i++) {
      const a = (i / 64) * Math.PI * 2;
      const local = new THREE.Vector3(Math.sin(0.42) * Math.cos(a), (i < 64 ? 1 : -1) * Math.cos(0.42), Math.sin(0.42) * Math.sin(a));
      if (planet.sunElevation(local) > -0.1) continue;
      for (const h of [60, 85, 115]) {
        const w = planet.group.localToWorld(local.clone().multiplyScalar(planet.R + h));
        if (inFrame(camera, w, 0.9) && !occluded(planet, camPos, w)) { add(`${planet.index}-S-aurora`, '🌌 Aurora'); break aurora; }
      }
    }
  }
  if (ctx.shipWorld) {
    const d = ctx.shipWorld.distanceTo(camPos);
    const size = 12 / (d * tanHalf);
    if (size > 0.12 && size < 1.4 && inFrame(camera, ctx.shipWorld, 0.8) && !occluded(planet, camPos, ctx.shipWorld)) add('S-ship', '🚀 My ship', globals);
  }
  return hits;
}
