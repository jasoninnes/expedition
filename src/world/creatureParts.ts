import * as THREE from 'three';
import { toon } from '../core/gfx';
import type { Parts, Species } from './creatures';

/** The little extras a critter can have on top of its body plan: hair, fancy wings and tails, feet, arms and markings. */

export type Ext = [number, number, number];
export interface Mats { body: THREE.Material; leg: THREE.Material; accent: THREE.Material; belly: THREE.Material; glowy: boolean }

export const sphere = new THREE.SphereGeometry(1, 20, 14);
export const dirOn = (ext: Ext, x: number, y: number, z: number, out = 0.96) => {
  const d = new THREE.Vector3(x, y, z).normalize();
  return new THREE.Vector3(d.x * ext[0] * out, d.y * ext[1] * out, d.z * ext[2] * out);
};
/** Stick a flattened decal (spot, blush) onto an ellipsoid's surface. */
export const decal = (parent: THREE.Object3D, mat: THREE.Material, pos: THREE.Vector3, sx: number, sy: number, sz: number, geo: THREE.BufferGeometry = sphere) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(pos);
  m.scale.set(sx, sy, sz);
  parent.add(m);
  parent.updateWorldMatrix(true, false);
  m.lookAt(parent.localToWorld(pos.clone().multiplyScalar(2)));
  return m;
};

/** Species from before these parts existed have none. */
const NO_PARTS: Parts = { hair: 'none', mouth: 'smile', eyeStyle: 'round', wings: 'plain', feet: 'plain', arms: 'none', extra: 'none', mark: 'none', cheeks: 'blush' };
export const partsOf = (s: Species): Parts => s.parts ?? NO_PARTS;

const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0, sx = 1, sy = sx, sz = sx) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  parent.add(m);
  return m;
};

/** Critters are built by the dozen, so shapes are shared. */
const shared = new Map<string, THREE.BufferGeometry>();
const once = (key: string, make: () => THREE.BufferGeometry) => {
  let g = shared.get(key);
  if (!g) shared.set(key, (g = make()));
  return g;
};
const tube = (key: string, pts: [number, number, number][], r: number, segs = 40) => once(key, () =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z))), segs, r, 6));
const capGeo = new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2);
const capsule = (r: number, len: number) => once(`cap${r}/${len}`, () => new THREE.CapsuleGeometry(r, len, 4, 8));
const cone = (r: number, h: number, n = 8) => once(`cone${r}/${h}/${n}`, () => new THREE.ConeGeometry(r, h, n));
/** A flat outline, lying in the XZ plane (for wings). */
const flat = (key: string, draw: (s: THREE.Shape) => void) => once(key, () => {
  const shape = new THREE.Shape();
  draw(shape);
  const g = new THREE.ShapeGeometry(shape, 8);
  g.rotateX(-Math.PI / 2);
  return g;
});

/** A curl of hair or a tentacle: two joined pieces that sway, curling away from `side`. */
function tendril(parent: THREE.Object3D, mat: THREE.Material, x: number, y: number, z: number, lean: number, curl: number, r: number, len: number, sways: THREE.Object3D[]) {
  const root = new THREE.Group();
  root.position.set(x, y, z);
  root.rotation.z = lean;
  root.userData.z0 = lean;
  mesh(capsule(r, len), mat, root, 0, len / 2 + r * 0.5, 0);
  const tip = new THREE.Group();
  tip.position.y = len + r;
  tip.rotation.z = curl;
  tip.userData.z0 = curl;
  mesh(capsule(r * 0.72, len * 0.8), mat, tip, 0, len * 0.4 + r * 0.5, 0);
  root.add(tip);
  parent.add(root);
  sways.push(root, tip);
  return root;
}

export function addHair(head: THREE.Object3D, ext: Ext, s: Species, m: Mats, sways: THREE.Object3D[]) {
  const [sx, sy, sz] = ext;
  const k = Math.min(1, (sx + sy) / 1.7 + 0.2);
  switch (partsOf(s).hair) {
    case 'tuft':
      for (let i = -1; i <= 1; i++) {
        const lock = mesh(sphere, m.accent, head, i * 0.1 * k, sy * 0.98 + (i === 0 ? 0.18 : 0.1) * k, sz * 0.1, 0.09 * k, 0.26 * k, 0.09 * k);
        lock.rotation.z = -i * 0.55;
      }
      break;
    case 'spikes':
      for (let i = -2; i <= 2; i++) {
        const spike = mesh(cone(0.11, 0.38, 6), m.accent, head, i * 0.17 * sx, Math.sqrt(1 - (i * 0.17) ** 2) * sy * 0.92 + 0.12 * k, -0.05, k);
        spike.rotation.z = -i * 0.28;
      }
      break;
    case 'mane': {
      const n = 13;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        mesh(sphere, m.accent, head, Math.cos(a) * sx * 0.98, Math.sin(a) * sy * 0.98, -sz * 0.36, 0.27 * sx + 0.05);
      }
      break;
    }
    case 'tendrils':
      for (let i = -2; i <= 2; i++) {
        const x = (i / 2) * 0.62 * sx;
        tendril(head, i % 2 ? m.accent : m.body, x, Math.sqrt(1 - (x / sx) ** 2) * sy * 0.86, -sz * 0.15, -x * 1.5 / sx, -Math.sign(x || 1) * 0.8, 0.075 * k, 0.32 * k, sways);
      }
      break;
    case 'acorn': {
      // an acorn cap for a hat
      const cap = mesh(capGeo, toon('#a8784f'), head, 0, sy * 0.72, 0, sx * 0.82, sy * 0.46, sz * 0.82);
      cap.userData.keep = true;
      mesh(once('acornStem', () => new THREE.CylinderGeometry(0.03, 0.05, 0.16, 6)), toon('#7a5a3a'), head, 0, sy * 1.2, 0);
      break;
    }
    case 'leafHat': {
      const hat = new THREE.Group();
      hat.position.set(0, sy * 0.98, 0);
      hat.rotation.z = -0.15;
      for (let i = 0; i < 2; i++) {
        const leaf = mesh(sphere, toon(i ? '#8fd86f' : '#6fc46f'), hat, i ? -0.18 : 0.18, 0.04 + i * 0.03, 0, sx * 0.62, 0.04, sz * 0.38);
        leaf.rotation.y = i ? -0.5 : 0.5;
        leaf.rotation.z = i ? 0.3 : -0.3;
      }
      head.add(hat);
      break;
    }
    case 'sprout': {
      const sprout = new THREE.Group();
      sprout.position.set(0, sy * 0.94, 0);
      const stem = mesh(once('sprout', () => new THREE.CylinderGeometry(0.025, 0.04, 0.3, 6)), toon('#5aa65a'), sprout, 0, 0.14 * k, 0, k);
      stem.rotation.z = 0.08;
      for (const side of [-1, 1]) {
        const leaf = mesh(sphere, toon('#8fdc7a'), sprout, side * 0.15 * k, 0.3 * k, 0, 0.17 * k, 0.05 * k, 0.1 * k);
        leaf.rotation.z = side * 0.45;
      }
      head.add(sprout);
      sprout.userData.z0 = 0;
      sways.push(sprout);
      break;
    }
  }
}

/** Fancy wings, on pivots at the critter's back. They rest slightly raised. */
export function addWings(body: THREE.Object3D, s: Species, m: Mats, mainExt: Ext): THREE.Object3D[] {
  const style = partsOf(s).wings;
  const wings: THREE.Object3D[] = [];
  const mat = toon(m.glowy ? s.glow : s.accent, { side: THREE.DoubleSide, ...(m.glowy ? { emissive: s.glow, emissiveIntensity: 0.8 } : {}) });
  const clear = toon(s.color, { side: THREE.DoubleSide, transparent: true, opacity: 0.55 });
  const pale = toon(s.belly, { side: THREE.DoubleSide });
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * mainExt[0] * 0.45, mainExt[1] * 0.5, -mainExt[2] * 0.42);
    const rest = new THREE.Group();
    rest.rotation.z = side * 0.4;
    // (tipped forward, so they're more than a line from the front)
    rest.rotation.x = style === 'dragonfly' ? 0.25 : 0.8;
    rest.scale.x = side;
    pivot.add(rest);
    switch (style) {
      case 'butterfly': {
        const upper = flat('butterflyUp', (w) => {
          w.moveTo(0, 0);
          w.bezierCurveTo(0.3, -0.75, 1.15, -0.95, 1.3, -0.45);
          w.bezierCurveTo(1.4, -0.05, 0.6, 0.1, 0, 0);
        });
        const lower = flat('butterflyLow', (w) => {
          w.moveTo(0, 0);
          w.bezierCurveTo(0.6, 0.05, 1.05, 0.3, 0.8, 0.72);
          w.bezierCurveTo(0.55, 0.95, 0.15, 0.6, 0, 0);
        });
        mesh(upper, mat, rest);
        mesh(lower, mat, rest, 0, 0.01, 0);
        mesh(sphere, pale, rest, 0.85, 0.02, 0.45, 0.2, 0.02, 0.2);
        mesh(sphere, pale, rest, 0.55, 0.02, -0.42, 0.13, 0.02, 0.13);
        break;
      }
      case 'dragonfly':
        for (const [a, len] of [[-0.3, 1.5], [0.32, 1.25]] as const) {
          const blade = mesh(sphere, clear, rest, Math.cos(a) * len * 0.5, 0, Math.sin(a) * len * 0.5, len * 0.5, 0.02, 0.16);
          blade.rotation.y = -a;
        }
        break;
      case 'feather':
        for (let i = 0; i < 4; i++) {
          const a = -0.55 + i * 0.36;
          const len = 1.1 - i * 0.18;
          const f = mesh(sphere, i % 2 ? mat : pale, rest, Math.cos(a) * len * 0.5, -i * 0.012, Math.sin(a) * len * 0.5, len * 0.52, 0.035, 0.15);
          f.rotation.y = -a;
        }
        break;
      case 'dragon': {
        const web = flat('dragonWing', (w) => {
          w.moveTo(0, -0.1);
          w.lineTo(0.5, -0.5);
          w.lineTo(1.3, -0.4);
          w.quadraticCurveTo(1.05, -0.05, 1.2, 0.25);
          w.quadraticCurveTo(0.9, 0.08, 0.72, 0.3);
          w.quadraticCurveTo(0.5, 0.1, 0, 0.1);
        });
        mesh(web, mat, rest);
        const bone = mesh(capsule(0.05, 1), toon(s.color), rest, 0.62, 0.01, 0.42);
        bone.rotation.set(0, 0, Math.PI / 2 - 0.05);
        break;
      }
    }
    body.add(pivot);
    wings.push(pivot);
  }
  return wings;
}

/** Fancy tails, added to the tail's wagging group. */
export function addTail(tail: THREE.Object3D, s: Species, m: Mats) {
  switch (s.tail) {
    case 'curly':
      mesh(tube('curlyTail', [[0, 0, 0], [0, 0.25, -0.4], [0, 0.7, -0.45], [0, 0.85, -0.15], [0, 0.65, -0.02], [0, 0.48, -0.15], [0, 0.56, -0.28]], 0.07), m.body, tail);
      break;
    case 'spade': {
      mesh(tube('spadeTail', [[0, 0, 0], [0, 0.05, -0.55], [0, 0.3, -1.05]], 0.08), m.body, tail);
      const tip = mesh(once('spade', () => new THREE.OctahedronGeometry(1)), m.accent, tail, 0, 0.42, -1.3, 0.2, 0.32, 0.07);
      tip.rotation.x = -1.1;
      break;
    }
    case 'ribbon':
      mesh(capsule(0.05, 0.28), m.body, tail, 0, 0, -0.15).rotation.x = Math.PI / 2;
      for (const side of [-1, 1]) {
        const loop = mesh(sphere, m.accent, tail, side * 0.2, 0.03, -0.38, 0.2, 0.12, 0.05);
        loop.rotation.z = side * 0.3;
        const end = mesh(sphere, m.accent, tail, side * 0.14, -0.2, -0.4, 0.07, 0.22, 0.03);
        end.rotation.z = side * 0.35;
      }
      mesh(sphere, m.belly, tail, 0, 0.02, -0.38, 0.08);
      break;
    case 'lantern': {
      mesh(tube('lanternTail', [[0, 0, 0], [0, 0.5, -0.4], [0, 1.1, -0.3], [0, 1.35, 0.1]], 0.05), m.body, tail);
      mesh(sphere, toon('#fff2a8', { emissive: '#ffd866', emissiveIntensity: 1 }), tail, 0, 1.33, 0.2, 0.2);
      break;
    }
    case 'fishtail':
      // two soft lobes, upright
      for (const side of [-1, 1]) {
        const lobe = mesh(sphere, m.accent, tail, 0, side * 0.3, -0.4, 0.05, 0.42, 0.34);
        lobe.rotation.x = side * 0.7;
      }
      break;
    case 'fan':
      for (let i = 0; i < 5; i++) {
        const a = (i - 2) * 0.42;
        const f = mesh(sphere, i % 2 ? m.accent : m.belly, tail, Math.sin(a) * 0.42, 0.14 + Math.cos(a) * 0.42, -0.14, 0.16, 0.42, 0.04);
        f.rotation.z = -a;
      }
      break;
  }
}

/** A foot at the end of a leg (the leg's pivot is its hip; forward is +Z). */
export function addFoot(pivot: THREE.Object3D, legLen: number, s: Species, m: Mats) {
  const y = -legLen + 0.04;
  switch (partsOf(s).feet) {
    case 'duck':
      mesh(sphere, toon('#ffb347'), pivot, 0, y, 0.14, 0.24, 0.06, 0.32);
      break;
    case 'paws':
      mesh(sphere, m.leg, pivot, 0, y, 0.07, 0.19, 0.11, 0.25);
      for (const x of [-0.09, 0, 0.09]) mesh(sphere, m.belly, pivot, x, y + 0.01, 0.27, 0.05, 0.04, 0.04);
      break;
    case 'boots':
      mesh(sphere, m.accent, pivot, 0, y + 0.02, 0.07, 0.2, 0.14, 0.27);
      mesh(once('bootCuff', () => new THREE.CylinderGeometry(0.17, 0.17, 0.16, 12)), m.accent, pivot, 0, y + 0.16, 0);
      break;
  }
}

/** Arms at the critter's sides (they wave like wings). */
export function addArms(body: THREE.Object3D, s: Species, m: Mats, mainExt: Ext, sways: THREE.Object3D[]): THREE.Object3D[] {
  const style = partsOf(s).arms;
  const arms: THREE.Object3D[] = [];
  if (style === 'none') return arms;
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * mainExt[0] * 0.88, mainExt[1] * 0.02, mainExt[2] * 0.32);
    if (style === 'stubby') {
      const arm = mesh(capsule(0.12, 0.3), m.body, pivot, side * 0.2, -0.12, 0);
      arm.rotation.z = side * 1;
      mesh(sphere, m.belly, pivot, side * 0.36, -0.26, 0, 0.15);
    } else {
      // (lifted up and out, with a curl at the end)
      tendril(pivot, m.body, 0, 0, 0, -side * 2.05, -side * 0.8, 0.09, 0.32, sways);
    }
    body.add(pivot);
    if (style === 'stubby') arms.push(pivot);
  }
  return arms;
}

/** Something extra on the head or the back. */
export function addExtra(head: THREE.Object3D, headExt: Ext, body: THREE.Object3D, mainExt: Ext, s: Species, m: Mats) {
  const [sx, sy] = headExt;
  const k = Math.min(1, (sx + sy) / 1.7 + 0.2);
  switch (partsOf(s).extra) {
    case 'bow': {
      const bow = new THREE.Group();
      bow.position.copy(dirOn(headExt, 0.62, 0.72, 0.15, 1));
      bow.scale.setScalar(k);
      bow.rotation.z = -0.35;
      const ribbon = toon(s.accent);
      for (const side of [-1, 1]) {
        const loop = mesh(cone(0.15, 0.3), ribbon, bow, side * 0.17, 0, 0);
        loop.rotation.z = side * Math.PI / 2;
      }
      mesh(sphere, m.belly, bow, 0, 0, 0, 0.075);
      head.add(bow);
      break;
    }
    case 'flower': {
      const flower = new THREE.Group();
      flower.position.copy(dirOn(headExt, 0.6, 0.68, 0.25, 1));
      flower.scale.setScalar(k);
      flower.rotation.x = -0.5;
      const petal = toon(s.accent);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        mesh(sphere, petal, flower, Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12, 0.1, 0.03, 0.1);
      }
      mesh(sphere, toon('#fff1a1'), flower, 0, 0.02, 0, 0.07, 0.05, 0.07);
      head.add(flower);
      break;
    }
    case 'moss':
      // soft green tufts all over its back, and a little fern or two
      for (let i = 0; i < 14; i++) {
        const a = i * 2.399963;
        const r = Math.sqrt((i + 0.5) / 14) * 0.85;
        const shell = s.plan === 'shell';
        const [ex, ey, ez] = shell ? [0.92, 0.95, 1] : mainExt;
        const y = Math.sqrt(Math.max(0.05, 1 - r * r)) * ey;
        const tuft = mesh(sphere, toon(i % 3 ? '#7fbf6a' : '#a0d07f'), body, Math.cos(a) * r * ex, y + (shell ? 0.12 : 0), Math.sin(a) * r * ez + (shell ? -0.2 : 0), 0.24, 0.13, 0.24);
        tuft.rotation.y = a;
      }
      break;
    case 'sail':
      // a soft sail along the back
      for (let i = 0; i < 5; i++) {
        const z = (0.5 - i * 0.28) * mainExt[2];
        const y = mainExt[1] * Math.sqrt(Math.max(0, 1 - (z / mainExt[2]) ** 2));
        mesh(sphere, m.accent, body, 0, y + 0.1, z, 0.03, 0.34 - Math.abs(i - 2) * 0.06, 0.2);
      }
      break;
  }
}

const heart = once('heartMark', () => {
  const h = new THREE.Shape();
  h.moveTo(0, -0.9);
  h.bezierCurveTo(-1.5, 0, -0.9, 1.1, 0, 0.35);
  h.bezierCurveTo(0.9, 1.1, 1.5, 0, 0, -0.9);
  return new THREE.ShapeGeometry(h, 8);
});
const star = once('starMark', () => {
  const st = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? 0.45 : 1;
    if (i) st.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else st.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ShapeGeometry(st);
});

/** Hearts or stars on its sides and back. (They replace plain spots.) */
export function addMarks(body: THREE.Object3D, mainExt: Ext, s: Species, m: Mats) {
  const kind = partsOf(s).mark;
  if (kind !== 'hearts' && kind !== 'stars') return;
  const geo = kind === 'hearts' ? heart : star;
  for (let i = 0; i < 5; i++) {
    const a = i * 2.1 + 0.5;
    const size = 0.15 + (i % 2) * 0.03;
    decal(body, m.accent, dirOn(mainExt, Math.cos(a) * 0.8, 0.45 + (i % 2) * 0.25, Math.sin(a) * 0.8 - 0.2, 1.01), size, size, size, geo);
  }
}

/** A spiral shell's whorl, on both faces of a rounded disc of radius R and half-thickness `thick`. */
export function addSpiralShell(parent: THREE.Object3D, R: number, thick: number, shell: THREE.Material, ridge: THREE.Material) {
  const disc = new THREE.Mesh(sphere, shell);
  disc.scale.set(R, R, thick);
  parent.add(disc);
  const bulge = (r: number) => thick * Math.sqrt(Math.max(0, 1 - (r * r) / (R * R)));
  for (const side of [-1, 1]) {
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const a = t * 2.4 * Math.PI * 2;
      const r = R * (0.92 * (1 - t) + 0.04);
      pts.push([Math.cos(a) * r, Math.sin(a) * r, side * bulge(r)]);
    }
    mesh(tube(`whorl${R}/${thick}/${side}`, pts, 0.05, 90), ridge, parent);
  }
  return disc;
}
