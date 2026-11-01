import * as THREE from 'three';
import { toon, addOutline, blobShadow } from '../core/gfx';
import type { Species } from './creatures';

/** Body plans: the overall build of a creature, made by combining primitive shapes. */
export type Plan = 'blob' | 'quad' | 'longneck' | 'stack' | 'tall' | 'segmented' | 'shell' | 'octo';
/** Little idle performances. */
export type Act = 'wiggle' | 'spin' | 'sniff' | 'stretch' | 'dance' | 'shake' | 'look' | 'roll' | 'sit' | 'loop' | 'pose';
/** A species' everyday voice. */
export type Voice = 'chirp' | 'squeak' | 'boop' | 'trill' | 'honk';
/** Every sound a creature can make. */
export type CreatureSound = Voice | 'yawn' | 'giggle' | 'splash' | 'munch';

/** Acts worth a photo bonus while they're happening. */
export const ACT_TAGS: Partial<Record<Act, { label: string; mult: number }>> = {
  dance: { label: 'Dancing', mult: 1.5 }, pose: { label: 'Posing!', mult: 1.4 }, loop: { label: 'Loop-the-loop', mult: 1.5 }, roll: { label: 'Rolling', mult: 1.4 },
  spin: { label: 'Twirling', mult: 1.3 }, stretch: { label: 'Stretching', mult: 1.25 }, shake: { label: 'Shaking off', mult: 1.25 },
  wiggle: { label: 'Wiggling', mult: 1.2 }, sniff: { label: 'Sniffing', mult: 1.15 },
};
const ACT_DUR: Record<Act, number> = { pose: 2.6, wiggle: 1.4, spin: 1.1, sniff: 2.2, stretch: 2.0, dance: 3.2, shake: 0.9, look: 2.6, roll: 1.4, sit: 4.5, loop: 1.6 };
/** The sound each act makes ('voice' = the species' own voice, null = silent). */
export const ACT_SOUND: Record<Act, CreatureSound | 'voice' | null> = {
  pose: 'voice', wiggle: 'voice', spin: 'voice', sniff: null, stretch: 'yawn', dance: 'giggle', shake: 'splash', look: null, roll: 'boop', sit: null, loop: 'squeak',
};

const SHAPES: Record<Species['shape'], [number, number, number]> = {
  ball: [1, 0.95, 1], egg: [0.88, 1.15, 0.9], bean: [1, 0.8, 1.15], long: [0.78, 0.8, 1.4],
};

export interface Rig {
  root: THREE.Group;
  body: THREE.Group;
  /** Where the face is (the body itself for blobs). */
  head: THREE.Object3D;
  eyes: THREE.Object3D[];
  legs: THREE.Object3D[];
  wings: THREE.Object3D[];
  ears: THREE.Object3D[];
  tail: THREE.Object3D | null;
  /** Body segments that ripple as it walks (segmented plan). */
  segments: THREE.Object3D[];
  shadow: THREE.Mesh;
  zzz: THREE.Sprite;
  hip: number;
  /** Unscaled size: standing height, bounding radius, and ground footprint radius. */
  height: number;
  extent: number;
  footprint: number;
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

type Ext = [number, number, number];
const sphere = new THREE.SphereGeometry(1, 20, 14);
const dirOn = (ext: Ext, x: number, y: number, z: number, out = 0.96) => {
  const d = new THREE.Vector3(x, y, z).normalize();
  return new THREE.Vector3(d.x * ext[0] * out, d.y * ext[1] * out, d.z * ext[2] * out);
};
/** Stick a flattened decal (spot, blush) onto an ellipsoid's surface. */
const decal = (parent: THREE.Object3D, mat: THREE.Material, pos: THREE.Vector3, sx: number, sy: number, sz: number) => {
  const m = new THREE.Mesh(sphere, mat);
  m.position.copy(pos);
  m.scale.set(sx, sy, sz);
  parent.add(m);
  parent.updateWorldMatrix(true, false);
  m.lookAt(parent.localToWorld(pos.clone().multiplyScalar(2)));
  return m;
};

interface Mats { body: THREE.Material; leg: THREE.Material; accent: THREE.Material; belly: THREE.Material; glowy: boolean }

/** Build a cute creature mesh rig in unit scale (main body radius ≈ 1, forward = +Z). */
export function buildRig(s: Species): Rig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const glowy = s.special === 'uv' || s.special === 'nocturnal' || s.glowSpots;
  const bodyMat = s.special === 'uv'
    ? toon(s.glow, { emissive: s.glow, emissiveIntensity: 0.7, transparent: true, opacity: 0.85 })
    : s.form === 'ghost' ? toon(s.color, { transparent: true, opacity: 0.88 }) : toon(s.color);
  const m: Mats = {
    body: bodyMat,
    leg: toon(s.color),
    accent: glowy ? toon(s.glow, { emissive: s.glow, emissiveIntensity: 1 }) : toon(s.accent),
    belly: toon(s.special === 'uv' ? '#ffffff' : s.belly),
    glowy,
  };
  const ellipsoid = (parent: THREE.Object3D, ext: Ext, pos: THREE.Vector3, mat: THREE.Material = bodyMat, outline = 0.05) => {
    const e = new THREE.Mesh(sphere, mat);
    e.scale.set(...ext);
    e.position.copy(pos);
    if (outline) addOutline(e, outline);
    parent.add(e);
    return e;
  };

  // ---- body plan: main mass, where the head/face goes, legs, tail and wings ----
  let headObj: THREE.Object3D = body;
  let headExt: Ext = SHAPES[s.shape];
  let mainExt: Ext = SHAPES[s.shape];
  let bottom = mainExt[1] * 0.95;
  let legLen = s.legs ? 0.55 : 0;
  let legSpots: [number, number][] = [];
  let tailAt: THREE.Vector3 | null = new THREE.Vector3(0, -mainExt[1] * 0.1, -mainExt[2] * 0.92);
  let wingAt = new THREE.Vector3(mainExt[0] * 0.8, mainExt[1] * 0.25, 0);
  const segments: THREE.Object3D[] = [];
  const tentacles: THREE.Object3D[] = [];
  const bipedSpots = (n: number, w: number): [number, number][] => {
    const zs = n === 2 ? [0] : n === 4 ? [-0.45, 0.45] : n === 6 ? [-0.55, 0, 0.55] : [];
    return zs.flatMap((z) => [[-w, z * mainExt[2]], [w, z * mainExt[2]]] as [number, number][]);
  };
  const newHead = (pos: THREE.Vector3, r: number, ext: Ext = [r, r * 0.95, r]) => {
    const h = new THREE.Group();
    h.position.copy(pos);
    body.add(h);
    ellipsoid(h, ext, new THREE.Vector3(), bodyMat, 0.04);
    headObj = h;
    headExt = ext;
  };

  switch (s.plan) {
    case 'blob':
      ellipsoid(body, mainExt, new THREE.Vector3());
      legSpots = bipedSpots(s.legs, mainExt[0] * 0.45);
      break;
    case 'quad':
      mainExt = [0.85, 0.7, 1.2];
      ellipsoid(body, mainExt, new THREE.Vector3());
      newHead(new THREE.Vector3(0, 0.55, 1.15), 0.62);
      bottom = 0.66; legLen = 0.6;
      legSpots = [[-0.5, -0.7], [0.5, -0.7], [-0.5, 0.7], [0.5, 0.7]];
      tailAt = new THREE.Vector3(0, 0.15, -1.15);
      wingAt = new THREE.Vector3(0.75, 0.35, 0.1);
      break;
    case 'longneck': {
      mainExt = [0.9, 0.75, 1.1];
      ellipsoid(body, mainExt, new THREE.Vector3());
      const neck = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.9, 4, 10), bodyMat);
      neck.position.set(0, 0.95, 0.85);
      neck.rotation.x = 0.4;
      addOutline(neck, 0.03);
      body.add(neck);
      newHead(new THREE.Vector3(0, 1.6, 1.22), 0.5, [0.5, 0.46, 0.56]);
      bottom = 0.7; legLen = 0.75;
      legSpots = [[-0.5, -0.6], [0.5, -0.6], [-0.5, 0.6], [0.5, 0.6]];
      tailAt = new THREE.Vector3(0, 0.2, -1.05);
      wingAt = new THREE.Vector3(0.8, 0.35, 0);
      break;
    }
    case 'stack': {
      mainExt = [0.95, 0.85, 0.95];
      ellipsoid(body, mainExt, new THREE.Vector3());
      newHead(new THREE.Vector3(0, 1.18, 0.05), 0.64);
      bottom = 0.8; legLen = s.legs ? 0.4 : 0;
      legSpots = s.legs ? [[-0.4, 0], [0.4, 0]] : [];
      tailAt = new THREE.Vector3(0, -0.1, -0.88);
      // little arms that wave
      for (const side of [-1, 1]) {
        const p = new THREE.Group();
        p.position.set(side * 0.85, 0.2, 0.15);
        const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.35, 4, 8), bodyMat);
        arm.position.set(side * 0.18, -0.12, 0);
        arm.rotation.z = side * 0.9;
        p.add(arm);
        body.add(p);
        tentacles.push(p);
      }
      wingAt = new THREE.Vector3(0.8, 0.4, -0.1);
      break;
    }
    case 'tall': {
      mainExt = [0.72, 1.3, 0.7];
      ellipsoid(body, mainExt, new THREE.Vector3());
      const anchor = new THREE.Group();
      anchor.position.y = 0.55;
      body.add(anchor);
      headObj = anchor;
      headExt = [0.68, 0.7, 0.66];
      bottom = 1.24; legLen = s.legs ? 0.35 : 0;
      legSpots = s.legs ? [[-0.32, 0.05], [0.32, 0.05]] : [];
      tailAt = new THREE.Vector3(0, -0.6, -0.62);
      // flipper arms
      for (const side of [-1, 1]) {
        const p = new THREE.Group();
        p.position.set(side * 0.66, 0.05, 0.05);
        const f = new THREE.Mesh(sphere, bodyMat);
        f.scale.set(0.14, 0.42, 0.24);
        f.position.set(side * 0.1, -0.3, 0);
        f.rotation.z = side * 0.35;
        p.add(f);
        body.add(p);
        tentacles.push(p);
      }
      wingAt = new THREE.Vector3(0.65, 0.5, -0.1);
      break;
    }
    case 'segmented': {
      newHead(new THREE.Vector3(0, 0.2, 0.85), 0.6);
      const rs = [0.62, 0.56, 0.48, 0.38];
      let z = 0.05;
      rs.forEach((r, i) => {
        const seg = new THREE.Group();
        seg.position.set(0, -0.05 * i, z);
        seg.userData.y0 = seg.position.y;
        ellipsoid(seg, [r, r * 0.9, r], new THREE.Vector3(), i % 2 && s.spots ? m.accent : bodyMat, 0.04);
        body.add(seg);
        segments.push(seg);
        if (s.gait !== 'swim') legSpots.push([-r * 0.7, z], [r * 0.7, z]);
        z -= r + rs[Math.min(i + 1, rs.length - 1)] * 0.55;
      });
      mainExt = [0.62, 0.56, 0.62];
      bottom = 0.56; legLen = s.gait === 'swim' ? 0 : 0.42;
      tailAt = null;
      wingAt = new THREE.Vector3(0.6, 0.3, -0.4);
      break;
    }
    case 'shell': {
      mainExt = [0.7, 0.42, 1.2];
      ellipsoid(body, mainExt, new THREE.Vector3(), m.belly);
      const shellMat = toon(s.accent);
      const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), shellMat);
      shell.scale.set(0.92, 0.95, 1.0);
      shell.position.set(0, 0.12, -0.2);
      addOutline(shell, 0.04);
      body.add(shell);
      // spiral-ish bands on the shell
      for (const [y, r] of [[0.42, 0.84], [0.72, 0.62]] as const) {
        const band = new THREE.Mesh(new THREE.TorusGeometry(r, 0.05, 6, 24), toon(s.color));
        band.rotation.x = Math.PI / 2;
        band.position.set(0, 0.12 + y * 0.95 - 0.08, -0.2);
        body.add(band);
      }
      newHead(new THREE.Vector3(0, 0.42, 1.05), 0.46);
      bottom = 0.4; legLen = s.legs ? 0.28 : 0;
      legSpots = s.legs ? [[-0.55, -0.55], [0.55, -0.55], [-0.55, 0.55], [0.55, 0.55]] : [];
      tailAt = s.legs ? new THREE.Vector3(0, 0, -1.15) : null;
      wingAt = new THREE.Vector3(0.85, 0.5, -0.2);
      break;
    }
    case 'octo': {
      mainExt = [1, 1.05, 1];
      ellipsoid(body, mainExt, new THREE.Vector3());
      const n = 6;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.PI / n;
        const t = new THREE.Group();
        t.position.set(Math.sin(a) * 0.62, -0.72, Math.cos(a) * 0.62);
        t.rotation.y = a;
        const k = new THREE.Group();
        k.rotation.x = -0.55;
        k.userData.base = -0.55;
        const c1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.45, 4, 8), bodyMat);
        c1.position.y = -0.3;
        const tip = new THREE.Group();
        tip.position.y = -0.6;
        tip.rotation.x = 0.7;
        const c2 = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.3, 4, 8), bodyMat);
        c2.position.y = -0.18;
        tip.add(c2);
        k.add(c1, tip);
        t.add(k);
        body.add(t);
        tentacles.push(k);
      }
      bottom = s.gait === 'swim' ? 1 : 1.55;
      legLen = 0;
      tailAt = null;
      wingAt = new THREE.Vector3(0.9, 0.3, 0);
      break;
    }
  }
  const hip = s.gait === 'swim' ? 0 : legLen + bottom;
  body.position.y = hip;

  // belly patch, spots and stripes on the main body
  if (s.form === 'normal' && s.plan !== 'shell' && s.plan !== 'segmented') {
    const belly = new THREE.Mesh(sphere, m.belly);
    belly.scale.set(mainExt[0] * 0.7, mainExt[1] * 0.6, mainExt[2] * 0.5);
    belly.position.set(0, -mainExt[1] * 0.25, mainExt[2] * 0.55);
    body.add(belly);
  }
  if (s.spots && s.plan !== 'segmented') {
    const spotMat = glowy ? toon(s.glow, { emissive: s.glow, emissiveIntensity: 1 }) : toon(s.accent);
    for (let i = 0; i < 5; i++) {
      const a = i * 2.1 + 0.5;
      decal(body, spotMat, dirOn(mainExt, Math.cos(a) * 0.8, 0.45 + (i % 2) * 0.25, Math.sin(a) * 0.8 - 0.2, 0.99), 0.16, 0.16, 0.05);
    }
  }
  if (s.deco.stripes && s.form === 'normal' && s.plan !== 'segmented' && s.plan !== 'shell') {
    const long = mainExt[2] > mainExt[1];
    for (const t of [-0.35, 0, 0.35]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.07, 6, 28), m.accent);
      if (long) {
        const k = Math.sqrt(1 - t * t);
        ring.scale.set(mainExt[0] * k * 1.01, mainExt[1] * k * 1.01, 1);
        ring.position.z = t * mainExt[2] - 0.2;
      } else {
        const k = Math.sqrt(1 - t * t);
        ring.rotation.x = Math.PI / 2;
        ring.scale.set(mainExt[0] * k * 1.01, mainExt[2] * k * 1.01, 1);
        ring.position.y = t * mainExt[1];
      }
      body.add(ring);
    }
  }
  if (s.deco.crest && s.form === 'normal') {
    const cone = new THREE.ConeGeometry(0.11, 0.38, 6);
    for (let i = 0; i < 4; i++) {
      const z = (0.35 - i * 0.3) * mainExt[2];
      const y = mainExt[1] * Math.sqrt(Math.max(0, 1 - (z / mainExt[2]) ** 2));
      const c = new THREE.Mesh(cone, m.accent);
      c.position.set(0, y + 0.08, z);
      c.rotation.x = -0.35;
      c.scale.setScalar(1 - i * 0.15);
      body.add(c);
    }
  }
  if (s.deco.collar && headObj !== body && s.plan !== 'segmented') {
    const at = headObj.position.clone().lerp(new THREE.Vector3(0, mainExt[1] * 0.6, mainExt[2] * 0.6), 0.55);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const b = new THREE.Mesh(sphere, m.belly);
      b.scale.setScalar(0.17);
      b.position.set(at.x + Math.cos(a) * 0.3, at.y + Math.sin(a) * 0.12 - 0.05, at.z + Math.sin(a) * 0.22);
      body.add(b);
    }
  }

  // pumpkin / ghost / bat bodies (Halloween)
  const wings: THREE.Object3D[] = [];
  if (s.form === 'pumpkin') {
    const [sx, sy, sz] = mainExt;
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
    const [sx] = mainExt;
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

  // face and ears on the head
  const eyes = addFace(headObj, headExt, s, m);
  const ears = addEars(headObj, headExt, s, m);

  // tail
  let tail: THREE.Object3D | null = null;
  if (s.tail !== 'none' && tailAt) {
    tail = new THREE.Group();
    tail.position.copy(tailAt);
    let tm: THREE.Mesh;
    if (s.tail === 'puff') {
      tm = new THREE.Mesh(sphere, m.belly);
      tm.scale.setScalar(0.3);
    } else if (s.tail === 'long') {
      tm = new THREE.Mesh(new THREE.ConeGeometry(0.15, 1.0, 8), bodyMat);
      tm.rotation.x = -Math.PI / 2 - 0.4;
      tm.position.set(0, 0.2, -0.45);
    } else {
      tm = new THREE.Mesh(sphere, m.accent);
      tm.scale.set(0.6, 0.05, 0.4);
      tm.position.z = -0.25;
    }
    tail.add(tm);
    body.add(tail);
  }

  // wings / fins
  if (s.wings && s.form === 'bat') {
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
      pivot.position.set(side * mainExt[0] * 0.7, mainExt[1] * 0.2, 0);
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
      pivot.position.set(side * wingAt.x, wingAt.y, wingAt.z);
      const w = new THREE.Mesh(sphere, wm);
      w.scale.set(0.8, 0.06, 0.5);
      w.position.x = side * 0.75;
      pivot.add(w);
      body.add(pivot);
      wings.push(pivot);
    }
  }
  if (s.gait === 'swim' && s.plan !== 'octo') {
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(sphere, m.accent);
      fin.scale.set(0.45, 0.05, 0.25);
      fin.position.set(side * mainExt[0] * 0.95, -mainExt[1] * 0.2, mainExt[2] * 0.1);
      fin.rotation.z = side * 0.4;
      body.add(fin);
      wings.push(fin);
    }
  }
  // arms / flippers wave gently like wings
  wings.push(...tentacles.filter((t) => s.plan === 'stack' || s.plan === 'tall'));

  // legs (tentacles count as legs for walking animation)
  const legs: THREE.Object3D[] = s.plan === 'octo' ? [...tentacles] : [];
  if (legLen > 0) {
    const stubby = s.plan === 'shell';
    for (const [x, z] of legSpots) {
      const pivot = new THREE.Group();
      pivot.position.set(x, legLen, z);
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(stubby ? 0.18 : 0.13, legLen, 3, 8), m.leg);
      leg.position.y = -legLen / 2;
      pivot.add(leg);
      root.add(pivot);
      legs.push(pivot);
    }
  }

  // measure the finished creature (before shadow and zzz are added)
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const height = box.max.y;
  const extent = Math.max(size.x, size.y, size.z) / 2;
  const footprint = Math.max(size.x, size.z) / 2;

  const shadow = blobShadow(footprint * 0.9);
  shadow.position.y = 0.05;
  root.add(shadow);
  const zzz = new THREE.Sprite(new THREE.SpriteMaterial({ map: zzzTexture(), transparent: true, depthWrite: false }));
  zzz.scale.set(1.2, 0.6, 1);
  zzz.position.set(0.6, height + 0.3, 0);
  zzz.visible = false;
  root.add(zzz);

  root.scale.setScalar(s.size);
  return { root, body, head: headObj, eyes, legs, wings, ears, tail, segments, shadow, zzz, hip, height, extent, footprint };
}

/** Eyes, blush, mouth (and fangs, snoot, whiskers) on a head of extent `ext`. Returns the eyes (for blinking). */
function addFace(head: THREE.Object3D, ext: Ext, s: Species, m: Mats): THREE.Object3D[] {
  const [sx, sy, sz] = ext;
  const eyes: THREE.Object3D[] = [];
  const eyeMat = toon('#2a2140');
  const glowEyeMat = s.glowEyes ? toon(s.glowEyes, { emissive: s.glowEyes, emissiveIntensity: 1 }) : null;
  const shineMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const es = 0.2 * s.eyeSize * Math.min(1, (sx + sy) / 1.6 + 0.25);
  const xs = s.eyes === 1 ? [0] : s.eyes === 3 ? [-0.36, 0, 0.36] : [-0.33, 0.33];
  const faceOut = s.form === 'pumpkin' ? 1.02 : 0.96;
  for (const ex of xs) {
    const ey = s.eyes === 3 && ex === 0 ? 0.38 : 0.12;
    const eye = new THREE.Group();
    eye.position.copy(dirOn(ext, ex, ey, 0.9, faceOut));
    const look = () => { head.updateWorldMatrix(true, false); eye.lookAt(head.localToWorld(eye.position.clone().multiplyScalar(2))); };
    if (s.form === 'pumpkin') {
      const tri = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 3), glowEyeMat!);
      tri.scale.set(es * 1.1, 0.05, es * 1.2);
      tri.rotation.x = -Math.PI / 2;
      eye.add(tri);
    } else {
      const big = s.eyes === 1 ? 1.5 : 1;
      const ball = new THREE.Mesh(sphere, glowEyeMat ?? eyeMat);
      ball.scale.set(es * big, es * 1.2 * big, es * 0.5);
      eye.add(ball);
      if (!glowEyeMat) {
        const shine = new THREE.Mesh(sphere, shineMat);
        shine.scale.setScalar(es * 0.35);
        shine.position.set(-es * 0.3, es * 0.45, es * 0.4);
        const shine2 = new THREE.Mesh(sphere, shineMat);
        shine2.scale.setScalar(es * 0.16);
        shine2.position.set(es * 0.3, -es * 0.3, es * 0.4);
        eye.add(shine, shine2);
      }
    }
    head.add(eye);
    look();
    eyes.push(eye);
  }
  if (s.form !== 'pumpkin' && s.form !== 'bat') {
    const blushMat = toon('#ff9ab8', { transparent: true, opacity: 0.8 });
    for (const bx of [-0.55, 0.55]) decal(head, blushMat, dirOn(ext, bx, -0.12, 0.8, 0.97), 0.15 * sx, 0.08 * sx, 0.04);
  }
  const md = new THREE.Vector3(0, -0.1, 1).normalize();
  if (s.form === 'pumpkin') {
    const grin = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.06, 4, 14, Math.PI), toon(s.glowEyes!, { emissive: s.glowEyes!, emissiveIntensity: 1 }));
    grin.position.set(0, -0.08 * sy, sz * 1.0);
    grin.rotation.z = Math.PI;
    grin.scale.set(1, 0.7, 0.4);
    head.add(grin);
    for (const tx of [-0.1, 0.12]) {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.06), m.body);
      tooth.position.set(tx, -0.08 * sy - 0.2, sz * 1.0);
      head.add(tooth);
    }
  } else if (s.form === 'ghost') {
    const o = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.025, 6, 12), eyeMat);
    o.position.set(0, md.y * sy * 1.6, Math.sqrt(1 - (md.y * 1.6) ** 2) * sz * 0.99);
    head.add(o);
  } else {
    const ms = Math.min(1, sx);
    const mouth = new THREE.Mesh(new THREE.TorusGeometry((s.fangs ? 0.11 : 0.07) * ms, 0.022, 6, 10, Math.PI), eyeMat);
    mouth.position.set(0, md.y * sy * 0.98 - (s.deco.snoot ? 0.06 : 0), md.z * sz * 0.99);
    mouth.rotation.z = Math.PI;
    head.add(mouth);
    if (s.fangs) {
      const fangMat = toon('#ffffff');
      for (const fx of [-0.06, 0.06]) {
        const fang = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.1, 6), fangMat);
        fang.rotation.x = Math.PI;
        fang.position.set(fx * ms, mouth.position.y - 0.04, mouth.position.z - 0.01);
        head.add(fang);
      }
    }
    if (s.deco.snoot) {
      const nose = new THREE.Mesh(sphere, toon(s.accent));
      nose.scale.set(0.14 * ms, 0.1 * ms, 0.1 * ms);
      nose.position.copy(dirOn(ext, 0, -0.02, 1, 1.0));
      head.add(nose);
      if (s.deco.whiskers) {
        const wm = toon('#2a2140');
        for (const side of [-1, 1]) for (const k of [-1, 0, 1]) {
          const w = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.45 * ms, 4), wm);
          w.position.set(nose.position.x + side * 0.24 * ms, nose.position.y + k * 0.04, nose.position.z - 0.04);
          w.rotation.z = Math.PI / 2 + k * 0.15 * side;
          head.add(w);
        }
      }
    }
  }
  return eyes;
}

/** Ears, antennae, horns or antlers on top of the head. */
function addEars(head: THREE.Object3D, ext: Ext, s: Species, m: Mats): THREE.Object3D[] {
  const [sx, sy, sz] = ext;
  const ears: THREE.Object3D[] = [];
  const k = Math.min(1, (sx + sy) / 1.7 + 0.2);
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * sx * 0.45, sy * 0.82, sz * 0.05);
    pivot.scale.setScalar(k);
    let e: THREE.Object3D | null = null;
    switch (s.ears) {
      case 'cat':
        e = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.4, 8), m.body);
        e.position.y = 0.15;
        pivot.rotation.z = -side * 0.35;
        break;
      case 'bunny':
        e = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.7, 4, 8), m.body);
        e.position.y = 0.45;
        pivot.rotation.z = -side * 0.25;
        break;
      case 'round':
        e = new THREE.Mesh(sphere, m.body);
        e.scale.set(0.28, 0.28, 0.1);
        e.position.y = 0.12;
        break;
      case 'antenna': {
        const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.6, 5), toon('#2a2140'));
        stalk.position.y = 0.3;
        pivot.add(stalk);
        e = new THREE.Mesh(sphere, m.accent);
        e.scale.setScalar(0.11);
        e.position.y = 0.62;
        pivot.rotation.z = -side * 0.3;
        break;
      }
      case 'horns':
        e = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.35, 6), toon('#fff4d6'));
        e.position.y = 0.12;
        pivot.rotation.z = -side * 0.5;
        break;
      case 'antlers': {
        // a main beam with two tines
        const g = new THREE.Group();
        const mat = toon('#c8a27a');
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.6, 5), mat);
        beam.position.y = 0.28;
        const t1 = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.3, 5), mat);
        t1.position.set(side * 0.1, 0.38, 0.06);
        t1.rotation.set(0.5, 0, -side * 0.7);
        const t2 = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.25, 5), mat);
        t2.position.set(side * 0.04, 0.55, -0.05);
        t2.rotation.set(-0.4, 0, -side * 0.4);
        g.add(beam, t1, t2);
        e = g;
        pivot.rotation.z = -side * 0.45;
        break;
      }
    }
    if (e) { pivot.add(e); head.add(pivot); ears.push(pivot); }
  }
  return ears;
}

/** What the animation needs to know each frame (alt/vAlt in world units; scale = the rig's root scale). */
export interface AnimInput {
  time: number;
  speed: number;
  vAlt: number;
  alt: number;
  scale: number;
  sleeping: boolean;
  eating: boolean;
  breach: boolean;
}

const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);

/** Drives a rig's procedural animation: walk cycle, squash, blinks, wings, plus little idle acts. Shared by wild creatures and pets. */
export class RigAnimator {
  phase = Math.random() * 10;
  private blinkT = Math.random() * 3;
  act: Act | null = null;
  private actT = 0;
  private actDur = 1;
  private dir = 1;

  constructor(readonly rig: Rig, readonly s: Species) {}

  start(a: Act) {
    this.act = a;
    this.actT = 0;
    this.actDur = ACT_DUR[a];
    this.dir = Math.random() < 0.5 ? -1 : 1;
  }

  stopAct() { this.act = null; }

  /** Photo bonus for whatever it's doing right now. */
  tag() { return this.act ? ACT_TAGS[this.act] ?? null : null; }

  update(dt: number, a: AnimInput) {
    const s = this.s;
    const r = this.rig;
    const t = a.time;
    const speed = a.speed;
    this.phase += dt * (2 + speed * 2.5);
    // breathing / squash
    const breathe = Math.sin(t * (a.sleeping ? 1.5 : 3) + this.phase * 0.1) * 0.03;
    let squash = 1 + breathe;
    if (s.gait === 'hop' || (a.alt > 0.01 && s.gait !== 'float')) squash += a.vAlt > 0 ? 0.08 : -0.04;
    if (a.sleeping) squash *= 0.82;
    r.body.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    r.body.position.set(0, (a.sleeping ? r.hip * 0.55 : r.hip) + (s.gait === 'swim' ? -0.35 : 0), 0);
    if (s.gait === 'walk') r.body.position.y += Math.abs(Math.sin(this.phase * 2)) * 0.06 * Math.min(1, speed);
    if (a.eating) r.body.rotation.x = 0.25 + Math.sin(t * 9) * 0.12;
    else r.body.rotation.x *= 0.9;
    if (s.gait === 'swim') r.body.rotation.x = a.breach ? -Math.atan2(a.vAlt, 6) : Math.sin(t * 1.5 + this.phase) * 0.05;
    r.body.rotation.y = 0;
    r.body.rotation.z = 0;
    if (r.head !== r.body) r.head.rotation.set(0, 0, 0);
    // legs (and tentacles): walk cycle around their resting angle, tentacles also sway
    const walk = Math.min(1, speed);
    r.legs.forEach((l, i) => {
      const base = (l.userData.base as number) ?? 0;
      const sway = s.plan === 'octo' ? Math.sin(t * 2 + i * 1.3) * 0.12 : 0;
      l.rotation.x = base + sway + Math.sin(this.phase * 2 + (i % 2 ? Math.PI : 0) + Math.floor(i / 2) * 1.3) * 0.6 * walk;
    });
    // segments ripple like a caterpillar
    r.segments.forEach((g, i) => { g.position.y = (g.userData.y0 as number) + Math.sin(this.phase * 2 - i * 0.9) * 0.07 * Math.max(0.25, walk); });
    // wings / fins / arms
    const flap = s.form === 'ghost' ? Math.sin(t * 3 + this.phase) * 0.5
      : s.gait === 'float' && !a.sleeping ? Math.sin(t * 14 + this.phase) * 0.7 : Math.sin(t * 3 + this.phase) * 0.15;
    r.wings.forEach((w, i) => { w.rotation.z = (i % 2 ? -1 : 1) * flap; });
    // ears wiggle, tail wags
    r.ears.forEach((e, i) => { e.rotation.x = Math.sin(t * 2 + i + this.phase * 0.2) * 0.12; });
    if (r.tail) r.tail.rotation.y = Math.sin(t * 5 + this.phase) * 0.4;
    // blink (eyes closed while sleeping)
    this.blinkT -= dt;
    let eyeOpen = 1;
    if (a.sleeping) eyeOpen = 0.12;
    else if (this.blinkT < 0.12) eyeOpen = 0.15;
    if (this.blinkT < 0) this.blinkT = 2 + Math.random() * 4;
    r.zzz.visible = a.sleeping;
    if (a.sleeping) r.zzz.position.y = r.height + 0.3 + Math.sin(t * 2) * 0.15;
    // shadow shrinks with altitude
    const sh = Math.min(1, Math.max(0.2, 1 - a.alt / 15));
    r.shadow.scale.setScalar(sh * r.footprint * 0.9);
    r.shadow.position.y = -a.alt / a.scale + 0.05;

    let wink = false;
    // ---- idle acts layered on top ----
    if (this.act && (a.sleeping || a.eating)) this.act = null;
    if (this.act) {
      this.actT += dt;
      const u = Math.min(1, this.actT / this.actDur);
      const env = Math.sin(Math.PI * u);
      const b = r.body;
      const h = r.head;
      switch (this.act) {
        case 'wiggle': b.rotation.z = Math.sin(t * 16) * 0.22 * env; break;
        case 'spin': b.rotation.y = ease(u) * Math.PI * 2 * this.dir; break;
        case 'sniff':
          b.rotation.x += 0.28 * env;
          (h === b ? b : h).rotation.x += Math.sin(t * 22) * 0.08 * env;
          break;
        case 'stretch':
          b.scale.y *= 1 + 0.22 * env;
          if (env > 0.4) eyeOpen = 0.12;
          break;
        case 'dance':
          b.rotation.z = Math.sin(t * 9) * 0.22 * env;
          b.position.x = Math.sin(t * 4.5) * 0.15 * env;
          b.position.y += Math.abs(Math.sin(t * 9)) * 0.25 * env;
          break;
        case 'shake': b.rotation.y = Math.sin(t * 45) * 0.4 * env; break;
        case 'look':
          if (h === b) b.rotation.y = Math.sin(u * Math.PI * 2) * 0.7;
          else h.rotation.y = Math.sin(u * Math.PI * 2) * 0.9;
          break;
        case 'roll':
          b.rotation.z = ease(u) * Math.PI * 2 * this.dir;
          b.position.y += 0.15 * env;
          break;
        case 'sit':
          b.position.y -= r.hip * 0.3 * Math.min(1, env * 3);
          b.scale.y *= 1 - 0.08 * Math.min(1, env * 3);
          break;
        case 'loop': b.rotation.x += ease(u) * Math.PI * 2; break;
        case 'pose':
          // a cheeky tilt, a little bounce, and a wink
          b.rotation.z = 0.24 * env * this.dir;
          b.position.y += 0.1 * env + Math.abs(Math.sin(t * 6)) * 0.05 * env;
          if (h !== b) h.rotation.z = -0.2 * env * this.dir;
          if (u > 0.35 && u < 0.65 && r.eyes[0]) wink = true;
          break;
      }
      if (u >= 1) this.act = null;
    }
    r.eyes.forEach((e, i) => (e.scale.y = wink && i === 0 ? 0.12 : eyeOpen));
  }
}
