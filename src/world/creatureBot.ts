import * as THREE from 'three';
import { toon, addOutline, rbox } from '../core/gfx';
import { sphere, partsOf, type Ext, type Mats } from './creatureParts';
import type { Species } from './creatures';

/** Little robots from the Cyber worlds: boxy bodies, a screen for a face, and neon lines for decoration. */

export type BotKind = 'walker' | 'wheel' | 'tread' | 'spider' | 'drone' | 'mech';

/** Something that keeps turning: a wheel (only as it rolls along) or a rotor (always). */
export interface Spinner { o: THREE.Object3D; axis: 'x' | 'y'; rate: number; rolling: boolean }

export interface BotBuild {
  mainExt: Ext;
  head: THREE.Object3D;
  headExt: Ext;
  bottom: number;
  legLen: number;
  legSpots: [number, number][];
  tailAt: THREE.Vector3 | null;
  wingAt: THREE.Vector3;
  legSwing: number;
  thinLegs: boolean;
  spinners: Spinner[];
  arms: THREE.Object3D[];
}

const shared = new Map<string, THREE.BufferGeometry>();
const once = (key: string, make: () => THREE.BufferGeometry) => {
  let g = shared.get(key);
  if (!g) shared.set(key, (g = make()));
  return g;
};
const boxGeo = (w: number, h: number, d: number, r = 0.1) => once(`b${w}/${h}/${d}/${r}`, () => (r ? rbox(w, h, d, r, 2) : new THREE.BoxGeometry(w, h, d)));

const box = (parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, d: number, x = 0, y = 0, z = 0, r = 0.1) => {
  const m = new THREE.Mesh(boxGeo(w, h, d, r), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
};

/** A neon line right round a box, at height y. */
const band = (parent: THREE.Object3D, mat: THREE.Material, w: number, d: number, y: number, x = 0, z = 0) => box(parent, mat, w + 0.02, 0.05, d + 0.02, x, y, z, 0);

/** Lines and little panels on the front of a body. */
function chestPanel(parent: THREE.Object3D, m: Mats, w: number, y: number, z: number) {
  box(parent, toon('#23203a'), w, w * 0.55, 0.04, 0, y, z, 0.02);
  box(parent, m.accent, w * 0.7, 0.035, 0.02, 0, y + w * 0.1, z + 0.025, 0);
  box(parent, m.accent, w * 0.4, 0.035, 0.02, -w * 0.15, y - w * 0.06, z + 0.025, 0);
  box(parent, toon('#ff8fb8'), 0.07, 0.07, 0.02, w * 0.28, y - w * 0.08, z + 0.025, 0.02);
}

function makeWheel(parent: THREE.Object3D, m: Mats, x: number, y: number, z: number, r: number, width: number, spinners: Spinner[]) {
  const wheel = new THREE.Group();
  wheel.position.set(x, y, z);
  const tire = new THREE.Mesh(once(`tire${r}/${width}`, () => new THREE.CylinderGeometry(r, r, width, 18)), toon('#3a3650'));
  tire.rotation.z = Math.PI / 2;
  wheel.add(tire);
  const hub = new THREE.Mesh(once(`hub${r}/${width}`, () => new THREE.CylinderGeometry(r * 0.55, r * 0.55, width + 0.03, 12)), m.belly);
  hub.rotation.z = Math.PI / 2;
  wheel.add(hub);
  // a spoke shows the turning
  box(wheel, m.accent, width + 0.05, r * 1.1, 0.07, 0, 0, 0, 0);
  parent.add(wheel);
  spinners.push({ o: wheel, axis: 'x', rate: 2.4 / r, rolling: true });
}

/** Build a bot's body onto `body` (main mass centered on the origin, forward = +Z). */
export function buildBot(s: Species, m: Mats, body: THREE.Group): BotBuild {
  const kind = s.bot ?? 'walker';
  const metal = m.body;
  const dark = toon('#4a4668');
  const spinners: Spinner[] = [];
  const arms: THREE.Object3D[] = [];
  const b: BotBuild = {
    mainExt: [0.75, 0.65, 0.6], head: body, headExt: [0.62, 0.62, 0.55], bottom: 0.65, legLen: 0, legSpots: [],
    tailAt: null, wingAt: new THREE.Vector3(0.7, 0.3, 0), legSwing: 0.6, thinLegs: false, spinners, arms,
  };
  const arm = (side: number, x: number, y: number, z = 0.05) => {
    const p = new THREE.Group();
    p.position.set(side * x, y, z);
    box(p, dark, 0.13, 0.42, 0.13, side * 0.04, -0.18, 0, 0.04);
    box(p, metal, 0.22, 0.18, 0.2, side * 0.04, -0.42, 0, 0.05);
    body.add(p);
    arms.push(p);
  };
  const newHead = (y: number, z: number, w: number, h: number, d: number) => {
    const head = new THREE.Group();
    head.position.set(0, y, z);
    addOutline(box(head, metal, w, h, d, 0, 0, 0, 0.13), 0.04);
    band(head, m.accent, w, d, -h * 0.42);
    body.add(head);
    b.head = head;
    b.headExt = [w / 2, h / 2, d / 2];
  };
  switch (kind) {
    case 'walker':
      addOutline(box(body, metal, 1.5, 1.25, 1.15, 0, 0, 0, 0.14), 0.05);
      band(body, m.accent, 1.5, 1.15, -0.32);
      band(body, m.accent, 1.5, 1.15, 0.42);
      chestPanel(body, m, 0.62, 0.02, 0.58);
      box(body, dark, 0.4, 0.2, 0.4, 0, 0.68, 0, 0.05);
      newHead(1.22, 0.03, 1.3, 1.02, 1.02);
      arm(-1, 0.8, 0.35);
      arm(1, 0.8, 0.35);
      Object.assign(b, { mainExt: [0.75, 0.63, 0.58], bottom: 0.62, legLen: 0.5, legSpots: [[-0.38, 0], [0.38, 0]], tailAt: new THREE.Vector3(0, -0.1, -0.58), wingAt: new THREE.Vector3(0.7, 0.4, -0.2) });
      break;
    case 'wheel': {
      addOutline(box(body, metal, 1.35, 1.35, 1.15, 0, 0, 0, 0.26), 0.05);
      band(body, m.accent, 1.35, 1.15, -0.46);
      band(body, m.accent, 1.35, 1.15, 0.56);
      box(body, dark, 0.28, 0.32, 0.28, 0, -0.78, 0, 0.04);
      makeWheel(body, m, 0, -1.05, 0, 0.42, 0.34, spinners);
      arm(-1, 0.72, 0.1);
      arm(1, 0.72, 0.1);
      Object.assign(b, { mainExt: [0.68, 0.68, 0.58], headExt: [0.68, 0.68, 0.58], bottom: 1.47, tailAt: new THREE.Vector3(0, 0, -0.58), wingAt: new THREE.Vector3(0.6, 0.4, -0.1) });
      break;
    }
    case 'tread': {
      addOutline(box(body, metal, 1.4, 0.82, 1.3, 0, 0, 0, 0.12), 0.05);
      band(body, m.accent, 1.4, 1.3, 0.12);
      chestPanel(body, m, 0.5, -0.1, 0.66);
      box(body, dark, 0.24, 0.4, 0.24, 0, 0.55, 0.15, 0.04);
      newHead(1, 0.2, 1.05, 0.72, 0.72);
      for (const side of [-1, 1]) {
        addOutline(box(body, toon('#3a3650'), 0.44, 0.58, 1.75, side * 0.86, -0.42, 0, 0.2), 0.03);
        for (const z of [-0.55, 0, 0.55]) makeWheel(body, m, side * 1.09, -0.42, z, 0.17, 0.06, spinners);
      }
      Object.assign(b, { mainExt: [1.05, 0.4, 0.85], bottom: 0.71, tailAt: new THREE.Vector3(0, 0.05, -0.65), wingAt: new THREE.Vector3(0.7, 0.3, -0.2) });
      break;
    }
    case 'spider':
      addOutline(box(body, metal, 1.15, 0.85, 1.1, 0, 0, 0, 0.22), 0.05);
      band(body, m.accent, 1.15, 1.1, -0.2);
      box(body, m.accent, 0.5, 0.04, 0.5, 0, 0.44, -0.05, 0);
      Object.assign(b, {
        mainExt: [0.58, 0.43, 0.55], headExt: [0.58, 0.43, 0.55], bottom: 0.36, legLen: 0.95, legSwing: 0.3, thinLegs: true,
        legSpots: [[-0.68, -0.42], [0.68, -0.42], [-0.72, 0], [0.72, 0], [-0.68, 0.42], [0.68, 0.42]], wingAt: new THREE.Vector3(0.5, 0.3, -0.1),
      });
      break;
    case 'drone': {
      addOutline(box(body, metal, 1.25, 0.8, 1.25, 0, 0, 0, 0.2), 0.05);
      band(body, m.accent, 1.25, 1.25, -0.22);
      // a rotor on a stalk, and little arms with skids
      box(body, dark, 0.14, 0.42, 0.14, 0, 0.56, 0, 0.03);
      const rotor = new THREE.Group();
      rotor.position.y = 0.78;
      for (const a of [0, Math.PI / 2]) {
        const blade = box(rotor, toon(s.color), 1.7, 0.04, 0.17, 0, 0, 0, 0);
        blade.rotation.y = a;
      }
      body.add(rotor);
      spinners.push({ o: rotor, axis: 'y', rate: 16, rolling: false });
      for (const side of [-1, 1]) {
        box(body, dark, 0.46, 0.08, 0.1, side * 0.75, -0.2, 0, 0);
        box(body, m.accent, 0.1, 0.3, 0.6, side * 1, -0.2, 0, 0.03);
      }
      box(body, dark, 0.3, 0.15, 0.3, 0, -0.45, 0, 0.04);
      Object.assign(b, { mainExt: [0.63, 0.4, 0.63], headExt: [0.63, 0.4, 0.63], bottom: 0.55 });
      break;
    }
    case 'mech':
      addOutline(box(body, metal, 1.55, 1, 2.2, 0, 0, 0, 0.16), 0.05);
      band(body, m.accent, 1.55, 2.2, 0.15);
      box(body, m.accent, 0.08, 0.04, 2.2, -0.45, 0.51, 0, 0);
      box(body, m.accent, 0.08, 0.04, 2.2, 0.45, 0.51, 0, 0);
      box(body, dark, 0.35, 0.35, 0.5, 0, 0.45, 1.05, 0.05);
      newHead(0.72, 1.32, 1.1, 0.85, 0.9);
      Object.assign(b, {
        mainExt: [0.78, 0.5, 1.1], bottom: 0.45, legLen: 0.62, tailAt: new THREE.Vector3(0, 0.2, -1.1), wingAt: new THREE.Vector3(0.65, 0.45, -0.3),
        legSpots: [[-0.58, -0.75], [0.58, -0.75], [-0.58, 0.75], [0.58, 0.75]],
      });
      break;
  }
  return b;
}

/** A block of a leg, with a chunky foot (or a thin jointed one, for spiders). */
export function addBotLeg(pivot: THREE.Object3D, legLen: number, thin: boolean, m: Mats) {
  const dark = toon('#4a4668');
  if (thin) {
    box(pivot, dark, 0.09, legLen, 0.09, 0, -legLen / 2, 0, 0.02);
    box(pivot, m.accent, 0.15, 0.15, 0.15, 0, -legLen * 0.48, 0, 0.03);
    box(pivot, m.body, 0.17, 0.08, 0.2, 0, -legLen + 0.03, 0.02, 0.02);
    return;
  }
  box(pivot, dark, 0.27, legLen, 0.27, 0, -legLen / 2, 0, 0.05);
  box(pivot, m.accent, 0.29, 0.04, 0.29, 0, -legLen * 0.45, 0, 0);
  box(pivot, m.body, 0.38, 0.16, 0.5, 0, -legLen + 0.07, 0.05, 0.05);
}

/** A dark screen with a glowing face: eyes (which blink), a little smile, pink cheeks. Returns the eyes. */
export function addBotFace(head: THREE.Object3D, ext: Ext, s: Species): THREE.Object3D[] {
  const [hx, hy, hz] = ext;
  const glow = toon(s.glow, { emissive: s.glow, emissiveIntensity: 1 });
  const w = hx * 1.66;
  const h = hy * 1.42;
  const z = hz + 0.015;
  box(head, toon('#191530'), w, h, 0.05, 0, hy * 0.04, z, 0.07);
  const eyes: THREE.Object3D[] = [];
  const eye = (x: number, y: number) => {
    const g = new THREE.Group();
    g.position.set(x, y, z + 0.035);
    head.add(g);
    eyes.push(g);
    return g;
  };
  const style = partsOf(s).eyeStyle;
  const k = Math.min(w, h * 1.3);
  const ey = hy * 0.16;
  if (style === 'visor') {
    box(eye(0, ey), glow, w * 0.76, k * 0.17, 0.02, 0, 0, 0, 0.03);
  } else if (s.eyes === 1) {
    // one big camera lens
    const g = eye(0, ey);
    const ring = new THREE.Mesh(once('lensRing', () => new THREE.TorusGeometry(1, 0.16, 8, 24)), toon('#d8dcec'));
    ring.scale.setScalar(k * 0.26);
    g.add(ring);
    const lens = new THREE.Mesh(sphere, glow);
    lens.scale.set(k * 0.2, k * 0.2, 0.02);
    g.add(lens);
  } else {
    const xs = s.eyes === 3 ? [-0.34, 0, 0.34] : [-0.26, 0.26];
    for (const x of xs) {
      const g = eye(x * w, s.eyes === 3 && x === 0 ? ey + k * 0.13 : ey);
      if (style === 'lash' || style === 'sleepy') {
        // happy upturned arcs
        const arc = new THREE.Mesh(once('botArc', () => new THREE.TorusGeometry(1, 0.28, 6, 12, Math.PI)), glow);
        arc.scale.setScalar(k * 0.1);
        g.add(arc);
      } else if (style === 'sparkle') {
        const dot = new THREE.Mesh(sphere, glow);
        dot.scale.set(k * 0.12, k * 0.15, 0.02);
        g.add(dot);
        const shine = new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ color: '#ffffff' }));
        shine.scale.set(k * 0.045, k * 0.05, 0.02);
        shine.position.set(-k * 0.04, k * 0.05, 0.015);
        g.add(shine);
      } else {
        // pixels
        box(g, glow, k * 0.19, k * 0.24, 0.02, 0, 0, 0, 0.012);
      }
    }
  }
  const smile = new THREE.Mesh(once('botSmile', () => new THREE.TorusGeometry(1, 0.26, 6, 12, Math.PI)), glow);
  smile.scale.setScalar(k * 0.07);
  smile.rotation.z = Math.PI;
  smile.position.set(0, -hy * 0.22, z + 0.035);
  head.add(smile);
  const pink = toon('#ff8fb8', { emissive: '#ff8fb8', emissiveIntensity: 0.6 });
  for (const side of [-1, 1]) box(head, pink, k * 0.13, k * 0.06, 0.015, side * w * 0.36, -hy * 0.14, z + 0.03, 0);
  return eyes;
}
