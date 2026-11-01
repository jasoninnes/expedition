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
};

/** `tint` attribute value for parts that keep their own colour and always glow (jack-o'-lantern faces). */
const SELF_GLOW = 2;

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
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTint = tint > 1.5 ? 0.0 : tint;\nvSelf = tint > 1.5 ? 1.0 : 0.0;');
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
      // rounded headstone on a little mound, with a carved cross
      const slab = new THREE.CylinderGeometry(0.45, 0.45, 0.22, 14, 1, false, -Math.PI / 2, Math.PI);
      return mergeParts([
        part(new THREE.BoxGeometry(0.9, 0.9, 0.22), W, M(0, 0.45, 0, 1, 1, 1, -0.08, 0, 0.03), 1),
        part(slab, W, M(0, 0.9, -0.035, 1, 1, 1, -Math.PI / 2 - 0.08, 0, 0.03), 1),
        part(new THREE.BoxGeometry(0.08, 0.38, 0.03), '#6a6288', M(0.02, 0.75, 0.12, 1, 1, 1, -0.08, 0, 0.03)),
        part(new THREE.BoxGeometry(0.26, 0.08, 0.03), '#6a6288', M(0.02, 0.82, 0.125, 1, 1, 1, -0.08, 0, 0.03)),
        part(sph(1), '#4a3a50', M(0, 0, 0.55, 0.6, 0.15, 0.85)),
      ]);
    }
  }
}

const CLUSTER: Partial<Record<FloraKind, [number, number]>> = {
  flower: [24, 7], tuft: [30, 9], bush: [6, 8], lollipop: [7, 22], pine: [9, 22], palm: [4, 14], rock: [3, 10],
  cactus: [3, 14], mushroom: [6, 12], crystal: [4, 8], iceSpike: [4, 10], lavaRock: [3, 10], puffball: [4, 10],
  deadTree: [3, 16], pumpkin: [5, 6], gravestone: [6, 8],
};

interface Chunk { dir: THREE.Vector3; meshes: THREE.InstancedMesh[] }

/** All the scattered decorative plants/rocks on a planet, split into culled chunks. */
export class FloraField {
  readonly group = new THREE.Group();
  /** Planet-local colliders for rocks, trunks, cacti, crystals… */
  readonly grid = new ColliderGrid(10);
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
    for (const spec of planet.type.flora) {
      const geo = floraGeometry(spec.kind, rng);
      const [csize, spread] = CLUSTER[spec.kind] ?? [3, 8];
      const lists = new Map<number, { mats: THREE.Matrix4[]; cols: THREE.Color[]; solids: (Collider | null)[] }>();
      let placed = 0;
      let attempts = 0;
      while (placed < spec.count && attempts < spec.count * 4) {
        attempts++;
        const [x, y, z] = rng.dir();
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
