import * as THREE from 'three';
import { toonRamp } from '../core/gfx';
import { Rng } from '../core/rng';
import type { Planet } from './planet';
import type { FloraKind, FloraSpec } from './planetTypes';
import { ColliderGrid, type Collider } from '../core/physics';

/** Solid flora: [shape, radius, height-or-centre] in units of the instance scale. */
const SOLID: Partial<Record<FloraKind, ['sphere' | 'cyl', number, number]>> = {
  rock: ['sphere', 0.8, 0.2],
  lavaRock: ['cyl', 0.75, 2.0],
  cactus: ['cyl', 0.4, 2.9],
  crystal: ['cyl', 0.35, 2.2],
  iceSpike: ['cyl', 0.45, 2.6],
  lollipop: ['cyl', 0.3, 3.0],
  pine: ['cyl', 0.3, 2.2],
  palm: ['cyl', 0.25, 6.0],
  mushroom: ['cyl', 0.25, 1.4],
  puffball: ['cyl', 0.15, 1.8],
  deadTree: ['cyl', 0.3, 3.2],
  pumpkin: ['sphere', 0.65, 0.55],
  gravestone: ['cyl', 0.45, 1.3],
  ruinTower: ['cyl', 0.72, 5.6],
  ruinBlock: ['cyl', 1.2, 1.9],
  ruinLean: ['cyl', 0.6, 4.2],
  neonSign: ['cyl', 0.1, 3],
  coralBrain: ['sphere', 0.7, 0.5],
  coralBranch: ['cyl', 0.25, 2.2],
  tubeSponge: ['cyl', 0.42, 1.6],
  kelp: ['cyl', 0.08, 5],
  bonsai: ['cyl', 0.2, 1.4],
  mossRock: ['sphere', 0.8, 0.25],
  stoneLantern: ['cyl', 0.25, 1.4],
  bamboo: ['cyl', 0.12, 6],
};

/** `tint` attribute value for parts that keep their own colour and always glow (jack-o'-lantern faces). */
const SELF_GLOW = 2;
/** The same, far brighter: neon. */
const NEON_GLOW = 3;

/** Shared uniform: how strongly glowing flora glows (rises at night). */
export const floraGlow = { value: 0.3 };

const tintMats = new Map<string, THREE.MeshToonMaterial>();
/**
 * Toon material where per-instance colour only tints vertices whose `tint` attribute is 1,
 * so a tree's canopy varies while its trunk stays brown. Glowing variants self-illuminate.
 * Vertices with tint = SELF_GLOW keep their colour and always glow.
 */
function tintMaterial(glow: boolean): THREE.MeshToonMaterial {
  const key = glow ? 'g' : 'n';
  if (tintMats.has(key)) return tintMats.get(key)!;
  const m = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp() });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = floraGlow;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float tint;\nvarying float vTint;\nvarying float vSelf;')
      .replace('vColor.rgb *= instanceColor.rgb;', 'vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, tint > 1.5 ? 0.0 : tint);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTint = tint > 1.5 ? 0.0 : tint;\nvSelf = tint > 2.5 ? 2.6 : tint > 1.5 ? 1.0 : 0.0;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vTint;\nvarying float vSelf;\nuniform float uGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vSelf * (0.45 + uGlow);' + (glow ? '\ntotalEmissiveRadiance += vColor.rgb * vTint * uGlow;' : ''));
  };
  m.customProgramCacheKey = () => 'tint-' + key;
  tintMats.set(key, m);
  return m;
}

/** A coloured, optionally tintable piece of a prop. */
function part(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, m: THREE.Matrix4, tint = 0): THREE.BufferGeometry {
  const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(m);
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const n = g.attributes.position.count;
  const c = new THREE.Color(color);
  const col = new Float32Array(n * 3);
  const tn = new Float32Array(n).fill(tint);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('tint', new THREE.BufferAttribute(tn, 1));
  return g;
}

const M = (x = 0, y = 0, z = 0, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let total = 0;
  for (const p of parts) total += p.attributes.position.count;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3), tin = new Float32Array(total);
  let o = 0;
  for (const p of parts) {
    const n = p.attributes.position.count;
    pos.set(p.attributes.position.array as Float32Array, o * 3);
    nor.set(p.attributes.normal.array as Float32Array, o * 3);
    col.set(p.attributes.color.array as Float32Array, o * 3);
    tin.set(p.attributes.tint.array as Float32Array, o);
    o += n;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('tint', new THREE.BufferAttribute(tin, 1));
  g.computeBoundingSphere();
  return g;
}

const TRUNK = '#9a6b4f';
const BOX = new THREE.BoxGeometry(1, 1, 1);
const NEON = ['#5ff0ff', '#ff5fd8', '#ffd84a', '#9f7fff', '#7fff9f'];
const W = '#ffffff';

/** Procedural prop geometry for each flora kind (y-up, base at origin). */
export function floraGeometry(kind: FloraKind, rng: Rng): THREE.BufferGeometry {
  const sph = (d = 1) => new THREE.IcosahedronGeometry(1, d);
  const cyl = (rt: number, rb: number, s = 7) => new THREE.CylinderGeometry(rt, rb, 1, s);
  const cone = (s = 7) => new THREE.ConeGeometry(1, 1, s);
  switch (kind) {
    case 'lollipop':
      return mergeParts([
        part(cyl(0.22, 0.32), TRUNK, M(0, 1.6, 0, 1, 3.2, 1)),
        part(sph(1), W, M(0, 4.2, 0, 2.2, 2.0, 2.2), 1),
        part(sph(1), W, M(0.9, 3.4, 0.6, 1.3), 1),
        part(sph(1), W, M(-0.8, 3.6, -0.5, 1.2), 1),
      ]);
    case 'pine':
      return mergeParts([
        part(cyl(0.2, 0.3), TRUNK, M(0, 0.8, 0, 1, 1.6, 1)),
        part(cone(8), W, M(0, 2.6, 0, 2.2, 2.6, 2.2), 1),
        part(cone(8), W, M(0, 4.2, 0, 1.7, 2.2, 1.7), 1),
        part(cone(8), W, M(0, 5.6, 0, 1.15, 1.8, 1.15), 1),
      ]);
    case 'bush':
      return mergeParts([
        part(sph(1), W, M(0, 0.5, 0, 0.9, 0.75, 0.9), 1),
        part(sph(1), W, M(0.6, 0.4, 0.2, 0.6), 1),
        part(sph(1), W, M(-0.5, 0.35, -0.3, 0.55), 1),
      ]);
    case 'flower': {
      const parts = [part(cyl(0.025, 0.035, 4), '#4f9e4f', M(0, 0.25, 0, 1, 0.5, 1))];
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        parts.push(part(sph(0), W, M(Math.cos(a) * 0.09, 0.52, Math.sin(a) * 0.09, 0.08, 0.035, 0.08), 1));
      }
      parts.push(part(sph(0), '#ffd84a', M(0, 0.54, 0, 0.055)));
      return mergeParts(parts);
    }
    case 'tuft': {
      const parts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + rng.range(0, 1);
        parts.push(part(cone(3), W, M(Math.cos(a) * 0.12, 0.25, Math.sin(a) * 0.12, 0.06, 0.5, 0.06, Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3), 1));
      }
      return mergeParts(parts);
    }
    case 'rock':
      return mergeParts([
        part(new THREE.DodecahedronGeometry(1, 0), W, M(0, 0.2, 0, 1, 0.65, 0.85, 0, rng.range(0, 3), 0), 1),
        part(new THREE.DodecahedronGeometry(1, 0), W, M(0.7, 0.05, 0.3, 0.45, 0.35, 0.4), 1),
      ]);
    case 'lavaRock':
      return mergeParts([
        part(new THREE.DodecahedronGeometry(1, 0), W, M(0, 0.6, 0, 0.9, 1.4, 0.8), 1),
        part(new THREE.DodecahedronGeometry(1, 0), '#ff7a2a', M(0, 1.6, 0, 0.25, 0.25, 0.25)),
      ]);
    case 'cactus':
      return mergeParts([
        part(new THREE.CapsuleGeometry(0.35, 2.2, 3, 8), W, M(0, 1.45, 0), 1),
        part(new THREE.CapsuleGeometry(0.22, 0.7, 3, 6), W, M(0.55, 1.6, 0, 1, 1, 1, 0, 0, 0), 1),
        part(new THREE.CapsuleGeometry(0.22, 0.5, 3, 6), W, M(-0.5, 1.2, 0), 1),
        part(cyl(0.22, 0.22, 6), W, M(0.38, 1.2, 0, 1, 0.3, 1, 0, 0, Math.PI / 2), 1),
        part(cyl(0.22, 0.22, 6), W, M(-0.36, 0.95, 0, 1, 0.3, 1, 0, 0, Math.PI / 2), 1),
        part(sph(0), '#ff7ab0', M(0, 2.95, 0, 0.18)),
      ]);
    case 'palm': {
      const parts: THREE.BufferGeometry[] = [];
      let x = 0;
      for (let i = 0; i < 5; i++) {
        x += 0.12 * i;
        parts.push(part(cyl(0.2, 0.26, 6), TRUNK, M(x, 0.7 + i * 1.3, 0, 1, 1.35, 1, 0, 0, -0.08 * i)));
      }
      const top = new THREE.Vector3(x + 0.4, 6.9, 0);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        parts.push(part(sph(0), W, M(top.x + Math.cos(a) * 1.4, top.y - 0.35, Math.sin(a) * 1.4, 1.7, 0.18, 0.55, 0, -a, -0.35), 1));
      }
      parts.push(part(sph(0), '#7a5a3a', M(top.x, top.y - 0.4, 0, 0.35)));
      return mergeParts(parts);
    }
    case 'mushroom':
      return mergeParts([
        part(cyl(0.18, 0.28, 8), '#fff6e6', M(0, 0.75, 0, 1, 1.5, 1)),
        part(new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), W, M(0, 1.4, 0, 0.95, 0.65, 0.95), 1),
        part(sph(0), '#ffffff', M(0.4, 1.85, 0.3, 0.12)),
        part(sph(0), '#ffffff', M(-0.3, 1.9, -0.2, 0.09)),
      ]);
    case 'puffball':
      return mergeParts([
        part(cyl(0.1, 0.15, 6), '#d8c8ff', M(0, 0.9, 0, 1, 1.8, 1)),
        part(sph(1), W, M(0, 2.1, 0, 0.8), 1),
        part(sph(1), W, M(0.5, 1.4, 0.2, 0.4), 1),
      ]);
    case 'crystal': {
      const parts: THREE.BufferGeometry[] = [];
      const n = rng.int(2, 4);
      for (let i = 0; i < n; i++) {
        const a = rng.range(0, Math.PI * 2);
        const h = rng.range(1.2, 2.6);
        parts.push(part(new THREE.OctahedronGeometry(1, 0), W, M(Math.cos(a) * 0.3 * i, h * 0.45, Math.sin(a) * 0.3 * i, 0.32, h, 0.32, Math.cos(a) * 0.3 * i, a, Math.sin(a) * 0.3 * i), 1));
      }
      return mergeParts(parts);
    }
    case 'iceSpike':
      return mergeParts([
        part(cone(5), W, M(0, 1.5, 0, 0.6, 3, 0.6), 1),
        part(cone(5), W, M(0.5, 0.8, 0.2, 0.35, 1.6, 0.35, 0.2, 0, -0.3), 1),
      ]);
    case 'deadTree': {
      // a crooked bare tree with curly branches
      const parts = [
        part(cyl(0.16, 0.34, 6), W, M(0, 1.1, 0, 1, 2.2, 1, 0, 0, 0.12), 1),
        part(cyl(0.1, 0.17, 6), W, M(-0.25, 2.9, 0, 1, 1.6, 1, 0, 0, -0.35), 1),
      ];
      const n = rng.int(3, 5);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rng.range(0, 1);
        const y = 1.8 + i * 0.45;
        const len = rng.range(0.9, 1.5);
        const tilt = rng.range(0.7, 1.1);
        parts.push(part(cyl(0.04, 0.09, 5), W, M(Math.cos(a) * len * 0.45, y + len * 0.3, Math.sin(a) * len * 0.45, 1, len, 1, Math.sin(a) * tilt, 0, -Math.cos(a) * tilt), 1));
        // little curl at the tip
        parts.push(part(sph(0), W, M(Math.cos(a) * len * 0.9, y + len * 0.62, Math.sin(a) * len * 0.9, 0.09), 1));
      }
      parts.push(part(sph(0), '#3a2c44', M(0, 0.05, 0, 0.7, 0.15, 0.7)));
      return mergeParts(parts);
    }
    case 'pumpkin': {
      // jack-o'-lantern: ribbed lobes, a curly stem and a glowing carved face (facing +Z)
      const parts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 2;
        parts.push(part(sph(2), W, M(Math.cos(a) * 0.28, 0.55, Math.sin(a) * 0.28, 0.48, 0.52, 0.48), 1));
      }
      parts.push(part(sph(2), W, M(0, 0.55, 0, 0.62, 0.55, 0.62), 1));
      parts.push(part(cyl(0.05, 0.08, 6), '#5a7a3a', M(0.03, 1.12, 0, 1, 0.25, 1, 0, 0, -0.3)));
      parts.push(part(sph(0), '#6fa04a', M(0.15, 1.08, 0.08, 0.16, 0.04, 0.1, 0, 0.4, 0)));
      const glowC = '#ffd84a';
      for (const x of [-0.2, 0.2]) parts.push(part(new THREE.ConeGeometry(1, 1, 3), glowC, M(x, 0.7, 0.75, 0.11, 0.04, 0.13, -Math.PI / 2, 0, 0), SELF_GLOW));
      parts.push(part(new THREE.ConeGeometry(1, 1, 3), glowC, M(0, 0.56, 0.78, 0.06, 0.04, 0.07, -Math.PI / 2, 0, 0), SELF_GLOW));
      parts.push(part(new THREE.TorusGeometry(0.24, 0.045, 4, 12, Math.PI), glowC, M(0, 0.5, 0.74, 1, 0.8, 1, 0, 0, Math.PI), SELF_GLOW));
      return mergeParts(parts);
    }
    case 'gravestone': {
      // rounded headstone on a little mound, with a few carved lines of somebody's name
      const slab = new THREE.CylinderGeometry(0.45, 0.45, 0.22, 14, 1, false, -Math.PI / 2, Math.PI);
      return mergeParts([
        part(new THREE.BoxGeometry(0.9, 0.9, 0.22), W, M(0, 0.45, 0, 1, 1, 1, -0.08, 0, 0.03), 1),
        part(slab, W, M(0, 0.9, -0.035, 1, 1, 1, -Math.PI / 2 - 0.08, 0, 0.03), 1),
        part(new THREE.BoxGeometry(0.42, 0.05, 0.03), '#6a6288', M(0.02, 0.82, 0.125, 1, 1, 1, -0.08, 0, 0.03)),
        part(new THREE.BoxGeometry(0.32, 0.05, 0.03), '#6a6288', M(0.02, 0.7, 0.13, 1, 1, 1, -0.08, 0, 0.03)),
        part(new THREE.BoxGeometry(0.36, 0.05, 0.03), '#6a6288', M(0.02, 0.58, 0.14, 1, 1, 1, -0.08, 0, 0.03)),
        part(sph(1), '#4a3a50', M(0, 0, 0.55, 0.6, 0.15, 0.85)),
      ]);
    }
    case 'ruinTower': {
      // a tall block with neon floors and a few lit windows, its top broken away
      const neon = rng.pick(NEON);
      const lit = rng.pick(NEON.filter((c) => c !== neon));
      const w = rng.range(1.15, 1.45);
      const h = rng.range(4.8, 6);
      const parts = [part(BOX, W, M(0, h / 2, 0, w, h, w), 1)];
      for (let y = 0.8; y < h - 0.4; y += rng.range(0.9, 1.3)) parts.push(part(BOX, neon, M(0, y, 0, w + 0.03, 0.07, w + 0.03), NEON_GLOW));
      for (const [nx, nz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
        for (let i = 0; i < 9; i++) {
          if (!rng.chance(0.55)) continue;
          const across = rng.range(-0.34, 0.34) * w;
          const y = rng.range(0.5, h - 0.4);
          parts.push(part(BOX, lit, M(nx * (w / 2 + 0.01) + nz * across, y, nz * (w / 2 + 0.01) + nx * across, nx ? 0.02 : 0.17, 0.22, nz ? 0.02 : 0.17), NEON_GLOW));
        }
      }
      // what's left of the upper floors, and a bent mast
      parts.push(part(BOX, W, M(-w * 0.2, h + 0.3, -w * 0.15, w * 0.55, 0.65, w * 0.6, 0.08, 0, 0.1), 1));
      parts.push(part(BOX, W, M(w * 0.28, h + 0.1, w * 0.25, w * 0.35, 0.3, w * 0.4, -0.1, 0.3, -0.12), 1));
      parts.push(part(BOX, '#3a3650', M(w * 0.2, h + 0.6, -w * 0.2, 0.05, 1.3, 0.05, 0, 0, -0.22)));
      parts.push(part(BOX, neon, M(w * 0.05, h + 1.2, -w * 0.2, 0.1, 0.1, 0.1), NEON_GLOW));
      return mergeParts(parts);
    }
    case 'ruinBlock': {
      // a wide, low building with a corner missing
      const neon = rng.pick(NEON);
      const lit = rng.pick(NEON.filter((c) => c !== neon));
      const parts = [
        part(BOX, W, M(-0.3, 0.8, 0, 2.2, 1.6, 2), 1),
        part(BOX, W, M(0.95, 0.4, -0.35, 0.7, 0.8, 1.3), 1),
        part(BOX, W, M(-0.65, 1.95, -0.25, 1.1, 0.7, 1.1, 0, 0, 0.05), 1),
        part(BOX, neon, M(-0.3, 1.25, 0, 2.23, 0.05, 2.03), NEON_GLOW),
        part(BOX, neon, M(0.95, 0.6, -0.35, 0.73, 0.04, 1.33), NEON_GLOW),
      ];
      for (let i = 0; i < 5; i++) parts.push(part(BOX, lit, M(-1.1 + i * 0.4, 0.75, 1.01, 0.22, 0.32, 0.02), NEON_GLOW));
      for (let i = 0; i < 3; i++) parts.push(part(BOX, lit, M(-1.42, 0.75, -0.6 + i * 0.5, 0.02, 0.32, 0.26), NEON_GLOW));
      parts.push(part(BOX, '#3a3650', M(-0.7, 2.55, -0.3, 0.3, 0.5, 0.3)));
      return mergeParts(parts);
    }
    case 'ruinLean': {
      // a tower that's started to topple, on a heap of its own lower floors
      const neon = rng.pick(NEON);
      const tilt = rng.range(0.14, 0.26);
      const parts = [
        part(BOX, W, M(0.5, 2.5, 0, 1, 4.6, 1, 0, 0, -tilt), 1),
        part(BOX, W, M(0.05, 0.45, 0, 1.9, 0.9, 1.6, 0, 0.3, 0.02), 1),
        part(BOX, neon, M(1.04, 4.75, 0, 1.05, 0.05, 1.05, 0, 0, -tilt), NEON_GLOW),
      ];
      for (let i = 0; i < 4; i++) {
        const along = 1.4 + i * 0.9;
        parts.push(part(BOX, neon, M(0.5 + (along - 2.5) * Math.sin(tilt), along, 0, 1.03, 0.05, 1.03, 0, 0, -tilt), NEON_GLOW));
      }
      return mergeParts(parts);
    }
    case 'neonSign': {
      // a pole with a big glowing sign that's still lit, after all this time
      const a = rng.pick(NEON);
      const b = rng.pick(NEON.filter((c) => c !== a));
      const parts = [
        part(BOX, W, M(0, 1.6, 0, 0.14, 3.2, 0.14), 1),
        part(BOX, W, M(0.55, 3, 0, 1.45, 1, 0.1), 1),
        part(BOX, a, M(0.55, 3, 0.06, 1.3, 0.85, 0.02), NEON_GLOW),
        part(BOX, a, M(0.55, 3, -0.06, 1.3, 0.85, 0.02), NEON_GLOW),
      ];
      // made-up lettering
      for (const z of [0.075, -0.075]) {
        for (let r = 0; r < 3; r++) {
          for (let i = 0; i < 5; i++) {
            if (rng.chance(0.3)) continue;
            parts.push(part(BOX, '#1c1830', M(0.05 + i * 0.25, 3.26 - r * 0.26, z, 0.17, 0.14, 0.01)));
          }
        }
      }
      parts.push(part(BOX, b, M(-0.18, 1.9, 0.09, 0.22, 1.1, 0.03), NEON_GLOW));
      return mergeParts(parts);
    }
    case 'rubble': {
      const parts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 5; i++) {
        const s = rng.range(0.25, 0.7);
        parts.push(part(BOX, W, M(rng.range(-0.7, 0.7), s * 0.35, rng.range(-0.7, 0.7), s, s * rng.range(0.5, 1), s * rng.range(0.6, 1.2), rng.range(-0.5, 0.5), rng.range(0, 3), rng.range(-0.5, 0.5)), 1));
      }
      return mergeParts(parts);
    }
    case 'coralBranch': {
      // stout pink fingers, forking as they go
      const parts: THREE.BufferGeometry[] = [part(sph(1), W, M(0, 0.15, 0, 0.5, 0.25, 0.5), 1)];
      const n = rng.int(5, 7);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rng.range(0, 0.5);
        const lean = rng.range(0.2, 0.55);
        const len = rng.range(1.5, 2.6);
        const x = Math.cos(a) * Math.sin(lean) * len * 0.5, z = Math.sin(a) * Math.sin(lean) * len * 0.5;
        parts.push(part(cyl(0.09, 0.15, 6), W, M(x, Math.cos(lean) * len * 0.5 + 0.1, z, 1, len, 1, Math.sin(a) * lean, 0, -Math.cos(a) * lean), 1));
        parts.push(part(sph(1), W, M(x * 2, Math.cos(lean) * len + 0.1, z * 2, 0.12), 1));
        // a side branch
        const b = len * 0.55;
        parts.push(part(cyl(0.06, 0.09, 5), W, M(x * 1.2 + Math.cos(a + 1) * 0.15, Math.cos(lean) * b + 0.3, z * 1.2 + Math.sin(a + 1) * 0.15, 1, 0.7, 1, Math.sin(a + 1) * 0.7, 0, -Math.cos(a + 1) * 0.7), 1));
      }
      return mergeParts(parts);
    }
    case 'coralBrain': {
      // a big soft dome, with winding ridges
      const parts = [part(sph(2), W, M(0, 0.45, 0, 1, 0.8, 1), 1)];
      for (let i = 0; i < 7; i++) {
        const y = 0.15 + i * 0.13;
        const r = Math.sqrt(Math.max(0.02, 1 - ((y - 0.45) / 0.8) ** 2)) * 1.01;
        parts.push(part(new THREE.TorusGeometry(r, 0.035, 5, 22), '#ffffff', M(rng.range(-0.02, 0.02), y, rng.range(-0.02, 0.02), 1, 1, 1, Math.PI / 2 + rng.range(-0.08, 0.08), rng.range(-0.08, 0.08), 0), 0.6));
      }
      return mergeParts(parts);
    }
    case 'coralFan': {
      // a lacy fan standing on edge
      const parts = [part(cyl(0.06, 0.1, 5), W, M(0, 0.25, 0, 1, 0.5, 1), 1)];
      parts.push(part(sph(1), W, M(0, 1.2, 0, 1.15, 1.05, 0.04), 1));
      for (let i = 0; i < 9; i++) {
        const a = (i - 4) * 0.28;
        const len = 2.1;
        parts.push(part(cyl(0.02, 0.04, 4), '#fff4f8', M(Math.sin(a) * len * 0.5, 0.3 + Math.cos(a) * len * 0.5, 0.04, 1, len, 1, 0, 0, -a), 0.5));
      }
      return mergeParts(parts);
    }
    case 'tubeSponge': {
      const parts: THREE.BufferGeometry[] = [];
      for (const [x, z, h, r] of [[0, 0, 2.2, 0.32], [0.45, 0.15, 1.5, 0.24], [-0.35, 0.3, 1.2, 0.22], [0.05, -0.42, 1.7, 0.26]] as const) {
        parts.push(part(cyl(r, r * 0.82, 10), W, M(x, h / 2, z, 1, h, 1), 1));
        parts.push(part(new THREE.CylinderGeometry(r * 0.68, r * 0.68, 0.02, 10), '#5f3a4f', M(x, h + 0.01, z)));
      }
      return mergeParts(parts);
    }
    case 'anemone': {
      // a soft mound of fat tentacles with bright tips
      const parts = [part(sph(1), W, M(0, 0.18, 0, 0.62, 0.3, 0.62), 1)];
      const n = 22;
      for (let i = 0; i < n; i++) {
        const y = i / n;
        const a = i * 2.399963;
        const r = Math.sqrt(y) * 0.5;
        const lean = r * 1.1;
        const len = 0.7 + rng.range(-0.1, 0.15);
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        parts.push(part(cyl(0.035, 0.06, 5), W, M(x + Math.cos(a) * Math.sin(lean) * len * 0.5, 0.35 + Math.cos(lean) * len * 0.5, z + Math.sin(a) * Math.sin(lean) * len * 0.5, 1, len, 1, Math.sin(a) * lean, 0, -Math.cos(a) * lean), 1));
        parts.push(part(sph(0), '#fff0c8', M(x + Math.cos(a) * Math.sin(lean) * len, 0.35 + Math.cos(lean) * len, z + Math.sin(a) * Math.sin(lean) * len, 0.05), SELF_GLOW));
      }
      return mergeParts(parts);
    }
    case 'kelp': {
      // a tall ribbon with leaves, waving to one side and back (frozen mid-wave)
      const parts: THREE.BufferGeometry[] = [];
      const ph = rng.range(0, 6);
      for (let i = 0; i < 12; i++) {
        const y = i * 0.5;
        const x = Math.sin(y * 0.8 + ph) * 0.3, z = Math.cos(y * 0.5 + ph) * 0.2;
        parts.push(part(cyl(0.035, 0.05, 5), W, M(x, y + 0.25, z, 1, 0.56, 1, 0, 0, -Math.cos(y * 0.8 + ph) * 0.24), 1));
        const side = i % 2 ? 1 : -1;
        parts.push(part(sph(1), W, M(x + side * 0.3, y + 0.32, z, 0.32, 0.1, 0.1, 0, 0, side * 0.5), 1));
      }
      return mergeParts(parts);
    }
    case 'seaShell': {
      // half a spiral shell on the sand, or a scallop
      const parts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 9; i++) {
        const t = i / 9;
        const a = t * Math.PI * 3.4;
        const r = 0.34 * (1 - t);
        parts.push(part(sph(1), i % 2 ? W : '#ffffff', M(Math.cos(a) * r, 0.2 + t * 0.34, Math.sin(a) * r, 0.25 * (1 - t * 0.75)), i % 2 ? 1 : 0.5));
      }
      return mergeParts(parts);
    }
    case 'bonsai': {
      // a little old tree: a twisty trunk, and clouds of leaves on its branches
      const bark = '#7a5f4f';
      const parts = [
        part(sph(1), '#6f7f5f', M(0, 0.05, 0, 0.75, 0.16, 0.75)),
        part(cyl(0.11, 0.2, 7), bark, M(0.05, 0.42, 0, 1, 0.9, 1, 0, 0, -0.28)),
        part(cyl(0.08, 0.12, 6), bark, M(0.08, 1.05, 0, 1, 0.75, 1, 0, 0, 0.42)),
        part(cyl(0.05, 0.07, 5), bark, M(0.38, 0.95, 0.08, 1, 0.7, 1, 0, 0, -1)),
        part(cyl(0.05, 0.07, 5), bark, M(-0.28, 1.5, -0.05, 1, 0.55, 1, 0, 0, 0.9)),
      ];
      parts.push(part(sph(1), W, M(-0.1, 1.72, 0, 0.72, 0.36, 0.62), 1));
      parts.push(part(sph(1), W, M(0.72, 1.15, 0.1, 0.55, 0.26, 0.48), 1));
      parts.push(part(sph(1), W, M(-0.62, 1.55, -0.08, 0.42, 0.22, 0.38), 1));
      return mergeParts(parts);
    }
    case 'mossRock':
      // grey stone under a soft green cap
      return mergeParts([
        part(sph(1), '#a0a098', M(0, 0.25, 0, 1, 0.68, 0.85)),
        part(sph(1), W, M(0, 0.55, 0, 0.92, 0.46, 0.8), 1),
        part(sph(1), W, M(0.45, 0.32, 0.45, 0.42, 0.2, 0.36), 1),
      ]);
    case 'stoneLantern': {
      // a stone lantern, its little window lit
      const stone = W;
      return mergeParts([
        part(cyl(0.3, 0.38, 6), stone, M(0, 0.08, 0, 1, 0.16, 1), 1),
        part(cyl(0.09, 0.13, 6), stone, M(0, 0.5, 0, 1, 0.75, 1), 1),
        part(cyl(0.26, 0.2, 6), stone, M(0, 0.92, 0, 1, 0.1, 1), 1),
        part(BOX, '#ffe28a', M(0, 1.14, 0, 0.32, 0.3, 0.32), SELF_GLOW),
        part(cyl(0.05, 0.42, 6), stone, M(0, 1.42, 0, 1, 0.26, 1), 1),
        part(sph(0), stone, M(0, 1.6, 0, 0.08), 1),
        part(sph(1), '#7fae6a', M(0.15, 1.38, 0.1, 0.18, 0.06, 0.16)),
      ]);
    }
    case 'bamboo': {
      // a few green canes with ringed joints and sprays of leaves
      const parts: THREE.BufferGeometry[] = [];
      for (const [x, z, h] of [[0, 0, 7], [0.5, 0.2, 5.6], [-0.35, 0.4, 6.2], [0.1, -0.5, 4.8]] as const) {
        parts.push(part(cyl(0.07, 0.09, 7), W, M(x, h / 2, z, 1, h, 1), 1));
        for (let y = 0.9; y < h; y += 0.95) parts.push(part(cyl(0.1, 0.1, 7), '#5f8f4f', M(x, y, z, 1, 0.04, 1)));
        for (const side of [-1, 1]) parts.push(part(sph(1), '#7fbf6f', M(x + side * 0.42, h - 0.5, z, 0.5, 0.05, 0.14, 0, 0, side * 0.45)));
      }
      return mergeParts(parts);
    }
    case 'zenGarden': {
      // a round bed of raked sand, ringed around three stones
      const y = 0.16;
      const parts = [part(new THREE.CylinderGeometry(1.2, 1.25, 0.03, 32), W, M(0, y, 0), 1)];
      for (const r of [0.45, 0.62, 0.79, 0.96, 1.12]) parts.push(part(new THREE.TorusGeometry(r, 0.012, 4, 40), '#d0c8a8', M(0, y + 0.018, 0, 1, 1, 1, Math.PI / 2, 0, 0)));
      parts.push(part(sph(1), '#8a8a82', M(0, y + 0.1, 0, 0.26, 0.22, 0.22)));
      parts.push(part(sph(1), '#7a7a72', M(0.26, y + 0.05, 0.12, 0.13, 0.1, 0.12)));
      parts.push(part(sph(1), '#7fa86a', M(-0.2, y + 0.05, -0.15, 0.11, 0.08, 0.1)));
      return mergeParts(parts);
    }
    case 'circuit': {
      // glowing traces in the ground, turning square corners
      const a = rng.pick(NEON);
      const b = rng.pick(NEON.filter((c) => c !== a));
      const y = 0.17;
      return mergeParts([
        part(BOX, a, M(0, y, 0, 3, 0.02, 0.05), NEON_GLOW),
        part(BOX, a, M(1.5, y, 0.75, 0.05, 0.02, 1.5), NEON_GLOW),
        part(BOX, a, M(2.1, y, 1.5, 1.2, 0.02, 0.05), NEON_GLOW),
        part(BOX, a, M(-0.6, y, -0.6, 0.05, 0.02, 1.2), NEON_GLOW),
        part(BOX, b, M(-1.5, y, 0, 0.2, 0.02, 0.2), NEON_GLOW),
        part(BOX, b, M(2.7, y, 1.5, 0.2, 0.02, 0.2), NEON_GLOW),
        part(BOX, b, M(-0.6, y, -1.2, 0.16, 0.02, 0.16), NEON_GLOW),
      ]);
    }
  }
}

const CLUSTER: Partial<Record<FloraKind, [number, number]>> = {
  flower: [24, 7], tuft: [30, 9], bush: [6, 8], lollipop: [7, 22], pine: [9, 22], palm: [4, 14], rock: [3, 10],
  cactus: [3, 14], mushroom: [6, 12], crystal: [4, 8], iceSpike: [4, 10], lavaRock: [3, 10], puffball: [4, 10],
  deadTree: [3, 16], pumpkin: [5, 6], gravestone: [6, 8],
  ruinTower: [3, 42], ruinBlock: [3, 46], ruinLean: [2, 40], neonSign: [3, 46], rubble: [4, 26], circuit: [3, 30],
  coralBranch: [6, 14], coralBrain: [4, 14], coralFan: [5, 13], tubeSponge: [4, 12], anemone: [7, 12], kelp: [8, 11], seaShell: [3, 16],
  bonsai: [3, 16], mossRock: [4, 12], stoneLantern: [3, 14], bamboo: [5, 7], zenGarden: [1, 1],
};

interface Chunk { dir: THREE.Vector3; meshes: THREE.InstancedMesh[] }

/** All the scattered decorative plants/rocks on a planet, split into culled chunks. */
export class FloraField {
  readonly group = new THREE.Group();
  /** Planet-local colliders for rocks, trunks, cacti, crystals… */
  readonly grid = new ColliderGrid(10);
  /** The buildings among them (which stop the ship as well as you). */
  readonly buildings: Extract<Collider, { kind: 'cyl' }>[] = [];
  private chunks: Chunk[] = [];
  /** Each instance's collider (if it has one), per mesh. */
  private solids = new Map<THREE.InstancedMesh, (Collider | null)[]>();
  /** Instances hidden by tuckAway, with the matrices to put back. */
  private tucked: { im: THREE.InstancedMesh; i: number; m: THREE.Matrix4; col: Collider | null }[] = [];

  constructor(private planet: Planet, rng: Rng) {
    const byChunk: Map<number, { spec: FloraSpec; geo: THREE.BufferGeometry; mats: THREE.Matrix4[]; cols: THREE.Color[]; solids: (Collider | null)[] }[]> = new Map();
    const dir = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion();
    const qYaw = new THREE.Quaternion();
    // (only worlds with districts draw numbers for them, so every other seed comes out as it always did)
    const districts: [number, number, number][] = [];
    for (let i = 0; i < (planet.type.districts ?? 0); i++) districts.push(rng.dir());
    const standing: { d: THREE.Vector3; r: number }[] = [];
    for (const spec of planet.type.flora) {
      const geo = floraGeometry(spec.kind, rng);
      const [csize, spread] = CLUSTER[spec.kind] ?? [3, 8];
      const lists = new Map<number, { mats: THREE.Matrix4[]; cols: THREE.Color[]; solids: (Collider | null)[] }>();
      let placed = 0;
      let attempts = 0;
      while (placed < spec.count && attempts < spec.count * 4) {
        attempts++;
        const [x, y, z] = spec.district ? rng.pick(districts) : rng.dir();
        const center = new THREE.Vector3(x, y, z);
        const clusterColor = new THREE.Color(rng.pick(spec.colors));
        for (let k = 0; k < csize && placed < spec.count; k++) {
          // offset within the cluster along the tangent plane
          tmp.set(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).multiplyScalar(spread / planet.R);
          dir.copy(center).add(tmp).normalize();
          const h = planet.heightAt(dir);
          const biome = planet.biomeAt(dir.x, dir.y, dir.z, h);
          if (!spec.biomes.includes(biome)) continue;
          const s = rng.range(spec.scale[0], spec.scale[1]);
          if (spec.district) {
            const r = (SOLID[spec.kind]?.[1] ?? 0.5) * s;
            if (standing.some((o) => o.d.angleTo(dir) * planet.R < o.r + r + 1.5)) continue;
            standing.push({ d: dir.clone(), r });
          }
          q.setFromUnitVectors(up, dir);
          qYaw.setFromAxisAngle(up, rng.range(0, Math.PI * 2));
          q.multiply(qYaw);
          const p = dir.clone().multiplyScalar(planet.R + h - 0.15 * s);
          const m = new THREE.Matrix4().compose(p, q.clone(), new THREE.Vector3(s, s * rng.range(0.85, 1.15), s));
          const solid = SOLID[spec.kind];
          let col: Collider | null = null;
          if (solid) {
            const [shape, r, h] = solid;
            col = shape === 'sphere' ? { kind: 'sphere', c: p.clone().addScaledVector(dir, h * s), r: r * s } : { kind: 'cyl', base: p.clone(), axis: dir.clone(), r: r * s, h: h * s };
            this.grid.add(col);
            if (spec.district && col.kind === 'cyl') this.buildings.push(col);
          }
          const cid = chunkId(dir);
          let l = lists.get(cid);
          if (!l) lists.set(cid, (l = { mats: [], cols: [], solids: [] }));
          l.mats.push(m);
          l.solids.push(col);
          const c = clusterColor.clone();
          c.offsetHSL(rng.range(-0.02, 0.02), 0, rng.range(-0.06, 0.06));
          l.cols.push(c);
          placed++;
        }
      }
      for (const [cid, l] of lists) {
        if (!byChunk.has(cid)) byChunk.set(cid, []);
        byChunk.get(cid)!.push({ spec, geo, ...l });
      }
    }
    for (const [cid, entries] of byChunk) {
      const chunk: Chunk = { dir: chunkCenter(cid), meshes: [] };
      for (const e of entries) {
        const im = new THREE.InstancedMesh(e.geo, tintMaterial(!!e.spec.glow), e.mats.length);
        e.mats.forEach((m, i) => { im.setMatrixAt(i, m); im.setColorAt(i, e.cols[i]); });
        im.instanceMatrix.needsUpdate = true;
        im.computeBoundingSphere();
        this.solids.set(im, e.solids);
        chunk.meshes.push(im);
        this.group.add(im);
      }
      this.chunks.push(chunk);
    }
  }

  /**
   * Hide every plant/rock for which `under(position, scale)` is true (planet-local), along with its collider,
   * so nothing pokes through the landed ship. Whatever was tucked away before comes back first; with no test, that's all it does.
   */
  tuckAway(under?: (pos: THREE.Vector3, scale: number) => boolean) {
    for (const t of this.tucked) {
      t.im.setMatrixAt(t.i, t.m);
      t.im.instanceMatrix.needsUpdate = true;
      if (t.col) t.col.off = false;
    }
    this.tucked = [];
    if (!under) return;
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    const gone = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const c of this.chunks) {
      for (const im of c.meshes) {
        const solids = this.solids.get(im)!;
        for (let i = 0; i < im.count; i++) {
          im.getMatrixAt(i, m);
          m.decompose(p, q, s);
          if (!under(p, s.x)) continue;
          const col = solids[i];
          this.tucked.push({ im, i, m: m.clone(), col });
          im.setMatrixAt(i, gone);
          im.instanceMatrix.needsUpdate = true;
          if (col) col.off = true;
        }
      }
    }
  }

  /** Clear everything within `r` metres of a surface direction for good (a landmark's standing there). */
  clearAround(dir: THREE.Vector3, r: number) {
    const m = new THREE.Matrix4(), p = new THREE.Vector3();
    const gone = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const c of this.chunks) {
      for (const im of c.meshes) {
        const solids = this.solids.get(im)!;
        for (let i = 0; i < im.count; i++) {
          im.getMatrixAt(i, m);
          p.setFromMatrixPosition(m);
          if (p.lengthSq() < 1 || p.normalize().angleTo(dir) * this.planet.R > r) continue;
          im.setMatrixAt(i, gone);
          im.instanceMatrix.needsUpdate = true;
          const col = solids[i];
          if (col) col.off = true;
        }
      }
    }
  }

  /** Horizon/distance culling; camLocal is the camera position in planet-local space. */
  cull(camLocal: THREE.Vector3) {
    const d = camLocal.length();
    const R = this.planet.R;
    if (d > R * 3.5) { this.group.visible = false; return; }
    this.group.visible = true;
    const camDir = camLocal.clone().divideScalar(d);
    // how far around the planet we can see from this altitude
    const horizon = Math.acos(Math.min(1, R / d));
    const limit = Math.cos(Math.min(Math.PI, horizon + 0.55));
    for (const c of this.chunks) {
      const vis = c.dir.dot(camDir) > limit;
      for (const m of c.meshes) m.visible = vis;
    }
  }
}

function chunkId(d: THREE.Vector3): number {
  const ax = Math.abs(d.x), ay = Math.abs(d.y), az = Math.abs(d.z);
  let f: number, u: number, v: number;
  if (ax >= ay && ax >= az) { f = d.x > 0 ? 0 : 1; u = d.y / ax; v = d.z / ax; }
  else if (ay >= az) { f = d.y > 0 ? 2 : 3; u = d.x / ay; v = d.z / ay; }
  else { f = d.z > 0 ? 4 : 5; u = d.x / az; v = d.y / az; }
  const iu = Math.min(2, Math.floor((u + 1) * 1.5));
  const iv = Math.min(2, Math.floor((v + 1) * 1.5));
  return f * 9 + iv * 3 + iu;
}

function chunkCenter(id: number): THREE.Vector3 {
  const f = Math.floor(id / 9);
  const iv = Math.floor((id % 9) / 3);
  const iu = id % 3;
  const u = (iu + 0.5) / 1.5 - 1;
  const v = (iv + 0.5) / 1.5 - 1;
  const s = f % 2 === 0 ? 1 : -1;
  const axis = Math.floor(f / 2);
  if (axis === 0) return new THREE.Vector3(s, u, v).normalize();
  if (axis === 1) return new THREE.Vector3(u, s, v).normalize();
  return new THREE.Vector3(u, v, s).normalize();
}
