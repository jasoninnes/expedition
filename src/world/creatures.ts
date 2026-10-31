import * as THREE from 'three';
import { toon, addOutline, blobShadow, glowTexture } from '../core/gfx';
import { Rng, cuteName, clamp, damp } from '../core/rng';
import type { Planet } from './planet';
import type { Biome } from './planetTypes';
import type { Subject } from '../game/subject';

export type Behavior = 'grazer' | 'curious' | 'skittish' | 'flyer' | 'swimmer' | 'giant';
export type Special = 'none' | 'uv' | 'bait' | 'nocturnal';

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
  ears: 'none' | 'cat' | 'bunny' | 'round' | 'antenna' | 'horns';
  tail: 'none' | 'puff' | 'long' | 'fin';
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
export function makeSpecies(planet: Planet, rng: Rng, special: Special, tier: number): Species[] {
  const list: Species[] = [];
  const waterOk = planet.hasLiquid && planet.type.water?.kind === 'water';
  const kinds: Behavior[] = ['grazer', 'curious', 'skittish', waterOk && rng.chance(0.6) ? 'swimmer' : 'flyer'];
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
  });
  if (planet.type.polarCaps) for (const s of list) if (s.behavior === 'grazer' && rng.chance(0.4)) s.biomes = ['polar', 'low'];
  if (planet.type.fauna === 'spooky') list.forEach((s, i) => spookify(s, rng.fork('spooky' + i)));
  if (planet.type.fauna === 'radiant') list.forEach((s, i) => irradiate(s, rng.fork('rad' + i)));
  return list;
}

/** Halloween restyle: grazers become walking pumpkins, curious ones ghosts, flyers bats, the rest fanged little monsters. */
function spookify(s: Species, r: Rng) {
  s.name = spookyName(r);
  s.spots = false;
  switch (s.behavior) {
    case 'grazer':
      Object.assign(s, { form: 'pumpkin', shape: 'ball', color: r.pick(['#ff9a3c', '#ffa94d', '#f5822a', '#f4efe4']), ears: 'none', tail: 'none', eyes: 2, glowEyes: '#ffd84a' });
      if (s.gait === 'hop') s.legs = 0;
      s.hint = s.hint.replace('Grazes in herds', 'Waddles about in pumpkin patches');
      break;
    case 'curious':
      Object.assign(s, { form: 'ghost', nightOwl: true, gait: 'float', legs: 0, shape: 'egg', color: '#f6f2ff', belly: '#ffffff', ears: 'none', tail: 'none', eyes: 2, eyeSize: r.range(1.2, 1.5) });
      s.hint = s.hint.replace('Friendly and curious', 'A friendly little ghost') + ' Naps by day, floats about at night.';
      break;
    case 'flyer':
      Object.assign(s, { form: 'bat', nightOwl: true, shape: 'ball', color: r.pick(['#5a4282', '#4a3570', '#634590']), belly: '#7a63a8', ears: 'cat', tail: 'none', eyes: 2, fangs: true, glowEyes: r.pick(['#ffd84a', '#ff7a7a', '#9dff7a']) });
      s.hint = 'Flaps about on leathery wings after dark.';
      break;
    case 'giant':
      Object.assign(s, { color: r.pick(['#8a6fcb', '#6fbf8a', '#5a4a8a']), eyes: 1, eyeSize: 1.35, ears: 'horns', tail: 'long', fangs: true, spots: true, gait: 'walk', legs: 2 });
      s.hint = 'A big, grumpy-looking monster. Actually a total softie.';
      break;
    default:
      Object.assign(s, { color: r.pick(SPOOKY_COLORS), eyes: r.pick([1, 3, 3, 2]), ears: r.pick(['horns', 'antenna', 'horns'] as const), fangs: true, spots: r.chance(0.5), glowEyes: r.chance(0.4) ? '#d8ff6a' : null });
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

const SHAPES: Record<Species['shape'], [number, number, number]> = {
  ball: [1, 0.95, 1], egg: [0.88, 1.15, 0.9], bean: [1, 0.8, 1.15], long: [0.78, 0.8, 1.4],
};

interface Rig {
  root: THREE.Group;
  body: THREE.Group;
  eyes: THREE.Object3D[];
  legs: THREE.Object3D[];
  wings: THREE.Object3D[];
  ears: THREE.Object3D[];
  tail: THREE.Object3D | null;
  shadow: THREE.Mesh;
  zzz: THREE.Sprite;
  hip: number;
}

let zzzTex: THREE.Texture | null = null;
function zzzTexture() {
  if (zzzTex) return zzzTex;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const g = c.getContext('2d')!;
  g.font = 'bold 40px Fredoka, sans-serif';
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#4a3a7a';
  g.lineWidth = 6;
  g.strokeText('z Z', 20, 48);
  g.fillText('z Z', 20, 48);
  zzzTex = new THREE.CanvasTexture(c);
  zzzTex.colorSpace = THREE.SRGBColorSpace;
  return zzzTex;
}

/** Build a cute creature mesh rig in unit scale (body radius ≈ 1, forward = +Z). */
function buildRig(s: Species): Rig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const glowy = s.special === 'uv' || s.special === 'nocturnal' || s.glowSpots;
  const bodyMat = s.special === 'uv'
    ? toon(s.glow, { emissive: s.glow, emissiveIntensity: 0.7, transparent: true, opacity: 0.85 })
    : s.form === 'ghost' ? toon(s.color, { transparent: true, opacity: 0.88 }) : toon(s.color);
  const [sx, sy, sz] = SHAPES[s.shape];
  const legLen = s.legs ? 0.55 : 0;
  const hip = s.gait === 'swim' ? 0 : legLen + sy * 0.95;
  body.position.y = hip;

  const sphere = new THREE.SphereGeometry(1, 20, 14);
  const bm = new THREE.Mesh(sphere, bodyMat);
  bm.scale.set(sx, sy, sz);
  addOutline(bm, 0.05);
  body.add(bm);

  // belly patch
  if (s.form !== 'pumpkin' && s.form !== 'ghost') {
    const belly = new THREE.Mesh(sphere, toon(s.special === 'uv' ? '#ffffff' : s.belly));
    belly.scale.set(sx * 0.7, sy * 0.6, sz * 0.5);
    belly.position.set(0, -sy * 0.25, sz * 0.55);
    body.add(belly);
  }
  const wings: THREE.Object3D[] = [];
  if (s.form === 'pumpkin') {
    // ribbed lobes and a curly stem
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const lobe = new THREE.Mesh(sphere, bodyMat);
      lobe.scale.set(0.5 * sx, 0.93 * sy, 0.5 * sz);
      lobe.position.set(Math.cos(a) * 0.5 * sx, 0, Math.sin(a) * 0.5 * sz);
      lobe.rotation.y = -a;
      body.add(lobe);
    }
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.13, 0.4, 6), toon('#5a7a3a'));
    stem.position.set(0.04, sy * 0.95 + 0.1, 0);
    stem.rotation.z = -0.3;
    const leaf = new THREE.Mesh(sphere, toon('#6fa04a'));
    leaf.scale.set(0.28, 0.05, 0.16);
    leaf.position.set(-0.22, sy * 0.92 + 0.05, 0.05);
    leaf.rotation.z = 0.3;
    body.add(stem, leaf);
  } else if (s.form === 'ghost') {
    // a sheet with a wavy hem, and two little waving arms
    const skirt = new THREE.CylinderGeometry(sx * 0.99, sx * 1.15, 1.2, 24, 4, true);
    const pos = skirt.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) < -0.59) pos.setY(i, pos.getY(i) + Math.sin(Math.atan2(pos.getZ(i), pos.getX(i)) * 6) * 0.14);
    }
    skirt.computeVertexNormals();
    const sk = new THREE.Mesh(skirt, toon(s.color, { transparent: true, opacity: 0.88, side: THREE.DoubleSide }));
    sk.position.y = -0.6;
    body.add(sk);
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * sx * 0.9, -0.15, 0.1);
      const arm = new THREE.Mesh(sphere, bodyMat);
      arm.scale.set(0.3, 0.16, 0.18);
      arm.position.x = side * 0.22;
      pivot.add(arm);
      body.add(pivot);
      wings.push(pivot);
    }
  }

  if (s.spots) {
    const spotMat = glowy ? toon(s.glow, { emissive: s.glow, emissiveIntensity: 1 }) : toon(s.accent);
    for (let i = 0; i < 5; i++) {
      const a = i * 2.1 + 0.5;
      const d = new THREE.Vector3(Math.cos(a) * 0.8, 0.45 + (i % 2) * 0.25, Math.sin(a) * 0.8 - 0.2).normalize();
      const sp = new THREE.Mesh(sphere, spotMat);
      sp.position.set(d.x * sx * 0.97, d.y * sy * 0.97, d.z * sz * 0.97);
      sp.scale.setScalar(0.16);
      sp.lookAt(sp.position.clone().multiplyScalar(2));
      sp.scale.z = 0.05;
      body.add(sp);
    }
  }

  // face
  const eyes: THREE.Object3D[] = [];
  const eyeMat = toon('#2a2140');
  const glowEyeMat = s.glowEyes ? toon(s.glowEyes, { emissive: s.glowEyes, emissiveIntensity: 1 }) : null;
  const shineMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const es = 0.2 * s.eyeSize;
  const xs = s.eyes === 1 ? [0] : s.eyes === 3 ? [-0.36, 0, 0.36] : [-0.33, 0.33];
  const faceOut = s.form === 'pumpkin' ? 1.02 : 0.96;
  for (const ex of xs) {
    const ey = s.eyes === 3 && ex === 0 ? 0.38 : 0.12;
    const dir = new THREE.Vector3(ex, ey, 0.9).normalize();
    const eye = new THREE.Group();
    eye.position.set(dir.x * sx * faceOut, dir.y * sy * faceOut, dir.z * sz * faceOut);
    if (s.form === 'pumpkin') {
      // carved triangle eyes
      const tri = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 3), glowEyeMat!);
      tri.scale.set(es * 1.1, 0.05, es * 1.2);
      tri.rotation.x = -Math.PI / 2;
      eye.add(tri);
      eye.lookAt(eye.position.clone().multiplyScalar(2));
      body.add(eye);
      eyes.push(eye);
      continue;
    }
    const ball = new THREE.Mesh(sphere, glowEyeMat ?? eyeMat);
    ball.scale.set(es * (s.eyes === 1 ? 1.5 : 1), es * 1.2 * (s.eyes === 1 ? 1.5 : 1), es * 0.5);
    eye.add(ball);
    if (glowEyeMat) {
      eye.lookAt(eye.position.clone().multiplyScalar(2));
      body.add(eye);
      eyes.push(eye);
      continue;
    }
    const shine = new THREE.Mesh(sphere, shineMat);
    shine.scale.setScalar(es * 0.35);
    shine.position.set(-es * 0.3, es * 0.45, es * 0.4);
    eye.add(shine);
    const shine2 = new THREE.Mesh(sphere, shineMat);
    shine2.scale.setScalar(es * 0.16);
    shine2.position.set(es * 0.3, -es * 0.3, es * 0.4);
    eye.add(shine2);
    eye.lookAt(eye.position.clone().multiplyScalar(2));
    body.add(eye);
    eyes.push(eye);
  }
  const blushMat = toon('#ff9ab8', { transparent: true, opacity: 0.8 });
  for (const bx of s.form === 'pumpkin' || s.form === 'bat' ? [] : [-0.55, 0.55]) {
    const dir = new THREE.Vector3(bx, -0.12, 0.8).normalize();
    const b = new THREE.Mesh(sphere, blushMat);
    b.position.set(dir.x * sx * 0.97, dir.y * sy * 0.97, dir.z * sz * 0.97);
    b.scale.set(0.15, 0.08, 0.04);
    b.lookAt(b.position.clone().multiplyScalar(2));
    body.add(b);
  }
  const md = new THREE.Vector3(0, -0.1, 1).normalize();
  if (s.form === 'pumpkin') {
    // big glowing jack-o'-lantern grin with two square teeth
    const grin = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.06, 4, 14, Math.PI), glowEyeMat!);
    grin.position.set(0, -0.08 * sy, sz * 1.0);
    grin.rotation.z = Math.PI;
    grin.scale.set(1, 0.7, 0.4);
    body.add(grin);
    for (const tx of [-0.1, 0.12]) {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.06), bodyMat);
      tooth.position.set(tx, -0.08 * sy - 0.2, sz * 1.0);
      body.add(tooth);
    }
  } else if (s.form === 'ghost') {
    // a little "oo!" mouth
    const o = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.025, 6, 12), eyeMat);
    o.position.set(0, md.y * sy * 1.6, Math.sqrt(1 - (md.y * 1.6) ** 2) * sz * 0.99);
    body.add(o);
  } else {
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(s.fangs ? 0.11 : 0.07, 0.022, 6, 10, Math.PI), eyeMat);
    mouth.position.set(0, md.y * sy * 0.98, md.z * sz * 0.99);
    mouth.rotation.z = Math.PI;
    body.add(mouth);
    if (s.fangs) {
      const fangMat = toon('#ffffff');
      for (const fx of [-0.06, 0.06]) {
        const fang = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.1, 6), fangMat);
        fang.rotation.x = Math.PI;
        fang.position.set(fx, md.y * sy * 0.98 - 0.04, md.z * sz * 0.99 - 0.01);
        body.add(fang);
      }
    }
  }

  // ears / head decorations
  const ears: THREE.Object3D[] = [];
  const accentMat = glowy ? toon(s.glow, { emissive: s.glow, emissiveIntensity: 1 }) : toon(s.accent);
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * sx * 0.45, sy * 0.82, sz * 0.05);
    let m: THREE.Mesh | null = null;
    switch (s.ears) {
      case 'cat':
        m = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.4, 8), bodyMat);
        m.position.y = 0.15;
        pivot.rotation.z = -side * 0.35;
        break;
      case 'bunny':
        m = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.7, 4, 8), bodyMat);
        m.position.y = 0.45;
        pivot.rotation.z = -side * 0.25;
        break;
      case 'round':
        m = new THREE.Mesh(sphere, bodyMat);
        m.scale.set(0.28, 0.28, 0.1);
        m.position.y = 0.12;
        break;
      case 'antenna': {
        const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.6, 5), toon('#2a2140'));
        stalk.position.y = 0.3;
        pivot.add(stalk);
        m = new THREE.Mesh(sphere, accentMat);
        m.scale.setScalar(0.11);
        m.position.y = 0.62;
        pivot.rotation.z = -side * 0.3;
        break;
      }
      case 'horns':
        m = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.35, 6), toon('#fff4d6'));
        m.position.y = 0.12;
        pivot.rotation.z = -side * 0.5;
        break;
    }
    if (m) { pivot.add(m); body.add(pivot); ears.push(pivot); }
  }

  // tail
  let tail: THREE.Object3D | null = null;
  if (s.tail !== 'none') {
    tail = new THREE.Group();
    tail.position.set(0, -sy * 0.1, -sz * 0.92);
    let m: THREE.Mesh;
    if (s.tail === 'puff') {
      m = new THREE.Mesh(sphere, toon(s.belly));
      m.scale.setScalar(0.3);
    } else if (s.tail === 'long') {
      m = new THREE.Mesh(new THREE.ConeGeometry(0.15, 1.0, 8), bodyMat);
      m.rotation.x = -Math.PI / 2 - 0.4;
      m.position.set(0, 0.2, -0.45);
    } else {
      m = new THREE.Mesh(sphere, accentMat);
      m.scale.set(0.6, 0.05, 0.4);
      m.position.z = -0.25;
    }
    tail.add(m);
    body.add(tail);
  }

  if (s.wings && s.form === 'bat') {
    // scalloped bat wings
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.15);
    shape.lineTo(0.6, 0.5);
    shape.lineTo(1.55, 0.35);
    shape.quadraticCurveTo(1.3, 0.05, 1.45, -0.25);
    shape.quadraticCurveTo(1.15, -0.05, 0.95, -0.3);
    shape.quadraticCurveTo(0.75, -0.05, 0.5, -0.25);
    shape.quadraticCurveTo(0.3, -0.05, 0, -0.1);
    const wg = new THREE.ShapeGeometry(shape, 6);
    wg.rotateX(-Math.PI / 2);
    const wm = toon(s.color, { side: THREE.DoubleSide });
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * sx * 0.7, sy * 0.2, 0);
      const w = new THREE.Mesh(wg, wm);
      w.scale.set(side, 1, 1);
      pivot.add(w);
      body.add(pivot);
      wings.push(pivot);
    }
  } else if (s.wings) {
    const wm = toon(s.accent, { transparent: true, opacity: 0.9 });
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * sx * 0.8, sy * 0.25, 0);
      const w = new THREE.Mesh(sphere, wm);
      w.scale.set(0.8, 0.06, 0.5);
      w.position.x = side * 0.75;
      pivot.add(w);
      body.add(pivot);
      wings.push(pivot);
    }
  }
  if (s.gait === 'swim') {
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(sphere, accentMat);
      fin.scale.set(0.45, 0.05, 0.25);
      fin.position.set(side * sx * 0.95, -sy * 0.2, sz * 0.1);
      fin.rotation.z = side * 0.4;
      body.add(fin);
      wings.push(fin);
    }
  }

  const legs: THREE.Object3D[] = [];
  if (s.legs) {
    const legMat = toon(s.color);
    const zs = s.legs === 2 ? [0] : s.legs === 4 ? [-0.45, 0.45] : [-0.55, 0, 0.55];
    for (const lz of zs) {
      for (const side of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(side * sx * 0.45, legLen, lz * sz);
        const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, legLen, 3, 8), legMat);
        leg.position.y = -legLen / 2;
        pivot.add(leg);
        root.add(pivot);
        legs.push(pivot);
      }
    }
  }

  const shadow = blobShadow(Math.max(sx, sz) * 1.3);
  shadow.position.y = 0.05;
  root.add(shadow);

  const zzz = new THREE.Sprite(new THREE.SpriteMaterial({ map: zzzTexture(), transparent: true, depthWrite: false }));
  zzz.scale.set(1.2, 0.6, 1);
  zzz.position.set(0.6, hip + sy * 1.4, 0);
  zzz.visible = false;
  root.add(zzz);

  root.scale.setScalar(s.size);
  return { root, body, eyes, legs, wings, ears, tail, shadow, zzz, hip };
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
  chirp: (pitch: number, worldPos: THREE.Vector3) => void;
}

type State = 'idle' | 'wander' | 'flee' | 'approach' | 'play' | 'sleep' | 'eat' | 'hidden' | 'breach' | 'goHome';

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
  home: THREE.Vector3;
  state: State = 'idle';
  private timer = 0;
  private target = new THREE.Vector3();
  private phase = Math.random() * 10;
  private blinkT = Math.random() * 3;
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

  constructor(readonly species: Species, home: THREE.Vector3, rng: Rng) {
    this.rig = buildRig(species);
    this.home = home.clone();
    this.dir = home.clone();
    const t = new THREE.Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1));
    this.heading = t.sub(this.dir.clone().multiplyScalar(t.dot(this.dir))).normalize();
    this.flyAlt = species.form === 'ghost' ? rng.range(0.5, 1.4) : rng.range(9, 20);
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
  get radius() { return this.species.size * 1.3; }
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
      case 'play': return { label: 'Happy', mult: 1.3 };
    }
    if (this.species.special === 'nocturnal' && this.isNight) return { label: 'Glowing', mult: 1.3 };
    if (this.species.behavior === 'flyer' && this.alt > 4) return { label: 'In flight', mult: 1.2 };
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
          ctx.chirp(s.pitch, this.rig.root.getWorldPosition(_v2));
        }
      } else if (ctx.time > this.emergedUntil && (this.state === 'idle' || this.state === 'wander')) {
        this.state = 'goHome';
      }
    } else if (restTime && s.behavior !== 'swimmer') {
      if (nocturnal) { if (this.state !== 'hidden') { this.state = 'hidden'; } }
      else if (this.state !== 'sleep' && this.state !== 'flee') { this.state = 'sleep'; this.alt = 0; }
    } else if (this.state === 'sleep' || this.state === 'hidden') {
      this.state = 'idle';
      this.timer = 1;
    }

    // --- reactions to the player ---
    if (p && this.state !== 'hidden' && this.state !== 'sleep') {
      if (s.behavior === 'skittish' || s.behavior === 'grazer') {
        // snacking critters are brave: they only bolt if you get right up close
        const fleeR = this.state === 'eat' ? (ctx.playerSprinting ? 4 : 2.5) : s.behavior === 'skittish'
          ? (ctx.playerCrouched ? 7 : ctx.playerSprinting || ctx.playerFlying ? 26 : 16)
          : (ctx.playerSprinting || ctx.playerFlying ? 9 : 0);
        if (pDist < fleeR && this.state !== 'flee') {
          this.state = 'flee';
          this.timer = 3 + Math.random() * 2;
          ctx.chirp(s.pitch, this.rig.root.getWorldPosition(_v2));
        }
      } else if (s.behavior === 'curious' && this.state !== 'eat') {
        if (pDist < 30 && pDist > 4.5 && this.state !== 'approach' && this.state !== 'play' && Math.random() < dt * 0.8) {
          this.state = 'approach';
          ctx.chirp(s.pitch, this.rig.root.getWorldPosition(_v2));
        }
      }
    }

    // --- bait attraction for ordinary walkers ---
    if (this.state !== 'hidden' && this.state !== 'flee' && this.state !== 'eat' && s.gait !== 'swim' && s.gait !== 'float' && s.behavior !== 'giant') {
      for (const b of ctx.baits) {
        const d = b.dir.angleTo(this.dir) * planet.R;
        if (d < (s.special === 'bait' ? 60 : 28)) { this.target.copy(b.dir); this.state = 'eat'; break; }
      }
    }

    switch (this.state) {
      case 'idle':
        if (this.timer <= 0) { this.pickWander(); this.state = 'wander'; this.timer = 4 + Math.random() * 6; }
        if (p && pDist < 15 && s.behavior !== 'skittish') this.turnToward(p.clone().normalize(), dt, 2);
        break;
      case 'wander':
        speed = s.speed * 0.5;
        this.turnToward(this.target, dt, 1.5);
        if (this.dir.angleTo(this.target) * planet.R < 1.5 || this.timer <= 0) { this.state = 'idle'; this.timer = 2 + Math.random() * 5; }
        break;
      case 'flee':
        speed = s.speed * 2.2;
        if (p) {
          const away = _v2.copy(this.dir).multiplyScalar(planet.R).sub(p).add(this.dir.clone().multiplyScalar(planet.R));
          this.turnToward(away.normalize(), dt, 6);
        }
        if (this.timer <= 0) { this.state = 'idle'; this.timer = 1 + Math.random() * 3; }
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
        if (this.alt <= 0.001 && Math.random() < dt * 2.5) { this.vAlt = 4 + Math.random() * 2; if (Math.random() < 0.3) ctx.chirp(s.pitch, this.rig.root.getWorldPosition(_v2)); }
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
      if (this.nextBreach <= 0) { this.state = 'breach'; this.vAlt = 9 + Math.random() * 3; this.alt = 0.01; this.nextBreach = 10 + Math.random() * 15; }
    }
    if (this.state === 'breach') { speed = s.speed * 2; if (this.alt <= 0 && this.vAlt < 0) { this.state = 'wander'; this.pickWander(); this.timer = 6; } }

    // --- movement on the sphere ---
    this.speedNow += (speed - this.speedNow) * damp(5, dt);
    if (this.speedNow > 0.01) {
      const next = _v2.copy(this.dir).addScaledVector(this.heading, (this.speedNow * dt) / planet.R).normalize();
      const blocked = s.gait === 'swim' ? !planet.isLiquidAt(next) || planet.heightAt(next) > planet.seaLevel - 1.5 : planet.isLiquidAt(next);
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
      const want = this.state === 'sleep' ? 0 : this.flyAlt + Math.sin(ctx.time * (ghost ? 1.4 : 0.7) + this.phase) * (ghost ? 0.35 : 2) + (p && pDist < 12 && s.behavior === 'flyer' ? 8 : 0);
      this.alt += (want - this.alt) * damp(1.2, dt);
    } else if (this.state === 'breach') {
      this.vAlt -= gravity * dt;
      this.alt += this.vAlt * dt;
      if (this.alt < 0) this.alt = 0;
    } else {
      if (s.gait === 'hop' && this.speedNow > 0.3 && this.alt <= 0) this.vAlt = 3 + this.speedNow * 0.4;
      this.vAlt -= gravity * dt;
      this.alt += this.vAlt * dt;
      if (this.alt < 0) { this.alt = 0; this.vAlt = 0; }
    }

    this.animate(dt, ctx);
    this.place();
  }

  private pickWander() {
    const planet = this.species.planet;
    const rand = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(50 / planet.R);
    this.target.copy(this.home).add(rand).normalize();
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
    this.phase += dt * (2 + this.speedNow * 2.5);
    const sleeping = this.state === 'sleep';
    // breathing / squash
    const breathe = Math.sin(ctx.time * (sleeping ? 1.5 : 3) + this.phase * 0.1) * 0.03;
    let squash = 1 + breathe;
    if (s.gait === 'hop' || this.state === 'play') squash += this.vAlt > 0 ? 0.08 : -0.04;
    if (sleeping) squash *= 0.82;
    r.body.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    r.body.position.y = (sleeping ? r.hip * 0.55 : r.hip) + (s.gait === 'swim' ? -0.35 : 0);
    // bob while walking
    if (s.gait === 'walk') r.body.position.y += Math.abs(Math.sin(this.phase * 2)) * 0.06 * Math.min(1, this.speedNow);
    if (this.state === 'eat') r.body.rotation.x = 0.25 + Math.sin(ctx.time * 9) * 0.12;
    else r.body.rotation.x *= 0.9;
    if (s.gait === 'swim') r.body.rotation.x = this.state === 'breach' ? -Math.atan2(this.vAlt, 6) : Math.sin(ctx.time * 1.5 + this.phase) * 0.05;
    // legs
    r.legs.forEach((l, i) => { l.rotation.x = Math.sin(this.phase * 2 + (i % 2 ? Math.PI : 0) + Math.floor(i / 2) * 1.3) * 0.6 * Math.min(1, this.speedNow); });
    // wings / fins
    const flap = s.form === 'ghost' ? Math.sin(ctx.time * 3 + this.phase) * 0.5
      : s.gait === 'float' && !sleeping ? Math.sin(ctx.time * 14 + this.phase) * 0.7 : Math.sin(ctx.time * 3) * 0.15;
    r.wings.forEach((w, i) => { w.rotation.z = (i % 2 ? -1 : 1) * flap; });
    // ears wiggle
    r.ears.forEach((e, i) => { e.rotation.x = Math.sin(ctx.time * 2 + i + this.phase * 0.2) * 0.12; });
    if (r.tail) r.tail.rotation.y = Math.sin(ctx.time * 5 + this.phase) * 0.4;
    // blink (eyes closed while sleeping)
    this.blinkT -= dt;
    let eyeOpen = 1;
    if (sleeping) eyeOpen = 0.12;
    else if (this.blinkT < 0.12) eyeOpen = 0.15;
    if (this.blinkT < 0) this.blinkT = 2 + Math.random() * 4;
    r.eyes.forEach((e) => (e.scale.y = eyeOpen));
    r.zzz.visible = sleeping;
    if (sleeping) r.zzz.position.y = r.hip + 1.3 + Math.sin(ctx.time * 2) * 0.15;
    // shadow shrinks with altitude
    const sh = clamp(1 - this.alt / 15, 0.2, 1);
    r.shadow.scale.setScalar(sh * 1.3 * Math.max(SHAPES[s.shape][0], SHAPES[s.shape][2]));
    r.shadow.position.y = -this.alt / s.size + 0.05;
    // visibility
    const uvHidden = s.special === 'uv' && !ctx.uvOn;
    r.root.visible = this.active && this.state !== 'hidden' && !uvHidden;
    if (this.sparkle) {
      const vis = this.active && uvHidden && this.state !== 'hidden';
      this.sparkle.visible = vis && Math.sin(ctx.time * 3 + this.phase) > 0.6;
      this.sparkle.position.copy(r.root.position).addScaledVector(this.dir, r.hip * s.size + 0.3);
      this.sparkle.scale.setScalar(0.3 + Math.random() * 0.3);
    }
  }

  /** Update the rig transform from dir/heading/alt (planet-local). */
  place() {
    const s = this.species;
    const planet = s.planet;
    const ground = planet.groundRadius(this.dir);
    const swimOffset = s.gait === 'swim' ? 0 : 0;
    this.rig.root.position.copy(this.dir).multiplyScalar(ground + this.alt + swimOffset);
    const right = _v.copy(this.dir).cross(this.heading).normalize();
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
