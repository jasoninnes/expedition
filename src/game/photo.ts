import * as THREE from 'three';
import type { Subject } from './subject';
import type { Progress } from './progress';
import type { Planet } from '../world/planet';
import { clamp } from '../core/rng';
import { BALANCE } from './balance';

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
}

/** A photo's sale value after the economy multiplier (see balance.ts). */
const pay = (v: number) => Math.max(0, Math.round(v * BALANCE.photoReward));

const STAR_MULT = [0, 1, 1.6, 2.5];
const _c = new THREE.Vector3();
const _ndc = new THREE.Vector3();
const _l = new THREE.Vector3();

/** World-space spheres that block the view (the ship); set per evaluation. */
let blockers: { c: THREE.Vector3; r: number }[] = [];

function occluded(planet: Planet, from: THREE.Vector3, to: THREE.Vector3): boolean {
  // segment vs blocker spheres
  const seg = to.clone().sub(from);
  const len = seg.length();
  seg.divideScalar(len);
  for (const b of blockers) {
    const t = THREE.MathUtils.clamp(b.c.clone().sub(from).dot(seg), 0, len);
    if (from.clone().addScaledVector(seg, t).distanceTo(b.c) < b.r && b.c.distanceTo(to) > b.r * 1.5) return true;
  }
  const a = planet.group.worldToLocal(from.clone());
  const b = planet.group.worldToLocal(to.clone());
  for (let i = 1; i < 12; i++) {
    _l.lerpVectors(a, b, i / 12);
    const r = _l.length();
    if (r < planet.R + planet.heightAt(_l.divideScalar(r)) - 0.6) return true;
  }
  return false;
}

/** Score what the camera currently sees. Cheap enough to run every few frames for the live viewfinder. */
export function evaluateShot(camera: THREE.PerspectiveCamera, subjects: Subject[], uvOn: boolean, progress: Progress, planet: Planet, scene: SceneryContext): ShotEval {
  blockers = scene.blockers;
  const scenery = evaluateScenery(camera, planet, progress, scene);
  const sceneryValue = scenery.reduce((a, h) => a + h.value, 0);
  const sceneryTags = scenery.map((h) => h.label + (h.isNew ? ' NEW!' : ''));
  const camPos = camera.getWorldPosition(new THREE.Vector3());
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  type Cand = { s: Subject; q: number; size: number };
  const cands: Cand[] = [];
  for (const s of subjects) {
    if (!s.photographable(uvOn)) continue;
    s.worldCenter(_c);
    const dist = _c.distanceTo(camPos);
    if (dist > (s.kind === 'landmark' ? 900 : 220)) continue;
    _ndc.copy(_c).project(camera);
    if (_ndc.z > 1 || Math.abs(_ndc.x) > 1 || Math.abs(_ndc.y) > 1) continue;
    const size = s.radius / (dist * tanHalf);
    if (size < 0.03) continue;
    if (occluded(planet, camPos, _c)) continue;
    const sizeScore = size < 0.28 ? size / 0.28 : size <= 0.85 ? 1 : Math.max(0.45, 1 - (size - 0.85) * 0.8);
    const off = Math.hypot(_ndc.x * camera.aspect, _ndc.y) / camera.aspect;
    const centering = 1 - clamp(off, 0, 1) * 0.5;
    let facing = 1;
    if (s.facing) facing = 0.6 + 0.4 * clamp((s.facing(camPos) + 0.2) / 0.9, 0, 1);
    cands.push({ s, q: sizeScore * centering * facing, size });
  }
  if (!cands.length) {
    if (scenery.length) return { scenery, primary: null, quality: 0, stars: 0, value: pay(sceneryValue), tags: sceneryTags, isNew: scenery.some((h) => h.isNew), extras: 0, subjects: [] };
    return { scenery, primary: null, quality: 0, stars: 0, value: pay(4), tags: ['Scenery'], isNew: false, extras: 0, subjects: [] };
  }

  // primary = best expected value
  cands.sort((a, b) => b.q * b.s.base - a.q * a.s.base);
  const best = cands[0];
  const primary = best.s;
  const stars = best.q > 0.7 ? 3 : best.q > 0.4 ? 2 : 1;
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
  else if (stars > progress.bestStars(primary.id)) { tags.unshift('Better shot!'); mult *= BALANCE.betterShot; }
  else { tags.push('Duplicate'); mult *= BALANCE.duplicate; }
  tags.push(...sceneryTags);
  return {
    scenery, primary, quality: best.q, stars, value: pay(Math.round(primary.base * mult) + sceneryValue), tags,
    isNew: isNew || scenery.some((h) => h.isNew), extras, subjects: [...new Set(cands.map((c) => c.s.id))],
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
}

/** Catalog entries for scenery shots: per-planet ones, plus global ones (keyed 'global'). */
export function sceneryCatalog(planets: Planet[]): Map<number | 'global', { id: string; name: string; hint: string; base: number }[]> {
  const out = new Map<number | 'global', { id: string; name: string; hint: string; base: number }[]>();
  for (const p of planets) {
    const l = [
      { id: `${p.index}-S-sunrise`, name: `Sunrise on ${p.name}`, hint: 'Catch the sun peeking over the horizon.', base: 45 },
      { id: `${p.index}-S-sunset`, name: `Sunset on ${p.name}`, hint: 'Catch the sun going down.', base: 45 },
      { id: `${p.index}-S-stars`, name: `Starry night on ${p.name}`, hint: 'Look up at the night sky.', base: 30 },
    ];
    const f = p.features;
    if (f?.rings) l.push({ id: `${p.index}-S-rings`, name: `Rings of ${p.name}`, hint: 'Something sweeps across the sky here…', base: 60 });
    if (f?.moon) l.push({ id: `${p.index}-S-moon`, name: f.moonName, hint: 'Something drifts through the sky here…', base: 55 });
    if (f?.aurora) l.push({ id: `${p.index}-S-aurora`, name: `Aurora over ${p.name}`, hint: 'Something dances near the poles at night…', base: 75 });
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
  const fwdWorld = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const upWorld = up.clone().applyQuaternion(planet.group.quaternion);

  // sunrise / sunset: the sun is in frame, low on the horizon and not behind a hill
  const toSun = camPos.clone().negate().normalize();
  const el = planet.sunElevation(up);
  if (el > -0.28 && el < 0.22 && inFrame(camera, _w.copy(camPos).addScaledVector(toSun, 3000))) {
    if (!occluded(planet, camPos, _w.copy(camPos).addScaledVector(toSun, 600))) {
      // is the sun climbing? (the planet spins about its local Y)
      const later = up.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), planet.spinRate * 5);
      const rising = planet.sunElevation(later) > el;
      add(`${planet.index}-S-${rising ? 'sunrise' : 'sunset'}`, rising ? '🌄 Sunrise' : '🌅 Sunset');
    }
  }
  // starry night: dark out and looking up
  if (el < -0.2 && fwdWorld.dot(upWorld) > 0.5) add(`${planet.index}-S-stars`, '✨ Starry night');

  // other planets hanging in the sky
  for (const o of ctx.planets) {
    if (o === planet) continue;
    const c = o.group.position;
    const d = c.distanceTo(camPos);
    if ((o.R / d) / tanHalf < 0.04 || !inFrame(camera, c, 0.95)) continue;
    if (occluded(planet, camPos, _w.copy(c).sub(camPos).setLength(800).add(camPos))) continue;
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
  for (const e of ctx.events ?? []) {
    if (hits.some((h) => h.id === e.id)) continue;
    const isNew = !progress.known(e.id);
    hits.push({ id: e.id, name: e.name, label: e.label, value: Math.round(e.base * (isNew ? 2 : BALANCE.repeatScenery)), isNew });
  }
  if (ctx.shipWorld) {
    const d = ctx.shipWorld.distanceTo(camPos);
    const size = 12 / (d * tanHalf);
    if (size > 0.12 && size < 1.4 && inFrame(camera, ctx.shipWorld, 0.8) && !occluded(planet, camPos, ctx.shipWorld)) add('S-ship', '🚀 My ship', globals);
  }
  return hits;
}
