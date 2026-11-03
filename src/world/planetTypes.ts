import type { ItemId } from '../game/items';

export type Biome = 'sea' | 'beach' | 'low' | 'high' | 'peak' | 'polar';
export type FloraKind = 'lollipop' | 'pine' | 'bush' | 'flower' | 'rock' | 'cactus' | 'palm' | 'mushroom' | 'crystal' | 'iceSpike' | 'lavaRock' | 'tuft' | 'puffball' | 'deadTree' | 'pumpkin' | 'gravestone' | 'ruinTower' | 'ruinBlock' | 'ruinLean' | 'neonSign' | 'rubble' | 'circuit'
  | 'coralBranch' | 'coralBrain' | 'coralFan' | 'tubeSponge' | 'anemone' | 'kelp' | 'seaShell'
  | 'bonsai' | 'mossRock' | 'stoneLantern' | 'bamboo' | 'zenGarden';

export interface FloraSpec {
  kind: FloraKind;
  count: number;
  biomes: Biome[];
  colors: string[];
  scale: [number, number];
  glow?: boolean;
  /** Goes where the world's districts are (see `districts`), and doesn't stand on top of its neighbours. */
  district?: boolean;
}

export interface PlanetType {
  id: 'verdant' | 'dune' | 'glacia' | 'ember' | 'mycel' | 'aqua' | 'prism' | 'rad' | 'spooky' | 'greenhouse' | 'barren' | 'cyber' | 'reef' | 'moss';
  label: string;
  requirement?: ItemId;
  reqMessage?: string;
  colors: { seabed: string; sand: string; low: string; low2: string; mid: string; high: string; peak: string; polar: string };
  water: { color: string; opacity: number; kind: 'water' | 'lava' | 'ice' | 'goo'; emissive?: string } | null;
  seaLevel: number;
  bias: number;
  continentAmp: number;
  mountainAmp: number;
  detailAmp: number;
  freq: number;
  dunes?: number;
  polarCaps: boolean;
  sky: { day: string; horizon: string; sunset: string; night: string };
  atmosphere: string;
  /** Minimum light at night, so nights stay cosy and playable. */
  nightAmbient: number;
  flora: FloraSpec[];
  music: { root: number; scale: number[] };
  /** Star chart dot colour, when the land colour doesn't say what the world is like (ocean worlds read as blue). */
  mapColor?: string;
  /** Restyles the creature roster: Halloween monsters, or glowing radioactive mutants. Or there's nobody there at all. */
  fauna?: 'spooky' | 'radiant' | 'none' | 'robot' | 'sea' | 'spirit';
  /** How many clusters of buildings there are. */
  districts?: number;
  /** The ground itself gives off a little light. */
  groundGlow?: { color: string; intensity: number };
  /** How much thicker the air is than usual, closing in the view; with drifting mist in this colour. */
  haze?: { thickness: number; mist: string };
  /** No air to speak of: a black sky full of stars, even by day. */
  airless?: boolean;
  /** How many big impact craters pock the surface. */
  craters?: number;
}

const MAJOR_PENTA = [0, 2, 4, 7, 9];
const MINOR_PENTA = [0, 3, 5, 7, 10];
const LYDIAN = [0, 2, 4, 6, 7, 9, 11];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const WHOLE_TONE = [0, 2, 4, 6, 8, 10];
const HARMONIC_MINOR = [0, 2, 3, 5, 7, 8, 11];

export const PLANET_TYPES: Record<PlanetType['id'], PlanetType> = {
  verdant: {
    id: 'verdant', label: 'Garden world',
    colors: { seabed: '#c8b98c', sand: '#f6e6ab', low: '#7fd47a', low2: '#b4e37c', mid: '#5db46c', high: '#a3968a', peak: '#ffffff', polar: '#eef7ff' },
    water: { color: '#4cc6ec', opacity: 0.82, kind: 'water' },
    seaLevel: 0, bias: 0.05, continentAmp: 38, mountainAmp: 70, detailAmp: 4, freq: 1.3, polarCaps: true,
    sky: { day: '#7fcbff', horizon: '#dff4ff', sunset: '#ffb08a', night: '#1b2150' },
    atmosphere: '#9fe0ff', nightAmbient: 0.55,
    flora: [
      { kind: 'lollipop', count: 2200, biomes: ['low'], colors: ['#5fbf5a', '#86d36b', '#ff9fc4', '#ffc65c'], scale: [0.8, 1.6] },
      { kind: 'pine', count: 1200, biomes: ['high', 'low'], colors: ['#3f9a63', '#4fae6e'], scale: [0.8, 1.4] },
      { kind: 'bush', count: 2200, biomes: ['low', 'beach'], colors: ['#4fae5a', '#6cc66a', '#8bd47a'], scale: [0.6, 1.3] },
      { kind: 'flower', count: 5000, biomes: ['low'], colors: ['#ff8fb1', '#fff27a', '#ffffff', '#b99cff', '#ff9a5c'], scale: [0.8, 1.4] },
      { kind: 'tuft', count: 6000, biomes: ['low', 'high'], colors: ['#62bd5e', '#8fd46a'], scale: [0.8, 1.5] },
      { kind: 'rock', count: 900, biomes: ['high', 'peak', 'beach', 'low'], colors: ['#b9ada2', '#9d948c'], scale: [0.6, 2.6] },
    ],
    music: { root: 57, scale: MAJOR_PENTA },
  },
  dune: {
    id: 'dune', label: 'Desert world',
    colors: { seabed: '#5fc9b0', sand: '#f7dc9c', low: '#f3c66f', low2: '#f7d892', mid: '#eaa65a', high: '#cd7b4b', peak: '#b5603c', polar: '#fff1dc' },
    water: { color: '#38d6c0', opacity: 0.85, kind: 'water' },
    seaLevel: -22, bias: 0.1, continentAmp: 30, mountainAmp: 55, detailAmp: 3, freq: 1.1, dunes: 9, polarCaps: false,
    sky: { day: '#7cc2f2', horizon: '#ffe6c2', sunset: '#ff8a6a', night: '#2a1f45' },
    atmosphere: '#ffd6a0', nightAmbient: 0.5,
    flora: [
      { kind: 'cactus', count: 1600, biomes: ['low', 'high'], colors: ['#5fb36a', '#79c27a'], scale: [0.7, 1.6] },
      { kind: 'rock', count: 1800, biomes: ['low', 'high', 'peak'], colors: ['#d99a62', '#c47c52', '#e8b47a'], scale: [0.8, 3.5] },
      { kind: 'palm', count: 500, biomes: ['beach'], colors: ['#5dbb5f'], scale: [0.8, 1.3] },
      { kind: 'tuft', count: 2500, biomes: ['low'], colors: ['#c9b35a', '#a8a24f'], scale: [0.6, 1.2] },
      { kind: 'flower', count: 800, biomes: ['low', 'beach'], colors: ['#ff6f91', '#ffde59'], scale: [0.8, 1.2] },
    ],
    music: { root: 55, scale: DORIAN },
  },
  glacia: {
    id: 'glacia', label: 'Frozen world', requirement: 'coldSuit',
    reqMessage: 'Outside temperature: −140°C. You need a Thermal Suit to go outside.',
    colors: { seabed: '#9fc6e6', sand: '#c4def4', low: '#e4f1ff', low2: '#c9e6f7', mid: '#a9cbec', high: '#7f9dcc', peak: '#ffffff', polar: '#ffffff' },
    water: { color: '#a9e6ff', opacity: 1, kind: 'ice' },
    seaLevel: 0, bias: 0.0, continentAmp: 35, mountainAmp: 90, detailAmp: 4, freq: 1.4, polarCaps: true,
    sky: { day: '#6fb6ff', horizon: '#e2f4ff', sunset: '#ffc4d6', night: '#16234d' },
    atmosphere: '#c8f2ff', nightAmbient: 0.6,
    flora: [
      { kind: 'iceSpike', count: 1500, biomes: ['low', 'high', 'peak'], colors: ['#bfeaff', '#d8f4ff', '#a6d8ff'], scale: [0.6, 2.2] },
      { kind: 'pine', count: 900, biomes: ['low'], colors: ['#4c8f7a', '#e8f6ff'], scale: [0.7, 1.2] },
      { kind: 'rock', count: 900, biomes: ['low', 'high', 'beach'], colors: ['#8fa5c2', '#b0c2d8'], scale: [0.6, 2.4] },
      { kind: 'crystal', count: 400, biomes: ['high', 'peak'], colors: ['#9fe7ff', '#c4b0ff'], scale: [0.5, 1.4], glow: true },
    ],
    music: { root: 62, scale: LYDIAN },
  },
  ember: {
    id: 'ember', label: 'Volcanic world', requirement: 'heatSuit',
    reqMessage: 'Outside temperature: 480°C. You need a Heat Suit to go outside.',
    colors: { seabed: '#3a2a2a', sand: '#3b2f35', low: '#4c3b47', low2: '#5d424b', mid: '#6e4a4c', high: '#87594a', peak: '#2b2028', polar: '#5d424b' },
    water: { color: '#ff6a22', opacity: 1, kind: 'lava', emissive: '#ff5a10' },
    seaLevel: -2, bias: 0.1, continentAmp: 32, mountainAmp: 95, detailAmp: 5, freq: 1.5, polarCaps: false,
    sky: { day: '#ff9f7a', horizon: '#ffd0a6', sunset: '#ff5f5f', night: '#3a1830' },
    atmosphere: '#ff9466', nightAmbient: 0.6,
    flora: [
      { kind: 'lavaRock', count: 1800, biomes: ['low', 'high', 'peak', 'beach'], colors: ['#3a2c33', '#5a3d3d'], scale: [0.7, 2.8] },
      { kind: 'crystal', count: 700, biomes: ['low', 'high'], colors: ['#ff8a3c', '#ffcf4a'], scale: [0.5, 1.6], glow: true },
      { kind: 'mushroom', count: 700, biomes: ['low'], colors: ['#ff6b4a', '#ffb347'], scale: [0.6, 1.3], glow: true },
      { kind: 'tuft', count: 2000, biomes: ['low'], colors: ['#8a4a3a', '#a85a3a'], scale: [0.6, 1.1] },
    ],
    music: { root: 52, scale: MINOR_PENTA },
  },
  mycel: {
    id: 'mycel', label: 'Fungal world', requirement: 'sporeMask',
    reqMessage: 'The air is thick with spores. You need a Gas Suit to go outside.',
    colors: { seabed: '#5a3f7d', sand: '#c9b2e8', low: '#8a6fcb', low2: '#a581dc', mid: '#7560b7', high: '#5e4d90', peak: '#e2d4ff', polar: '#d8c8ff' },
    water: { color: '#e46fd0', opacity: 0.85, kind: 'goo', emissive: '#7a2470' },
    seaLevel: 0, bias: 0.05, continentAmp: 36, mountainAmp: 60, detailAmp: 4, freq: 1.2, polarCaps: false,
    sky: { day: '#9c7ad6', horizon: '#e2c4ff', sunset: '#ff8fc8', night: '#1d1240' },
    atmosphere: '#c99bff', nightAmbient: 0.65,
    flora: [
      { kind: 'mushroom', count: 2600, biomes: ['low', 'high', 'beach'], colors: ['#ff8fd0', '#8fe8ff', '#ffe27a', '#b8ff8f'], scale: [0.8, 3.2], glow: true },
      { kind: 'puffball', count: 1200, biomes: ['low'], colors: ['#f6d6ff', '#d6f0ff'], scale: [0.7, 1.6] },
      { kind: 'tuft', count: 4000, biomes: ['low', 'high'], colors: ['#b38aff', '#8f6fe0'], scale: [0.8, 1.5] },
      { kind: 'rock', count: 600, biomes: ['high', 'peak'], colors: ['#6c5a96', '#857ab0'], scale: [0.6, 2.2] },
    ],
    music: { root: 53, scale: DORIAN },
  },
  aqua: {
    id: 'aqua', label: 'Ocean world',
    colors: { seabed: '#e9d9a0', sand: '#fff1c4', low: '#8fe08a', low2: '#c8f08a', mid: '#6cc46e', high: '#86a593', peak: '#ffffff', polar: '#f0faff' },
    water: { color: '#36cfe3', opacity: 0.78, kind: 'water' },
    seaLevel: 0, bias: -0.22, continentAmp: 40, mountainAmp: 45, detailAmp: 3, freq: 1.7, polarCaps: true, mapColor: '#3fb8f0',
    sky: { day: '#8be2ff', horizon: '#e6fbff', sunset: '#ffa98f', night: '#122a52' },
    atmosphere: '#8ff0ff', nightAmbient: 0.55,
    flora: [
      { kind: 'palm', count: 1800, biomes: ['beach', 'low'], colors: ['#58c25a', '#7fd65e'], scale: [0.8, 1.4] },
      { kind: 'bush', count: 1400, biomes: ['low'], colors: ['#5ec46a', '#9be07a'], scale: [0.6, 1.2] },
      { kind: 'flower', count: 2500, biomes: ['low', 'beach'], colors: ['#ff7fa8', '#ffe35a', '#7fe0ff'], scale: [0.8, 1.3] },
      { kind: 'rock', count: 700, biomes: ['beach', 'high', 'peak'], colors: ['#c8bba8', '#a8a097'], scale: [0.6, 2.2] },
    ],
    music: { root: 60, scale: MAJOR_PENTA },
  },
  prism: {
    id: 'prism', label: 'Crystal world',
    colors: { seabed: '#d98ac0', sand: '#f9d6ee', low: '#dcb4f2', low2: '#a9e3e6', mid: '#c79ae6', high: '#9a86e8', peak: '#ffffff', polar: '#ffffff' },
    water: { color: '#ff9fd8', opacity: 0.8, kind: 'water' },
    seaLevel: -6, bias: 0.05, continentAmp: 34, mountainAmp: 85, detailAmp: 3, freq: 1.25, polarCaps: false,
    sky: { day: '#8fa8ff', horizon: '#ffd6ee', sunset: '#ff9fb8', night: '#2a1a4d' },
    atmosphere: '#ffc4ec', nightAmbient: 0.6,
    flora: [
      { kind: 'crystal', count: 2500, biomes: ['low', 'high', 'peak', 'beach'], colors: ['#ff9fe0', '#9fe7ff', '#c8a8ff', '#fff19f'], scale: [0.6, 3.0], glow: true },
      { kind: 'lollipop', count: 900, biomes: ['low'], colors: ['#ffffff', '#ffd6f2', '#d6f2ff'], scale: [0.8, 1.5] },
      { kind: 'flower', count: 2500, biomes: ['low'], colors: ['#ffffff', '#ff9fe0', '#9fe7ff'], scale: [0.8, 1.4] },
      { kind: 'rock', count: 600, biomes: ['high', 'beach'], colors: ['#d9c8ef', '#bfb0e0'], scale: [0.6, 2.0] },
    ],
    music: { root: 64, scale: LYDIAN },
  },
  rad: {
    id: 'rad', label: 'Radioactive world', requirement: 'radSuit',
    reqMessage: 'Geiger counter: off the charts! You need a Radiation Suit to go outside.',
    colors: { seabed: '#3d5a2a', sand: '#dfe48a', low: '#b6d65a', low2: '#d2e86a', mid: '#8fb84a', high: '#76835a', peak: '#ecffb8', polar: '#f0ffd0' },
    water: { color: '#8dff4a', opacity: 0.9, kind: 'goo', emissive: '#3adf2a' },
    seaLevel: -4, bias: 0.05, continentAmp: 34, mountainAmp: 70, detailAmp: 4, freq: 1.35, polarCaps: false,
    sky: { day: '#9fd46a', horizon: '#f2ffb8', sunset: '#ffb84a', night: '#142a1a' },
    atmosphere: '#c8ff6a', nightAmbient: 0.6,
    flora: [
      { kind: 'crystal', count: 1500, biomes: ['low', 'high', 'peak'], colors: ['#9dff4a', '#e8ff4a', '#4affb0'], scale: [0.6, 2.6], glow: true },
      { kind: 'mushroom', count: 900, biomes: ['low', 'beach'], colors: ['#d8ff6a', '#7dffb0', '#fff36a'], scale: [0.7, 2.2], glow: true },
      { kind: 'puffball', count: 700, biomes: ['low'], colors: ['#e8ffb0', '#c8ffd8'], scale: [0.7, 1.5], glow: true },
      { kind: 'tuft', count: 3500, biomes: ['low', 'high'], colors: ['#a8c84a', '#c8d86a'], scale: [0.7, 1.4] },
      { kind: 'rock', count: 900, biomes: ['high', 'peak', 'beach'], colors: ['#7f8a5a', '#9aa070'], scale: [0.6, 2.4] },
    ],
    music: { root: 54, scale: WHOLE_TONE },
    fauna: 'radiant',
  },
  spooky: {
    id: 'spooky', label: 'Spooky world',
    colors: { seabed: '#2a1f3a', sand: '#9a8aaa', low: '#5e4c80', low2: '#73608f', mid: '#4d3f6e', high: '#3c3254', peak: '#cfc6e6', polar: '#e0d8f0' },
    water: { color: '#9dff7a', opacity: 0.88, kind: 'goo', emissive: '#3adf3a' },
    seaLevel: -3, bias: 0.08, continentAmp: 34, mountainAmp: 65, detailAmp: 4, freq: 1.3, polarCaps: false,
    sky: { day: '#8a6ac8', horizon: '#ffb98a', sunset: '#ff7a3a', night: '#120a24' },
    atmosphere: '#c88aff', nightAmbient: 0.6,
    flora: [
      { kind: 'deadTree', count: 900, biomes: ['low', 'high'], colors: ['#4a3a5a', '#5c4a6a', '#3d3248'], scale: [0.8, 1.5] },
      { kind: 'pumpkin', count: 700, biomes: ['low'], colors: ['#ff9a3c', '#ffad4d', '#f5822a'], scale: [0.7, 1.6] },
      { kind: 'gravestone', count: 600, biomes: ['low'], colors: ['#b0a8c8', '#9690b2', '#c4bcd8'], scale: [0.8, 1.3] },
      { kind: 'mushroom', count: 700, biomes: ['low', 'beach'], colors: ['#9dff7a', '#ff9a3c', '#c88aff'], scale: [0.6, 1.8], glow: true },
      { kind: 'tuft', count: 3500, biomes: ['low', 'high'], colors: ['#6a5a8a', '#7d6a5a'], scale: [0.7, 1.4] },
      { kind: 'rock', count: 500, biomes: ['high', 'peak', 'beach'], colors: ['#5a5070', '#6a6080'], scale: [0.6, 2.2] },
    ],
    music: { root: 50, scale: HARMONIC_MINOR },
    fauna: 'spooky',
  },
  greenhouse: {
    id: 'greenhouse', label: 'Greenhouse world', requirement: 'sporeMask',
    reqMessage: "Outside it's sweltering, and the air is too thick to breathe. You need a Gas Suit to go outside.",
    colors: { seabed: '#6f8f6a', sand: '#d8d29a', low: '#6fa85a', low2: '#94bd5f', mid: '#4f8f5f', high: '#6f8f7a', peak: '#c8d8b8', polar: '#d8e4c0' },
    water: { color: '#6fc8a8', opacity: 0.86, kind: 'water' },
    seaLevel: -2, bias: 0.04, continentAmp: 36, mountainAmp: 55, detailAmp: 4, freq: 1.35, polarCaps: false,
    sky: { day: '#c8ddb0', horizon: '#eef0cc', sunset: '#f0c890', night: '#28382f' },
    atmosphere: '#d0e8a0', nightAmbient: 0.62, mapColor: '#a8d878',
    haze: { thickness: 3.2, mist: '#f0f4d8' },
    flora: [
      { kind: 'palm', count: 1500, biomes: ['low', 'beach'], colors: ['#4f9f58', '#6cb25a', '#3f8f60'], scale: [1.1, 2.1] },
      { kind: 'bush', count: 3400, biomes: ['low', 'high', 'beach'], colors: ['#4f9a50', '#74b058', '#3f8a58'], scale: [0.9, 1.9] },
      { kind: 'lollipop', count: 1300, biomes: ['low', 'high'], colors: ['#5fa858', '#8abf5a', '#e8a860'], scale: [1.1, 2.2] },
      { kind: 'mushroom', count: 900, biomes: ['low'], colors: ['#f0b878', '#e88f8f', '#d8e088'], scale: [0.9, 2], glow: true },
      { kind: 'flower', count: 3200, biomes: ['low'], colors: ['#ffb37a', '#ffe27a', '#ff8fb1', '#ffffff'], scale: [1, 1.8] },
      { kind: 'tuft', count: 7000, biomes: ['low', 'high', 'beach'], colors: ['#6fae5a', '#94c060'], scale: [1, 1.9] },
    ],
    music: { root: 53, scale: LYDIAN },
  },
  barren: {
    id: 'barren', label: 'Barren world',
    colors: { seabed: '#55525f', sand: '#a8a4ac', low: '#9a96a0', low2: '#aaa6ae', mid: '#86828e', high: '#6f6c7a', peak: '#c8c6d0', polar: '#c8c6d0' },
    water: null,
    seaLevel: -200, bias: 0.12, continentAmp: 26, mountainAmp: 42, detailAmp: 5, freq: 1.6, polarCaps: false,
    sky: { day: '#141424', horizon: '#3a3848', sunset: '#6a5a60', night: '#06060f' },
    atmosphere: '#8a8898', nightAmbient: 0.5, mapColor: '#b8b4bc',
    fauna: 'none', airless: true, craters: 26,
    flora: [
      { kind: 'rock', count: 2600, biomes: ['low', 'high', 'peak'], colors: ['#8a8692', '#73707c', '#a09ca6'], scale: [0.5, 3.2] },
      { kind: 'crystal', count: 260, biomes: ['low', 'high'], colors: ['#c8c0e8', '#a8d8e8'], scale: [0.4, 1.1], glow: true },
    ],
    music: { root: 48, scale: WHOLE_TONE },
  },
  cyber: {
    id: 'cyber', label: 'Cyber world', requirement: 'radSuit',
    reqMessage: "The old reactors still leak radiation out there. You need a Radiation Suit to go outside.",
    colors: { seabed: '#2c2848', sand: '#403a60', low: '#3e3860', low2: '#4a4270', mid: '#544a7c', high: '#5e5488', peak: '#6c62a0', polar: '#6c62a0' },
    water: null,
    seaLevel: -200, bias: 0.18, continentAmp: 7, mountainAmp: 6, detailAmp: 0.7, freq: 1.1, polarCaps: false,
    sky: { day: '#5f55c0', horizon: '#e88fe0', sunset: '#ff7fb0', night: '#140e34' },
    atmosphere: '#a88fff', nightAmbient: 0.6, mapColor: '#a87fff',
    fauna: 'robot', districts: 24,
    groundGlow: { color: '#3a2a80', intensity: 0.55 },
    haze: { thickness: 1.5, mist: '#c89fff' },
    flora: [
      { kind: 'ruinTower', count: 150, biomes: ['low', 'high', 'peak'], colors: ['#46416c', '#534d7a', '#3c3860', '#5c5684'], scale: [3.5, 7.5], district: true },
      { kind: 'ruinBlock', count: 120, biomes: ['low', 'high', 'peak'], colors: ['#403c66', '#4c4674', '#58527e'], scale: [3, 6], district: true },
      { kind: 'ruinLean', count: 55, biomes: ['low', 'high', 'peak'], colors: ['#46416c', '#534d7a'], scale: [3, 6], district: true },
      { kind: 'neonSign', count: 80, biomes: ['low', 'high', 'peak'], colors: ['#4a4668'], scale: [2, 3.2], district: true },
      { kind: 'rubble', count: 900, biomes: ['low', 'high', 'peak'], colors: ['#46416c', '#534d7a', '#3c3860'], scale: [0.5, 1.7] },
      { kind: 'circuit', count: 1500, biomes: ['low', 'high', 'peak'], colors: ['#ffffff'], scale: [2.5, 5] },
      { kind: 'tuft', count: 2600, biomes: ['low', 'high'], colors: ['#8f7fe0', '#6fd0e8', '#d07fe0'], scale: [0.6, 1.2], glow: true },
    ],
    music: { root: 50, scale: DORIAN },
  },
  reef: {
    id: 'reef', label: 'Sky Reef world',
    colors: { seabed: '#d8c8a0', sand: '#f4e4b8', low: '#f4dfb0', low2: '#f8e8c4', mid: '#e8c8a0', high: '#d8a890', peak: '#c89088', polar: '#fff4dc' },
    water: null,
    seaLevel: -200, bias: 0.14, continentAmp: 22, mountainAmp: 24, detailAmp: 1.4, freq: 1.25, dunes: 3, polarCaps: false,
    sky: { day: '#3fb8d8', horizon: '#b8f4e8', sunset: '#ffc8a0', night: '#0c2a50' },
    atmosphere: '#6fe0e8', nightAmbient: 0.68, mapColor: '#5fd8d0',
    fauna: 'sea',
    haze: { thickness: 1.5, mist: '#d0fff4' },
    flora: [
      { kind: 'coralBranch', count: 1500, biomes: ['low', 'high'], colors: ['#ff8fa8', '#ff9f6f', '#c88fff', '#ffd06f', '#ff6f9f'], scale: [1.1, 3.6] },
      { kind: 'coralBrain', count: 800, biomes: ['low', 'high'], colors: ['#ff9fb8', '#8fe0c8', '#ffc88f', '#b8a8ff'], scale: [0.9, 3.2] },
      { kind: 'coralFan', count: 900, biomes: ['low', 'high'], colors: ['#d87fe0', '#ff7fa0', '#ffa86f', '#8f9fff'], scale: [1.2, 3.2] },
      { kind: 'tubeSponge', count: 500, biomes: ['low', 'high', 'peak'], colors: ['#ffe07f', '#ffb06f', '#8fe8d8'], scale: [1, 2.8] },
      { kind: 'anemone', count: 1300, biomes: ['low', 'high'], colors: ['#ff8fd0', '#8fe8ff', '#ffb07f', '#d8a8ff'], scale: [0.6, 1.5] },
      { kind: 'kelp', count: 900, biomes: ['low', 'high'], colors: ['#5fc88f', '#8fd86f', '#3fb8a0'], scale: [1, 2.4] },
      { kind: 'seaShell', count: 1400, biomes: ['low', 'high'], colors: ['#fff0e0', '#ffc8d8', '#ffd8a8'], scale: [0.5, 1.2] },
      { kind: 'rock', count: 500, biomes: ['low', 'high', 'peak'], colors: ['#e8d0b0', '#d8b8a0'], scale: [0.6, 2.4] },
    ],
    music: { root: 55, scale: LYDIAN },
  },
  moss: {
    id: 'moss', label: 'Moss Garden world',
    colors: { seabed: '#5f8f7f', sand: '#e8e0c8', low: '#6fa85f', low2: '#8fbf6a', mid: '#5f9a5f', high: '#7f9f7f', peak: '#a8b8a0', polar: '#e8f0e0' },
    water: { color: '#6fc8b8', opacity: 0.84, kind: 'water' },
    seaLevel: -3, bias: 0.16, continentAmp: 18, mountainAmp: 16, detailAmp: 1.2, freq: 1.7, polarCaps: false,
    sky: { day: '#a8d8c8', horizon: '#f0f4dc', sunset: '#ffc8a8', night: '#1a2a3a' },
    atmosphere: '#b8e8c8', nightAmbient: 0.62, mapColor: '#7fc87f',
    fauna: 'spirit',
    flora: [
      { kind: 'bonsai', count: 1100, biomes: ['low', 'high', 'beach'], colors: ['#4f9a5f', '#6fae5f', '#d87f6f', '#e8a0b0'], scale: [0.9, 2.6] },
      { kind: 'bamboo', count: 700, biomes: ['low', 'high'], colors: ['#8fc86f', '#a8d87f'], scale: [1, 1.9] },
      { kind: 'mossRock', count: 1700, biomes: ['low', 'high', 'beach', 'peak'], colors: ['#6fa85f', '#8fbf6a', '#5f9a5f'], scale: [0.6, 2.6] },
      { kind: 'stoneLantern', count: 260, biomes: ['low', 'beach'], colors: ['#a8a898', '#989888'], scale: [1, 1.5] },
      { kind: 'zenGarden', count: 130, biomes: ['low', 'beach'], colors: ['#ece4cc'], scale: [3, 6] },
      { kind: 'tuft', count: 9000, biomes: ['low', 'high', 'beach'], colors: ['#6fae5f', '#8fc46a', '#a8cf7a'], scale: [0.7, 1.4] },
      { kind: 'flower', count: 3400, biomes: ['low'], colors: ['#ffffff', '#ffd8e8', '#f8f0a0'], scale: [0.6, 1] },
    ],
    music: { root: 52, scale: MAJOR_PENTA },
  },
};
