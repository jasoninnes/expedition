import * as THREE from 'three';
import type { NoiseFunction3D } from 'simplex-noise';
import { Rng, makeNoise, fbm, ridged, smoothstep, clamp } from '../core/rng';
import { toonRamp } from '../core/gfx';
import { STAR } from './stars';
import type { Biome, PlanetType } from './planetTypes';
import type { PlanetFeatures } from './features';

const N_HIGH = 192;
const LOD_STEP = 4;

// Cube faces: normal n, tangents a, b with a × b = n (so triangles wind outward).
const FACES: [number[], number[], number[]][] = [
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
];

const Q = Math.PI / 4;

export interface OrbitInfo {
  radius: number;
  angle0: number;
  angVel: number;
}

/** A planet: terrain, water, atmosphere, and the local frame that everything on it lives in. */
export class Planet {
  readonly group = new THREE.Group();
  readonly R: number;
  readonly seaLevel: number;
  /** Terrain relief scales with planet size so small worlds aren't all mountain. */
  readonly heightScale: number;
  readonly hasLiquid: boolean;
  readonly spinRate: number;
  spinOffset = 0;
  readonly tilt: THREE.Quaternion;
  readonly heights: Float32Array[] = [];
  private noiseA: NoiseFunction3D;
  private noiseB: NoiseFunction3D;
  private noiseC: NoiseFunction3D;
  private noiseM: NoiseFunction3D;
  terrainMat!: THREE.MeshToonMaterial;
  water: THREE.Mesh | null = null;
  atmosphere!: THREE.Mesh;
  private craters: { x: number; y: number; z: number; r: number; depth: number }[] = [];
  lod!: THREE.LOD;
  /** Things that want per-frame updates while the player is near (creatures, flora, landmarks). */
  content: { update(dt: number, t: number): void } | null = null;
  readonly fogMaterials: THREE.Material[] = [];
  features: PlanetFeatures | null = null;

  constructor(
    readonly index: number,
    readonly name: string,
    readonly type: PlanetType,
    readonly orbit: OrbitInfo,
    readonly rng: Rng,
  ) {
    this.R = Math.round(rng.range(300, 460));
    this.heightScale = this.R / 520;
    this.seaLevel = type.seaLevel * this.heightScale;
    this.hasLiquid = !!type.water && type.water.kind !== 'ice';
    this.noiseA = makeNoise(rng);
    this.noiseB = makeNoise(rng);
    this.noiseC = makeNoise(rng);
    this.noiseM = makeNoise(rng);
    // A "day" lasts 6–9 minutes (longer around some stars).
    this.spinRate = (Math.PI * 2) / (rng.range(360, 540) * STAR.dayLength);
    this.tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0.3).normalize(), rng.range(0.1, 0.4));
    this.group.name = name;
    // (only worlds that have them draw numbers for them, so every other seed comes out as it always did)
    for (let i = 0; i < (type.craters ?? 0); i++) {
      const [x, y, z] = rng.dir();
      const r = rng.range(0.09, 0.26);
      this.craters.push({ x, y, z, r, depth: r * this.R * rng.range(0.24, 0.38) });
    }
  }

  /** Raw terrain height (metres above R) for a unit direction in planet-local space. */
  rawHeight(x: number, y: number, z: number): number {
    const t = this.type;
    const f = t.freq;
    const c = fbm(this.noiseA, x * f, y * f, z * f, 5) + t.bias;
    const mMask = smoothstep(0.05, 0.45, c);
    const m = ridged(this.noiseB, x * f * 2.2, y * f * 2.2, z * f * 2.2, 5);
    let h = (c * t.continentAmp * 1.1 + m * m * t.mountainAmp * mMask) * this.heightScale;
    h += fbm(this.noiseC, x * 9, y * 9, z * 9, 3) * t.detailAmp;
    if (t.dunes) {
      const d = 1 - Math.abs(this.noiseC(x * 14, y * 5, z * 14));
      h += d * d * t.dunes * smoothstep(-0.1, 0.2, c) * (1 - mMask);
    }
    for (const k of this.craters) {
      const gap = 1 - (x * k.x + y * k.y + z * k.z);
      if (gap > k.r * k.r * 2) continue; // (too far off to matter: the rim's gone by 1.4 radii)
      const u = Math.sqrt(2 * gap) / k.r;
      // a smooth bowl with a raised rim
      if (u < 1) h -= k.depth * (1 - u * u);
      h += k.depth * 0.3 * Math.exp(-(((u - 1) / 0.2) ** 2));
    }
    // gentle beaches: flatten heights near sea level
    const rel = h - this.seaLevel;
    if (rel > 0 && rel < 6) h = this.seaLevel + rel * (0.4 + 0.6 * (rel / 6));
    if (rel < 0) h = this.seaLevel + rel * 0.7;
    return h;
  }

  moisture(x: number, y: number, z: number): number {
    return this.noiseM(x * 2.5, y * 2.5, z * 2.5);
  }

  biomeAt(x: number, y: number, z: number, h: number): Biome {
    const rel = h - this.seaLevel;
    if (this.type.water && rel < -0.5) return 'sea';
    if (this.type.polarCaps) {
      const lat = Math.abs(y) + this.moisture(x, y, z) * 0.06;
      if (lat > 0.84) return 'polar';
    }
    if (rel < 3.5 && this.type.water) return 'beach';
    const hs = (this.type.mountainAmp * 0.45 + this.type.continentAmp * 0.6) * this.heightScale;
    if (h > hs * 1.25) return 'peak';
    if (h > hs * 0.75) return 'high';
    return 'low';
  }

  build() {
    const t0 = performance.now();
    // 1. sample heights on the high-res cube-sphere grid
    const N = N_HIGH;
    const dir = new THREE.Vector3();
    for (let f = 0; f < 6; f++) {
      const hs = new Float32Array((N + 1) * (N + 1));
      for (let j = 0; j <= N; j++) {
        for (let i = 0; i <= N; i++) {
          this.gridDir(f, i / N, j / N, dir);
          hs[j * (N + 1) + i] = this.rawHeight(dir.x, dir.y, dir.z);
        }
      }
      this.heights.push(hs);
    }

    this.terrainMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp() });
    if (this.type.groundGlow) {
      this.terrainMat.emissive.set(this.type.groundGlow.color);
      this.terrainMat.emissiveIntensity = this.type.groundGlow.intensity;
    }
    this.fogMaterials.push(this.terrainMat);
    const hi = this.buildMesh(1);
    const lo = this.buildMesh(LOD_STEP);
    this.lod = new THREE.LOD();
    this.lod.addLevel(hi, 0);
    this.lod.addLevel(lo, this.R * 2.6);
    this.group.add(this.lod);

    if (this.type.water) {
      const w = this.type.water;
      const geo = new THREE.SphereGeometry(this.R + this.seaLevel, 160, 100);
      const mat = new THREE.MeshToonMaterial({
        color: w.color,
        gradientMap: toonRamp(),
        transparent: w.opacity < 1,
        opacity: w.opacity,
        emissive: w.emissive ?? '#000000',
        emissiveIntensity: w.kind === 'lava' ? 1.2 : 0.6,
      });
      if (w.opacity < 1) mat.depthWrite = false;
      this.water = new THREE.Mesh(geo, mat);
      this.water.renderOrder = 2;
      this.fogMaterials.push(mat);
      this.group.add(this.water);
    }

    this.atmosphere = makeAtmosphere(this.R, this.type.atmosphere);
    this.group.add(this.atmosphere);
    console.log(`[planet] ${this.name} built in ${(performance.now() - t0).toFixed(0)}ms`);
  }

  /** Unit direction for face f at grid params (s, t) in [0,1], using an equi-angular mapping. */
  gridDir(f: number, s: number, t: number, out: THREE.Vector3): THREE.Vector3 {
    const [n, a, b] = FACES[f];
    const u = Math.tan((s * 2 - 1) * Q);
    const v = Math.tan((t * 2 - 1) * Q);
    return out.set(n[0] + a[0] * u + b[0] * v, n[1] + a[1] * u + b[1] * v, n[2] + a[2] * u + b[2] * v).normalize();
  }

  private buildMesh(step: number): THREE.Mesh {
    const N = N_HIGH;
    const M = N / step;
    const vertsPerFace = (M + 1) * (M + 1);
    const pos = new Float32Array(vertsPerFace * 6 * 3);
    const col = new Float32Array(vertsPerFace * 6 * 3);
    const nor = new Float32Array(vertsPerFace * 6 * 3);
    const idx: number[] = [];
    const dir = new THREE.Vector3();
    const c = new THREE.Color();
    const C = this.colorSet();
    let vi = 0;
    for (let f = 0; f < 6; f++) {
      const hs = this.heights[f];
      const base = vi;
      for (let j = 0; j <= M; j++) {
        for (let i = 0; i <= M; i++) {
          this.gridDir(f, i / M, j / M, dir);
          const h = hs[j * step * (N + 1) + i * step];
          const r = this.R + h;
          pos[vi * 3] = dir.x * r;
          pos[vi * 3 + 1] = dir.y * r;
          pos[vi * 3 + 2] = dir.z * r;
          this.colorAt(dir, h, C, c);
          col[vi * 3] = c.r;
          col[vi * 3 + 1] = c.g;
          col[vi * 3 + 2] = c.b;
          // analytic-ish normal from neighbouring heights (seamless across faces)
          this.normalAt(dir, step, nor, vi * 3);
          vi++;
        }
      }
      for (let j = 0; j < M; j++) {
        for (let i = 0; i < M; i++) {
          const a = base + j * (M + 1) + i;
          const b = a + 1;
          const d = a + (M + 1);
          const e = d + 1;
          idx.push(a, b, e, a, e, d);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    return new THREE.Mesh(geo, this.terrainMat);
  }

  private _t1 = new THREE.Vector3();
  private _t2 = new THREE.Vector3();
  private _p = new THREE.Vector3();
  private normalAt(dir: THREE.Vector3, step: number, out: Float32Array, o: number) {
    const eps = (step * (Math.PI / 2)) / N_HIGH; // ~one grid cell in radians
    const t1 = this._t1.set(0, 1, 0);
    if (Math.abs(dir.y) > 0.9) t1.set(1, 0, 0);
    t1.cross(dir).normalize();
    const t2 = this._t2.copy(dir).cross(t1).normalize();
    const p = this._p;
    const h0 = this.heightAt(dir);
    p.copy(dir).addScaledVector(t1, eps).normalize();
    const h1 = this.heightAt(p);
    p.copy(dir).addScaledVector(t2, eps).normalize();
    const h2 = this.heightAt(p);
    const d = eps * this.R;
    // gradient in tangent plane
    const gx = (h1 - h0) / d;
    const gy = (h2 - h0) / d;
    const nx = dir.x - t1.x * gx - t2.x * gy;
    const ny = dir.y - t1.y * gx - t2.y * gy;
    const nz = dir.z - t1.z * gx - t2.z * gy;
    const l = Math.hypot(nx, ny, nz);
    out[o] = nx / l;
    out[o + 1] = ny / l;
    out[o + 2] = nz / l;
  }

  private colorSet() {
    const k = this.type.colors;
    const m = (s: string) => new THREE.Color(s);
    return { seabed: m(k.seabed), sand: m(k.sand), low: m(k.low), low2: m(k.low2), mid: m(k.mid), high: m(k.high), peak: m(k.peak), polar: m(k.polar) };
  }

  private colorAt(dir: THREE.Vector3, h: number, C: ReturnType<Planet['colorSet']>, out: THREE.Color) {
    const biome = this.biomeAt(dir.x, dir.y, dir.z, h);
    const moist = this.moisture(dir.x, dir.y, dir.z);
    const hs = (this.type.mountainAmp * 0.45 + this.type.continentAmp * 0.6) * this.heightScale;
    switch (biome) {
      case 'sea': out.copy(C.seabed).lerp(C.sand, clamp(1 + (h - this.seaLevel) / 12, 0, 1) * 0.6); break;
      case 'beach': out.copy(C.sand); break;
      case 'polar': out.copy(C.polar); break;
      case 'peak': out.copy(C.high).lerp(C.peak, smoothstep(hs * 1.25, hs * 1.45, h)); break;
      default: {
        out.copy(C.low).lerp(C.low2, smoothstep(-0.3, 0.4, moist));
        out.lerp(C.mid, smoothstep(hs * 0.3, hs * 0.75, h) * 0.8);
        if (biome === 'high') out.lerp(C.high, smoothstep(hs * 0.75, hs * 1.0, h));
      }
    }
    // crater floors are darker, so they show from orbit
    for (const k of this.craters) {
      const gap = 1 - (dir.x * k.x + dir.y * k.y + dir.z * k.z);
      if (gap < k.r * k.r * 0.5) out.lerp(C.seabed, (1 - (2 * gap) / (k.r * k.r)) * 0.7);
    }
    // subtle speckle for richness
    const n = this.noiseC(dir.x * 60, dir.y * 60, dir.z * 60) * 0.04;
    out.r = clamp(out.r + n, 0, 1);
    out.g = clamp(out.g + n, 0, 1);
    out.b = clamp(out.b + n, 0, 1);
  }

  /** Terrain height (m above R) at a planet-local direction, matching the high-res mesh. */
  heightAt(d: THREE.Vector3): number {
    const ax = Math.abs(d.x), ay = Math.abs(d.y), az = Math.abs(d.z);
    let f: number;
    if (ax >= ay && ax >= az) f = d.x > 0 ? 0 : 1;
    else if (ay >= az) f = d.y > 0 ? 2 : 3;
    else f = d.z > 0 ? 4 : 5;
    const [n, a, b] = FACES[f];
    const dn = d.x * n[0] + d.y * n[1] + d.z * n[2];
    const x = (d.x * a[0] + d.y * a[1] + d.z * a[2]) / dn;
    const y = (d.x * b[0] + d.y * b[1] + d.z * b[2]) / dn;
    const N = N_HIGH;
    const fi = ((Math.atan(x) / Q + 1) / 2) * N;
    const fj = ((Math.atan(y) / Q + 1) / 2) * N;
    const i = clamp(Math.floor(fi), 0, N - 1);
    const j = clamp(Math.floor(fj), 0, N - 1);
    const s = clamp(fi - i, 0, 1);
    const t = clamp(fj - j, 0, 1);
    const hs = this.heights[f];
    const W = N + 1;
    const h00 = hs[j * W + i], h10 = hs[j * W + i + 1], h01 = hs[(j + 1) * W + i], h11 = hs[(j + 1) * W + i + 1];
    // triangles (00,10,11) and (00,11,01)
    if (s >= t) return h00 + s * (h10 - h00) + t * (h11 - h10);
    return h00 + t * (h01 - h00) + s * (h11 - h01);
  }

  private _biomeShare: Map<Biome, number> | null = null;
  /** How much of the surface (0–1) is this biome? Sampled evenly over the sphere, once. */
  biomeShare(b: Biome): number {
    if (!this._biomeShare) {
      const m = new Map<Biome, number>();
      const N = 4000;
      const d = new THREE.Vector3();
      for (let i = 0; i < N; i++) {
        // a Fibonacci sphere: evenly spread points
        const y = 1 - ((i + 0.5) / N) * 2, r = Math.sqrt(1 - y * y), a = i * 2.399963229728653;
        d.set(Math.cos(a) * r, y, Math.sin(a) * r);
        const k = this.biomeAt(d.x, d.y, d.z, this.heightAt(d));
        m.set(k, (m.get(k) ?? 0) + 1 / N);
      }
      this._biomeShare = m;
    }
    return this._biomeShare.get(b) ?? 0;
  }

  private _maxHeight: number | null = null;
  /** The tallest terrain anywhere (m above R): nothing on the ground reaches higher. */
  get maxHeight(): number {
    if (this._maxHeight === null) {
      let m = -Infinity;
      for (const hs of this.heights) for (let i = 0; i < hs.length; i++) if (hs[i] > m) m = hs[i];
      this._maxHeight = m;
    }
    return this._maxHeight;
  }

  /** Walkable surface radius: terrain, or the sea/ice surface if higher. */
  groundRadius(d: THREE.Vector3): number {
    const h = this.heightAt(d);
    if (this.type.water && h < this.seaLevel) return this.R + this.seaLevel;
    return this.R + h;
  }

  isLiquidAt(d: THREE.Vector3): boolean {
    return this.hasLiquid && this.heightAt(d) < this.seaLevel;
  }

  // ---- motion ----
  centerAt(time: number, out: THREE.Vector3): THREE.Vector3 {
    const a = this.orbit.angle0 + this.orbit.angVel * time;
    return out.set(Math.cos(a) * this.orbit.radius, 0, Math.sin(a) * this.orbit.radius);
  }

  update(time: number) {
    this.centerAt(time, this.group.position);
    const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.spinRate * time + this.spinOffset);
    this.group.quaternion.copy(this.tilt).multiply(spin);
    this.features?.update(time);
    this.group.updateMatrixWorld(true);
  }

  /** World-space velocity of a point rigidly attached to this planet. */
  frameVelocity(time: number, worldPos: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const a = this.orbit.angle0 + this.orbit.angVel * time;
    out.set(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(this.orbit.radius * this.orbit.angVel);
    const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(this.tilt).multiplyScalar(this.spinRate);
    const r = worldPos.clone().sub(this.group.position);
    return out.add(axis.cross(r));
  }

  /** How lit a planet-local surface direction is: 1 = noon, 0 = horizon, <0 night. */
  sunElevation(localDir: THREE.Vector3): number {
    const sunLocal = this.group.position.clone().negate().normalize();
    const inv = this.group.quaternion.clone().invert();
    sunLocal.applyQuaternion(inv);
    return localDir.dot(sunLocal);
  }

  /** The same, at any other time: the planet turns and goes around its star meanwhile. */
  sunElevationAt(localDir: THREE.Vector3, time: number): number {
    const sunLocal = this.centerAt(time, new THREE.Vector3()).negate().normalize();
    const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.spinRate * time + this.spinOffset);
    sunLocal.applyQuaternion(this.tilt.clone().multiply(spin).invert());
    return localDir.dot(sunLocal);
  }
}

function makeAtmosphere(R: number, color: string): THREE.Mesh {
  const geo = new THREE.SphereGeometry(R * 1.22, 64, 32);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uColor;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        #include <logdepthbuf_fragment>
        float rim = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        float a = pow(smoothstep(0.0, 1.0, 1.0 - rim), 2.5) * 0.9;
        gl_FragColor = vec4(uColor, a);
      }`,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 3;
  return m;
}
