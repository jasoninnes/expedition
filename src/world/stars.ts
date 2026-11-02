import * as THREE from 'three';
import { Rng } from '../core/rng';

export type StarKind = 'sun' | 'binary' | 'redDwarf' | 'nebula' | 'blackHole';

export interface StarInfo {
  id: StarKind;
  /** For the First Light card and the star chart. */
  label: string;
  icon: string;
  /** How sentences refer to it. */
  word: string;
  Word: string;
  /** What keeps you from flying in closer. */
  danger: string;
  /** What it says on arrival. */
  welcome: string;
  /** Size of its body, and how close the ship is allowed. */
  radius: number;
  /** How much of the middle of the system blocks a photo. (Binary suns circle an empty space: nothing's really there.) */
  blocks: number;
  keepOut: number;
  chartColor: string;
  chartGlow: string;
  light: string;
  lightPower: number;
  /** Multiplies the ambient light, to keep dim stars cosy. */
  ambient: number;
  /** Days last this many times longer. */
  dayLength: number;
  /** How narrow the sunset band is in the sky (smaller is wider). */
  sunsetBand: number;
  /** Tints the whole sky, and the glare around the star in it. */
  skyTint: string;
  glare: string;
}

export const STARS: Record<StarKind, StarInfo> = {
  sun: {
    id: 'sun', label: 'A yellow sun', icon: '☀️', word: 'the sun', Word: 'The sun', danger: 'heat', welcome: '',
    radius: 1400, blocks: 1400, keepOut: 2000, chartColor: '#ffe9a0', chartGlow: '#ffcf6a',
    light: '#fff4e0', lightPower: 3.2, ambient: 1, dayLength: 1, sunsetBand: 3, skyTint: '#ffffff', glare: '#fff2cc',
  },
  binary: {
    id: 'binary', label: 'Binary suns', icon: '🌗', word: 'the twin suns', Word: 'The twin suns', danger: 'heat', welcome: 'Two suns dance around each other here.',
    radius: 1400, blocks: 300, keepOut: 2600, chartColor: '#fff1c8', chartGlow: '#9fd0ff',
    light: '#fff0d8', lightPower: 1.9, ambient: 1, dayLength: 1, sunsetBand: 3, skyTint: '#ffffff', glare: '#fff2cc',
  },
  redDwarf: {
    id: 'redDwarf', label: 'A red dwarf', icon: '🔴', word: 'the red sun', Word: 'The red sun', danger: 'heat', welcome: 'A dim red sun, and the longest, loveliest sunsets anywhere.',
    radius: 1800, blocks: 1800, keepOut: 2300, chartColor: '#ff8a5a', chartGlow: '#ff4a3a',
    light: '#ffb896', lightPower: 3, ambient: 1.1, dayLength: 2.5, sunsetBand: 1.15, skyTint: '#ffd8c8', glare: '#ff9a70',
  },
  nebula: {
    id: 'nebula', label: 'A star inside a nebula', icon: '🌌', word: 'the sun', Word: 'The sun', danger: 'heat', welcome: 'This whole system is wrapped in a glowing nebula.',
    radius: 1400, blocks: 1400, keepOut: 2000, chartColor: '#ffd8f0', chartGlow: '#d88aff',
    light: '#ffe6f2', lightPower: 3, ambient: 1.1, dayLength: 1, sunsetBand: 3, skyTint: '#fbe6ff', glare: '#ffd8f0',
  },
  blackHole: {
    id: 'blackHole', label: 'A black hole', icon: '🕳️', word: 'the black hole', Word: 'The black hole', danger: 'gravity', welcome: 'No sun here: just the glow of a black hole, and radiation everywhere.',
    radius: 1000, blocks: 1000, keepOut: 2000, chartColor: '#2a1a4a', chartGlow: '#c88aff',
    light: '#d4bcff', lightPower: 2.3, ambient: 1.35, dayLength: 1, sunsetBand: 3, skyTint: '#c8b8e8', glare: '#b89aff',
  },
};

/** This system's star. (There's only ever one system on the go: a warp loads a fresh page.) */
export let STAR: StarInfo = STARS.sun;
export function setStar(kind: StarKind) { STAR = STARS[kind]; }

const VARIETY: StarKind[] = ['binary', 'redDwarf', 'nebula', 'blackHole'];

/** The kind of star at each step of a journey: one of the special ones, never the same twice running. (System 1 has a plain sun.) */
export function starKindFor(seed: string, number: number): StarKind {
  const rng = new Rng('stars:' + seed);
  let kind: StarKind = 'sun';
  for (let n = 2; n <= number; n++) {
    const prev: StarKind = kind;
    kind = rng.pick(VARIETY.filter((k) => k !== prev));
  }
  return kind;
}

/** Where each of a binary's suns is: they circle their shared middle every few minutes. */
export const BINARY = [{ r: 1000, size: 850, phase: 0 }, { r: 1500, size: 620, phase: Math.PI }];
export function binarySunAt(i: 0 | 1, time: number, out: THREE.Vector3): THREE.Vector3 {
  const a = (time * Math.PI * 2) / 220 + BINARY[i].phase;
  return out.set(Math.cos(a) * BINARY[i].r, 0, Math.sin(a) * BINARY[i].r);
}
