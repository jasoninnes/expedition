import { createNoise3D, type NoiseFunction3D } from 'simplex-noise';
import { kidSafe } from './kidSafe';

export function hashString(s: string): number {
  let h = 1779033703 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}

/** Small seeded PRNG (mulberry32) with convenience helpers. */
export class Rng {
  private s: number;
  constructor(seed: string | number) {
    this.s = typeof seed === 'number' ? seed >>> 0 : hashString(seed);
  }
  next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
  int(a: number, b: number): number {
    return Math.floor(this.range(a, b + 1));
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }
  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
  /** Uniform random unit vector as a tuple. */
  dir(): [number, number, number] {
    const z = this.range(-1, 1);
    const a = this.range(0, Math.PI * 2);
    const r = Math.sqrt(1 - z * z);
    return [r * Math.cos(a), r * Math.sin(a), z];
  }
  fork(label: string): Rng {
    return new Rng(hashString(label + ':' + this.next()));
  }
}

export function makeNoise(rng: Rng): NoiseFunction3D {
  return createNoise3D(() => rng.next());
}

export function fbm(n: NoiseFunction3D, x: number, y: number, z: number, octaves: number, lacunarity = 2, gain = 0.5): number {
  let sum = 0;
  let amp = 1;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * n(x * freq, y * freq, z * freq);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

export function ridged(n: NoiseFunction3D, x: number, y: number, z: number, octaves: number): number {
  let sum = 0;
  let amp = 1;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const v = 1 - Math.abs(n(x * freq, y * freq, z * freq));
    sum += amp * v * v;
    norm += amp;
    amp *= 0.5;
    freq *= 2.1;
  }
  return sum / norm;
}

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent exponential smoothing factor. */
export const damp = (k: number, dt: number) => 1 - Math.exp(-k * dt);

const SYL_A = ['bo', 'mi', 'pu', 'ka', 'lu', 'no', 'fi', 'zu', 'te', 'mo', 'ri', 'po', 'sa', 'wu', 'ne', 'ko', 'ba', 'yu', 'pi', 'do'];
const SYL_B = ['bble', 'nk', 'ff', 'mble', 'rp', 'zzle', 'nook', 'pip', 'loo', 'mp', 'sk', 'ppet', 'ndle', 'mmy', 'tch', 'ggle', 'rby'];
export function cuteName(rng: Rng): string {
  // re-roll anything that isn't kid-friendly
  for (let i = 0; ; i++) {
    const n = rng.pick(SYL_A) + (rng.chance(0.4) ? rng.pick(SYL_A) : '') + rng.pick(SYL_B);
    if (kidSafe(n) || i > 30) return n[0].toUpperCase() + n.slice(1);
  }
}

const S_A = ['Alta', 'Bel', 'Cor', 'Del', 'Ely', 'Fen', 'Isa', 'Lyra', 'Mira', 'Nov', 'Ori', 'Sera', 'Tala', 'Vega', 'Zeph'];
const S_B = ['ra', 'mir', 'lux', 'nis', 'dara', 'lune', 'phel', 'thea', 'wyn'];
export function starName(rng: Rng): string {
  for (let i = 0; ; i++) {
    const n = rng.pick(S_A) + rng.pick(S_B);
    if (kidSafe(n) || i > 30) return n;
  }
}

const P_A = ['Ver', 'Lum', 'Pell', 'Mor', 'Zan', 'Cael', 'Tio', 'Bram', 'Quil', 'Nim', 'Oro', 'Sel', 'Vash', 'Hal', 'Pim', 'Ery'];
const P_B = ['ida', 'ora', 'ux', 'eth', 'anni', 'oko', 'ara', 'is', 'emo', 'ola', 'une', 'ith', 'ova', 'abel'];
export function planetName(rng: Rng): string {
  for (let i = 0; ; i++) {
    const n = rng.pick(P_A) + rng.pick(P_B) + (rng.chance(0.3) ? ' ' + rng.pick(['II', 'IV', 'Minor', 'Prime', 'b']) : '');
    if (kidSafe(n) || i > 30) return n;
  }
}
