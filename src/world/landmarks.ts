import * as THREE from 'three';
import { toon, addOutline, glowTexture, rbox } from '../core/gfx';
import { Rng, cuteName } from '../core/rng';
import type { Planet } from './planet';
import type { Subject } from '../game/subject';

const UP = new THREE.Vector3(0, 1, 0);

/** Find a random land direction on the planet (low/high biome). */
export function findLand(planet: Planet, rng: Rng, biomes = ['low', 'high']): THREE.Vector3 {
  const d = new THREE.Vector3();
  for (let i = 0; i < 400; i++) {
    d.set(...rng.dir());
    const h = planet.heightAt(d);
    if (biomes.includes(planet.biomeAt(d.x, d.y, d.z, h))) return d.clone();
  }
  return d.clone();
}

function placeOnSurface(obj: THREE.Object3D, planet: Planet, dir: THREE.Vector3, sink = 0, yaw = 0) {
  obj.position.copy(dir).multiplyScalar(planet.groundRadius(dir) - sink);
  obj.quaternion.setFromUnitVectors(UP, dir).multiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw));
}

// ---------------------------------------------------------------- rare flora

type RareKind = 'bellbloom' | 'spiralfern' | 'orbtree' | 'jellybulb' | 'sunflower' | 'fossil' | 'meteorite' | 'gearbloom' | 'holotree' | 'pearlshell' | 'glowfan';

export interface RareFloraSpecies { id: string; name: string; kind: RareKind; color: string; color2: string; base: number; glow: boolean; hint: string; planet: Planet }

const RARE_HINTS: Record<RareKind, string> = {
  bellbloom: 'A tall plant with glowing bells.',
  spiralfern: 'A curly fern that spirals upwards.',
  orbtree: 'A little tree with floating fruit.',
  jellybulb: 'A wobbly, translucent bulb.',
  sunflower: 'A big flower that follows the sun.',
  fossil: 'A huge spiral shell, turned to stone long ago.',
  meteorite: 'A fallen rock with glowing crystals in it.',
  pearlshell: 'A big open oyster, holding up a pearl.',
  glowfan: 'A fan of coral, glowing softly.',
  gearbloom: 'A metal flower with a slowly turning gear.',
  holotree: 'A little tree made of light, flickering on its projector.',
};

/** A lifeless world's "rare plant" is something that was only ever stone. */
export const isStone = (kind: RareKind) => kind === 'fossil' || kind === 'meteorite';

export function makeRareFlora(planet: Planet, rng: Rng, tier: number): RareFloraSpecies {
  const kind = rng.pick((planet.type.fauna === 'none' ? ['fossil', 'meteorite'] : planet.type.fauna === 'robot' ? ['gearbloom', 'holotree'] : planet.type.fauna === 'sea' ? ['pearlshell', 'glowfan'] : ['bellbloom', 'spiralfern', 'orbtree', 'jellybulb', 'sunflower']) as RareKind[]);
  return {
    id: `${planet.index}-F`,
    name: cuteName(rng) + ' ' + { bellbloom: 'Bell', spiralfern: 'Fern', orbtree: 'Orbtree', jellybulb: 'Bulb', sunflower: 'Bloom', fossil: 'Fossil', meteorite: 'Meteorite', gearbloom: 'Gearbloom', holotree: 'Holotree', pearlshell: 'Pearlshell', glowfan: 'Glowfan' }[kind],
    kind,
    color: rng.pick(['#ff9fd0', '#9fe7ff', '#fff19f', '#c8a8ff', '#a8ffb0', '#ffb38a']),
    color2: rng.pick(['#ffffff', '#ff6f91', '#6c5ce7', '#00b8a9']),
    base: Math.round(30 * tier),
    glow: kind !== 'sunflower' && kind !== 'fossil',
    hint: RARE_HINTS[kind],
    planet,
  };
}

export class RareFlora implements Subject {
  readonly kind = 'flora' as const;
  readonly root = new THREE.Group();
  private sway: THREE.Object3D[] = [];
  private glowMats: THREE.MeshToonMaterial[] = [];
  private phase = Math.random() * 10;
  active = false;
  private night = false;

  constructor(readonly species: RareFloraSpecies, readonly dir: THREE.Vector3) {
    const s = species;
    const stem = toon('#5aa65a');
    const glowMat = (c: string) => {
      const m = new THREE.MeshToonMaterial({ color: c, emissive: c, emissiveIntensity: 0.2, gradientMap: (toon('#fff') as THREE.MeshToonMaterial).gradientMap });
      this.glowMats.push(m);
      return m;
    };
    const sph = new THREE.SphereGeometry(1, 16, 12);
    const top = new THREE.Group();
    this.root.add(top);
    this.sway.push(top);
    switch (s.kind) {
      case 'bellbloom': {
        const st = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 3, 6), stem);
        st.position.y = 1.5;
        top.add(st);
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          const bell = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.45, 10, 1, true), glowMat(s.color));
          (bell.material as THREE.Material).side = THREE.DoubleSide;
          bell.position.set(Math.cos(a) * 0.45, 2.4 + (i % 2) * 0.35, Math.sin(a) * 0.45);
          top.add(bell);
          const bud = new THREE.Mesh(sph, glowMat(s.color2));
          bud.scale.setScalar(0.08);
          bud.position.copy(bell.position).add(new THREE.Vector3(0, -0.22, 0));
          top.add(bud);
        }
        break;
      }
      case 'spiralfern':
        for (let i = 0; i < 16; i++) {
          const t = i / 16;
          const leaf = new THREE.Mesh(sph, i % 3 === 0 ? glowMat(s.color) : toon(s.color2 === '#ffffff' ? '#7fd47a' : s.color2));
          const a = t * Math.PI * 5;
          leaf.position.set(Math.cos(a) * 0.5 * (1 - t), 0.2 + t * 3, Math.sin(a) * 0.5 * (1 - t));
          leaf.scale.setScalar(0.32 * (1 - t * 0.6));
          top.add(leaf);
        }
        break;
      case 'orbtree': {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.25, 2.2, 6), toon('#9a6b4f'));
        trunk.position.y = 1.1;
        top.add(trunk);
        const canopy = new THREE.Mesh(sph, toon('#6cc46e'));
        canopy.scale.set(1.2, 0.8, 1.2);
        canopy.position.y = 2.5;
        addOutline(canopy, 0.05);
        top.add(canopy);
        for (let i = 0; i < 4; i++) {
          const orb = new THREE.Mesh(sph, glowMat(s.color));
          orb.scale.setScalar(0.25);
          orb.position.set(Math.cos(i * 1.6) * 1.5, 3.4 + (i % 2) * 0.6, Math.sin(i * 1.6) * 1.5);
          top.add(orb);
          this.sway.push(orb);
        }
        break;
      }
      case 'jellybulb': {
        const bulb = new THREE.Mesh(sph, glowMat(s.color));
        (bulb.material as THREE.MeshToonMaterial).transparent = true;
        (bulb.material as THREE.MeshToonMaterial).opacity = 0.75;
        bulb.scale.set(0.9, 1.2, 0.9);
        bulb.position.y = 1.3;
        top.add(bulb);
        const core = new THREE.Mesh(sph, glowMat(s.color2));
        core.scale.setScalar(0.3);
        core.position.y = 1.3;
        top.add(core);
        for (let i = 0; i < 3; i++) {
          const leaf = new THREE.Mesh(sph, stem);
          leaf.scale.set(0.8, 0.08, 0.3);
          leaf.position.set(Math.cos(i * 2.1) * 0.6, 0.15, Math.sin(i * 2.1) * 0.6);
          leaf.rotation.y = -i * 2.1;
          top.add(leaf);
        }
        break;
      }
      case 'sunflower': {
        const st = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 3.4, 6), stem);
        st.position.y = 1.7;
        top.add(st);
        const head = new THREE.Group();
        head.position.y = 3.5;
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.15, 16), toon('#7a4a2a'));
        disc.rotation.x = Math.PI / 2;
        head.add(disc);
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const petal = new THREE.Mesh(sph, toon(s.color));
          petal.scale.set(0.35, 0.14, 0.05);
          petal.position.set(Math.cos(a) * 0.72, Math.sin(a) * 0.72, 0);
          petal.rotation.z = a;
          head.add(petal);
        }
        // a sleepy little face
        for (const ex of [-0.15, 0.15]) {
          const e = new THREE.Mesh(sph, toon('#2a2140'));
          e.scale.set(0.06, 0.08, 0.03);
          e.position.set(ex, 0.06, 0.09);
          head.add(e);
        }
        top.add(head);
        break;
      }
      case 'fossil': {
        // a big ammonite on edge, half out of the rock: a rounded stone disc with its spiral standing proud on both faces
        const shell = new THREE.Group();
        shell.position.y = 1.35;
        shell.rotation.x = -0.25;
        top.add(shell);
        const R = 1.55;
        const thick = 0.45;
        const disc = new THREE.Mesh(sph, toon('#cfc4a6'));
        disc.scale.set(R, R, thick);
        addOutline(disc, 0.04);
        shell.add(disc);
        const ridge = toon('#f1e8d0');
        // how far the disc's surface stands out from its middle, at distance r from the center
        const bulge = (r: number) => thick * Math.sqrt(Math.max(0, 1 - (r * r) / (R * R)));
        for (const side of [-1, 1]) {
          const whorl: THREE.Vector3[] = [];
          for (let i = 0; i <= 64; i++) {
            const t = i / 64;
            const a = t * 3.2 * Math.PI * 2;
            const r = 1.4 * (1 - t) + 0.08;
            whorl.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, side * bulge(r)));
          }
          shell.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(whorl), 160, 0.075, 6), ridge));
        }
        // ribs round the outer turn
        const ribGeo = new THREE.BoxGeometry(0.3, 0.09, bulge(1.2) * 2 + 0.06);
        for (let i = 0; i < 22; i++) {
          const a = (i / 22) * Math.PI * 2;
          const rib = new THREE.Mesh(ribGeo, ridge);
          rib.position.set(Math.cos(a) * 1.2, Math.sin(a) * 1.2, 0);
          rib.rotation.z = a;
          shell.add(rib);
        }
        const bed = new THREE.Mesh(sph, toon('#6f6b78'));
        bed.scale.set(1.9, 0.5, 1.1);
        bed.position.y = 0.2;
        top.add(bed);
        break;
      }
      case 'pearlshell': {
        const lower = new THREE.Mesh(sph, toon(s.color));
        lower.scale.set(1.3, 0.28, 1.1);
        lower.position.y = 0.32;
        addOutline(lower, 0.04);
        top.add(lower);
        const upper = new THREE.Mesh(sph, toon(s.color));
        upper.scale.set(1.25, 0.26, 1.05);
        upper.position.set(0, 1.05, -0.62);
        upper.rotation.x = -0.72;
        addOutline(upper, 0.04);
        top.add(upper);
        const pearl = new THREE.Mesh(sph, glowMat(s.color2 === '#ffffff' ? '#fff4e8' : s.color2));
        pearl.scale.setScalar(0.38);
        pearl.position.set(0, 0.86, 0.2);
        top.add(pearl);
        break;
      }
      case 'glowfan': {
        const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.13, 1.1, 6), toon('#b89f8f'));
        stalk.position.y = 0.55;
        top.add(stalk);
        const fan = new THREE.Mesh(sph, glowMat(s.color));
        fan.scale.set(1.45, 1.35, 0.06);
        fan.position.y = 2;
        top.add(fan);
        for (let i = 0; i < 9; i++) {
          const a = (i - 4) * 0.28;
          const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.04, 2.5, 4), toon(s.color2));
          rib.position.set(Math.sin(a) * 1.25, 0.85 + Math.cos(a) * 1.25, 0.07);
          rib.rotation.z = -a;
          top.add(rib);
        }
        break;
      }
      case 'gearbloom': {
        const steel = toon('#b8bcd0');
        const st = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 3, 6), steel);
        st.position.y = 1.5;
        top.add(st);
        for (const side of [-1, 1]) {
          const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.05, 0.28), steel);
          leaf.position.set(side * 0.38, 0.9 + side * 0.25, 0);
          leaf.rotation.z = side * 0.4;
          top.add(leaf);
        }
        const gear = new THREE.Group();
        gear.position.set(0, 3.2, 0.1);
        gear.rotation.x = -0.25;
        const face = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.12, 16), toon(s.color));
        face.rotation.x = Math.PI / 2;
        addOutline(face, 0.03);
        gear.add(face);
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.3, 0.12), toon(s.color));
          tooth.position.set(Math.cos(a) * 0.65, Math.sin(a) * 0.65, 0);
          tooth.rotation.z = a + Math.PI / 2;
          gear.add(tooth);
        }
        const core = new THREE.Mesh(sph, glowMat(s.color2));
        core.scale.set(0.24, 0.24, 0.1);
        core.position.z = 0.08;
        gear.add(core);
        top.add(gear);
        this.sway.push(gear);
        break;
      }
      case 'holotree': {
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.75, 0.3, 10), toon('#4a4668'));
        base.position.y = 0.15;
        addOutline(base, 0.03);
        top.add(base);
        const light = glowMat(s.color);
        light.transparent = true;
        light.opacity = 0.75;
        light.depthWrite = false;
        for (let i = 0; i < 3; i++) {
          const tier = new THREE.Mesh(new THREE.ConeGeometry(1.1 - i * 0.28, 1.4, 6), light);
          tier.position.y = 1.4 + i * 0.85;
          top.add(tier);
        }
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.9, 6), light);
        trunk.position.y = 0.7;
        top.add(trunk);
        this.sway.push(top);
        break;
      }
      case 'meteorite': {
        const crater = new THREE.Mesh(sph, toon('#3f3b46'));
        crater.scale.set(2, 0.12, 2);
        top.add(crater);
        // (separate faces, so it reads as a chipped rock and not a ball)
        const lump = new THREE.IcosahedronGeometry(1, 1);
        lump.computeVertexNormals();
        const rock = new THREE.Mesh(lump, toon('#57525f'));
        rock.scale.set(1.3, 1.05, 1.15);
        rock.rotation.set(0.5, 0.8, 0.2);
        rock.position.y = 1;
        addOutline(rock, 0.04);
        top.add(rock);
        const shard = new THREE.OctahedronGeometry(1);
        for (let i = 0; i < 6; i++) {
          const a = i * 2.4;
          const up = 0.15 + (i % 3) * 0.32;
          const dir = new THREE.Vector3(Math.cos(a), up, Math.sin(a)).normalize();
          const crystal = new THREE.Mesh(shard, glowMat(i % 2 ? s.color : s.color2));
          crystal.position.set(dir.x * 1.2, 1 + dir.y * 1, dir.z * 1.05);
          crystal.scale.set(0.2, 0.42, 0.2);
          crystal.quaternion.setFromUnitVectors(UP, dir);
          top.add(crystal);
        }
        break;
      }
    }
    this.root.scale.setScalar(1.3);
  }

  get id() { return this.species.id; }
  get name() { return this.species.name; }
  get base() { return this.species.base; }
  get radius() { return 2.2; }
  get planet() { return this.species.planet; }

  mount(parent: THREE.Object3D) {
    placeOnSurface(this.root, this.species.planet, this.dir, 0.1, Math.random() * 6);
    parent.add(this.root);
  }

  photographable() { return this.active; }
  behaviorTag() { return this.night && this.species.glow ? { label: 'Glowing', mult: 1.3 } : null; }
  worldCenter(out: THREE.Vector3) { return this.root.localToWorld(out.set(0, 2, 0)); }

  update(dt: number, t: number) {
    this.night = this.species.planet.sunElevation(this.dir) < -0.05;
    const g = this.night ? 1.2 : 0.2;
    for (const m of this.glowMats) m.emissiveIntensity += (g - m.emissiveIntensity) * Math.min(1, dt * 2);
    if (isStone(this.species.kind)) return;
    if (this.species.kind === 'gearbloom') { this.sway[1].rotation.z += dt * 0.5; this.sway[0].rotation.set(0, 0, 0); return; }
    if (this.species.kind === 'holotree') {
      // a slow turn, and the odd flicker
      this.sway[0].rotation.y += dt * 0.4;
      for (const m of this.glowMats) m.opacity = 0.7 + Math.sin(t * 11 + this.phase) * 0.07 + (Math.sin(t * 1.7 + this.phase) > 0.96 ? -0.3 : 0);
      return;
    }
    this.sway[0].rotation.z = Math.sin(t * 1.3 + this.phase) * 0.05;
    this.sway[0].rotation.x = Math.sin(t * 0.9 + this.phase) * 0.04;
    for (let i = 1; i < this.sway.length; i++) this.sway[i].position.y += Math.sin(t * 2 + i) * 0.002;
    if (this.species.kind === 'jellybulb') this.sway[0].scale.setScalar(1 + Math.sin(t * 2.5 + this.phase) * 0.05);
  }
}

// ---------------------------------------------------------------- landmarks

export type LandmarkKind =
  | 'arch' | 'spire' | 'isles' | 'geyser' | 'stones' | 'bones' | 'bigtree' | 'volcano'
  | 'rainbow' | 'wreck' | 'statue' | 'fallenStar' | 'giantShroom' | 'skyJellies' | 'hotSprings' | 'portal' | 'bigFlower' | 'geode' | 'snowfriend' | 'haunted'
  | 'megaTower' | 'fallenBot' | 'dataCore' | 'holoBoard'
  | 'giantClam' | 'sunkenShip' | 'coralTower' | 'sandCastle'
  | 'sacredGate' | 'giantBonsai' | 'mossPagoda' | 'stoneBridge';

type PT = Planet['type']['id'];
const ALL: PT[] = ['verdant', 'dune', 'glacia', 'ember', 'mycel', 'aqua', 'prism', 'rad', 'spooky', 'greenhouse', 'barren'];
/** Which planet types each landmark can appear on. */
export const LANDMARK_TYPES: Record<LandmarkKind, PT[]> = {
  arch: ALL,
  spire: ['prism', 'glacia', 'verdant', 'dune', 'barren'],
  isles: ['verdant', 'prism', 'glacia', 'mycel', 'aqua', 'greenhouse'],
  geyser: ['verdant', 'dune', 'ember', 'aqua', 'glacia', 'rad', 'greenhouse', 'reef'],
  stones: [...ALL, 'moss'],
  bones: ['dune', 'mycel', 'verdant', 'glacia', 'rad', 'spooky', 'barren', 'reef'],
  bigtree: ['verdant', 'mycel', 'aqua', 'spooky', 'greenhouse', 'moss'],
  volcano: ['ember'],
  rainbow: ['verdant', 'aqua', 'prism', 'dune'],
  wreck: [...ALL, 'cyber'],
  statue: ALL,
  fallenStar: ALL,
  giantShroom: ['verdant', 'mycel', 'aqua', 'ember', 'rad', 'spooky', 'greenhouse'],
  skyJellies: ['mycel', 'aqua', 'prism', 'verdant', 'rad', 'greenhouse'],
  hotSprings: ['glacia', 'verdant', 'dune', 'ember', 'greenhouse'],
  portal: [...ALL, 'cyber'],
  bigFlower: ['verdant', 'prism', 'aqua', 'mycel', 'greenhouse'],
  geode: ['prism', 'glacia', 'dune', 'ember', 'rad', 'barren'],
  snowfriend: ['glacia'],
  haunted: ['spooky'],
  megaTower: ['cyber'],
  fallenBot: ['cyber'],
  dataCore: ['cyber'],
  holoBoard: ['cyber'],
  giantClam: ['reef'],
  sunkenShip: ['reef'],
  coralTower: ['reef'],
  sandCastle: ['reef'],
  sacredGate: ['moss'],
  giantBonsai: ['moss'],
  mossPagoda: ['moss'],
  stoneBridge: ['moss'],
};
/** Each seed's "which kinds exist here" draw shuffles this list, so it mustn't change or every seed's landmarks would. */
const OWN_LANDMARKS: Partial<Record<PT, LandmarkKind[]>> = {
  cyber: ['megaTower', 'fallenBot', 'dataCore', 'holoBoard'],
  reef: ['giantClam', 'sunkenShip', 'coralTower', 'sandCastle'],
  moss: ['sacredGate', 'giantBonsai', 'mossPagoda', 'stoneBridge'],
};
export const LANDMARK_KINDS = (Object.keys(LANDMARK_TYPES) as LandmarkKind[]).filter((k) => !Object.values(OWN_LANDMARKS).flat().includes(k));

/** Pick `n` distinct landmark kinds for a planet from this seed's enabled set. */
export function pickLandmarks(type: PT, enabled: Set<LandmarkKind>, rng: Rng, n: number, used: Map<LandmarkKind, number>): LandmarkKind[] {
  let pool = rng.shuffle([...LANDMARK_KINDS.filter((k) => enabled.has(k) && LANDMARK_TYPES[k].includes(type)), ...(OWN_LANDMARKS[type] ?? [])]);
  if (pool.length < n) pool = [...pool, ...rng.shuffle(LANDMARK_KINDS.filter((k) => LANDMARK_TYPES[k].includes(type) && !pool.includes(k)))];
  // prefer kinds this system hasn't shown yet
  pool.sort((a, b) => (used.get(a) ?? 0) - (used.get(b) ?? 0));
  const picks = pool.slice(0, n);
  for (const k of picks) used.set(k, (used.get(k) ?? 0) + 1);
  return picks;
}

const LM_NAMES: Record<LandmarkKind, string[]> = {
  arch: ['Arch', 'Gateway', 'Bridge'],
  spire: ['Spire', 'Crystal Crown', 'Prism Tower'],
  isles: ['Sky Isles', 'Floating Gardens', 'Drifting Rocks'],
  geyser: ['Geyser', 'Steam Vent', 'Fountain'],
  stones: ['Stone Circle', 'Monoliths', 'Old Stones'],
  bones: ['Old Bones', 'Giant Ribs', 'Fossil'],
  bigtree: ['Great Tree', 'Elder Tree', 'World Tree'],
  volcano: ['Volcano', 'Fire Mountain', 'Smoky Peak'],
  rainbow: ['Rainbow', 'Sky Ribbon', 'Colour Bridge'],
  wreck: ['Old Rocket', 'Shipwreck', 'Lost Lander'],
  statue: ['Stone Face', 'Big Head', 'Dreamer Statue'],
  fallenStar: ['Fallen Star', 'Star Crater', 'Wishing Star'],
  giantShroom: ['Giant Mushroom', 'Toadstool', 'Cap Tower'],
  skyJellies: ['Sky Jellies', 'Floating Jellies', 'Drift Bloom'],
  hotSprings: ['Hot Springs', 'Steam Pools', 'Bath Pools'],
  portal: ['Portal', 'Star Gate', 'Shimmer Ring'],
  bigFlower: ['Giant Bloom', 'Sun Flower', 'Petal Tower'],
  geode: ['Geode', 'Crystal Egg', 'Gem Cave'],
  snowfriend: ['Snow Friend', 'Frost Buddy', 'Ice Giant'],
  haunted: ['Haunted House', 'Spooky Manor', 'Creaky Cottage'],
  megaTower: ['Megatower', 'Server Spire', 'Last Skyscraper'],
  fallenBot: ['Fallen Colossus', 'Sleeping Giant', 'Old Guardian'],
  dataCore: ['Data Core', 'Memory Cube', 'Mainframe'],
  holoBoard: ['Holo-Billboard', 'Neon Sign', 'Light Board'],
  giantClam: ['Giant Clam', 'Pearl Keeper', 'Great Oyster'],
  sunkenShip: ['Stranded Galleon', 'Sunken Ship', 'Dry Dock'],
  coralTower: ['Coral Tower', 'Reef Spire', 'Pink Citadel'],
  sandCastle: ['Sand Castle', 'Sand Fortress', 'Bucket Keep'],
  sacredGate: ['Great Gate', 'Red Gate', 'Moss Gate'],
  giantBonsai: ['Great Bonsai', 'Tiny Giant', 'Patient Tree'],
  mossPagoda: ['Moss Pagoda', 'Bell Tower', 'Green Pagoda'],
  stoneBridge: ['Stone Bridge', 'Moon Bridge', 'Old Crossing'],
};
const LM_ADJ = ['Whispering', 'Sleepy', 'Rainbow', 'Lonely', 'Singing', 'Ancient', 'Mossy', 'Twinkling', 'Grumpy', 'Gentle', 'Starlit', 'Hidden'];

export class Landmark implements Subject {
  readonly kind = 'landmark' as const;
  readonly root = new THREE.Group();
  readonly id: string;
  readonly name: string;
  readonly base: number;
  readonly radius: number;
  /** Planet-local sphere colliders (centre, radius) for the player. */
  readonly colliders: { c: THREE.Vector3; r: number }[] = [];
  readonly kindName: LandmarkKind;
  private erupt = 0;
  private nextErupt = 8;
  private particles: THREE.Points | null = null;
  private pVel: Float32Array | null = null;
  private anim: THREE.Object3D[] = [];
  readonly hint: string;

  private glowMats: THREE.MeshToonMaterial[] = [];
  private night = false;
  private centerY = 0;
  nightTag: { label: string; mult: number } | null = null;
  private sparkles: THREE.Sprite[] = [];
  private petals: THREE.Object3D[] = [];

  constructor(readonly planet: Planet, readonly dir: THREE.Vector3, index: number, kind: LandmarkKind, rng: Rng, tier: number) {
    const t = planet.type.id;
    this.kindName = kind;
    this.id = `${planet.index}-L${index}`;
    this.name = `The ${rng.pick(LM_ADJ)} ${rng.pick(LM_NAMES[this.kindName])}`;
    this.base = Math.round(60 * tier);
    this.hint = 'A landmark visible from orbit.';
    const C = planet.type.colors;
    const rock = toon(C.high);
    const glowC = planet.type.flora.find((f) => f.glow)?.colors[0] ?? '#9fe7ff';
    let radius = 25;
    switch (this.kindName) {
      case 'arch': {
        const g = new THREE.Mesh(new THREE.TorusGeometry(22, 5, 10, 24, Math.PI), rock);
        g.position.y = -2;
        addOutline(g, 0.6);
        this.root.add(g);
        for (const x of [-22, 22]) this.colliders.push({ c: new THREE.Vector3(x, 4, 0), r: 6 });
        this.colliders.push({ c: new THREE.Vector3(-14, 16, 0), r: 6 }, { c: new THREE.Vector3(14, 16, 0), r: 6 }, { c: new THREE.Vector3(0, 20, 0), r: 6 });
        radius = 26;
        break;
      }
      case 'spire': {
        for (let i = 0; i < 7; i++) {
          const h = i === 0 ? 45 : rng.range(12, 28);
          const m = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), toon(glowC, { emissive: glowC, emissiveIntensity: 0.35 }));
          const a = i * 0.9;
          const off = i === 0 ? 0 : 7;
          m.scale.set(h * 0.18, h * 0.6, h * 0.18);
          m.position.set(Math.cos(a) * off, h * 0.45, Math.sin(a) * off);
          m.rotation.set(Math.cos(a) * 0.3 * (i ? 1 : 0), a, Math.sin(a) * 0.3 * (i ? 1 : 0));
          addOutline(m, 0.3);
          this.root.add(m);
          this.colliders.push({ c: new THREE.Vector3(m.position.x, h * 0.3, m.position.z), r: h * 0.18 });
        }
        radius = 24;
        break;
      }
      case 'isles': {
        for (let i = 0; i < 4; i++) {
          const isle = new THREE.Group();
          const r = i === 0 ? 9 : rng.range(4, 6);
          const base = new THREE.Mesh(new THREE.ConeGeometry(r, r * 1.6, 9), rock);
          base.rotation.x = Math.PI;
          isle.add(base);
          const top = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.98, 1.2, 9), toon(C.low));
          top.position.y = r * 0.8 + 0.6;
          isle.add(top);
          const tree = new THREE.Mesh(new THREE.SphereGeometry(r * 0.35, 10, 8), toon(C.mid));
          tree.position.y = r * 0.8 + r * 0.45;
          isle.add(tree);
          addOutline(base, 0.3);
          const a = i * 1.9;
          isle.position.set(Math.cos(a) * (i ? 16 : 0), 26 + i * 7, Math.sin(a) * (i ? 16 : 0));
          this.root.add(isle);
          this.anim.push(isle);
        }
        radius = 26;
        break;
      }
      case 'geyser': {
        const mound = new THREE.Mesh(new THREE.ConeGeometry(9, 6, 14, 1, true), rock);
        mound.position.y = 2;
        addOutline(mound, 0.3);
        this.root.add(mound);
        const pool = new THREE.Mesh(new THREE.CircleGeometry(3, 16), toon('#9fe7ff', { emissive: '#4fc3e8', emissiveIntensity: 0.4 }));
        pool.rotation.x = -Math.PI / 2;
        pool.position.y = 4.9;
        this.root.add(pool);
        this.colliders.push({ c: new THREE.Vector3(0, 0, 0), r: 7 });
        const n = 260;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
        this.pVel = new Float32Array(n * 4);
        this.particles = new THREE.Points(g, new THREE.PointsMaterial({ size: 2.4, map: glowTexture(), color: t === 'ember' ? '#ffb07a' : '#e8f8ff', transparent: true, depthWrite: false, opacity: 0.85 }));
        this.particles.frustumCulled = false;
        this.root.add(this.particles);
        this.nextErupt = rng.range(3, 10);
        radius = 14;
        break;
      }
      case 'stones': {
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2;
          const h = rng.range(7, 11);
          const s = new THREE.Mesh(new THREE.BoxGeometry(2.6, h, 1.6), rock);
          s.position.set(Math.cos(a) * 16, h / 2 - 0.5, Math.sin(a) * 16);
          s.rotation.y = -a;
          s.rotation.z = rng.range(-0.08, 0.08);
          addOutline(s, 0.2);
          this.root.add(s);
          const rune = new THREE.Mesh(new THREE.CircleGeometry(0.6, 12), toon(glowC, { emissive: glowC, emissiveIntensity: 1 }));
          rune.position.set(Math.cos(a) * 15.1, h * 0.6, Math.sin(a) * 15.1);
          rune.lookAt(0, h * 0.6, 0);
          this.root.add(rune);
          this.colliders.push({ c: new THREE.Vector3(s.position.x, 2, s.position.z), r: 1.8 });
        }
        const center = new THREE.Mesh(new THREE.CylinderGeometry(3, 3.5, 1.2, 12), rock);
        center.position.y = 0.3;
        this.root.add(center);
        radius = 18;
        break;
      }
      case 'bones': {
        const boneMat = toon('#fff6e2');
        const spine = new THREE.Mesh(new THREE.CapsuleGeometry(1.2, 40, 4, 8), boneMat);
        spine.rotation.x = Math.PI / 2;
        spine.position.y = 1;
        this.root.add(spine);
        for (let i = 0; i < 8; i++) {
          const z = -16 + i * 4.4;
          const rib = new THREE.Mesh(new THREE.TorusGeometry(9 - Math.abs(i - 3.5) * 0.8, 0.7, 6, 16, Math.PI), boneMat);
          rib.position.set(0, 0, z);
          addOutline(rib, 0.15);
          this.root.add(rib);
        }
        const skull = new THREE.Mesh(new THREE.SphereGeometry(5, 14, 10), boneMat);
        skull.position.set(0, 3, 24);
        skull.scale.set(1, 0.8, 1.3);
        addOutline(skull, 0.3);
        this.root.add(skull);
        for (const ex of [-2, 2]) {
          const eye = new THREE.Mesh(new THREE.SphereGeometry(1.2, 10, 8), toon('#2a2140'));
          eye.position.set(ex, 4.5, 29.5);
          this.root.add(eye);
        }
        this.colliders.push({ c: new THREE.Vector3(0, 3, 24), r: 5.5 });
        radius = 26;
        break;
      }
      case 'bigtree': {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(3, 5, 34, 10), toon('#8a5f45'));
        trunk.position.y = 16;
        addOutline(trunk, 0.3);
        this.root.add(trunk);
        const leafC = planet.type.flora[0]?.colors[0] ?? C.mid;
        for (let i = 0; i < 6; i++) {
          const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), toon(leafC));
          const a = i * 1.05;
          const r = i === 0 ? 0 : 11;
          blob.position.set(Math.cos(a) * r, 36 + (i % 2) * 5, Math.sin(a) * r);
          blob.scale.setScalar(i === 0 ? 15 : rng.range(8, 11));
          addOutline(blob, 0.4);
          this.root.add(blob);
          this.anim.push(blob);
        }
        this.colliders.push({ c: new THREE.Vector3(0, 3, 0), r: 5 }, { c: new THREE.Vector3(0, 12, 0), r: 4 });
        radius = 28;
        break;
      }
      case 'rainbow': {
        const cols = ['#ff8fa3', '#ffb36b', '#fff27a', '#9ff0a0', '#8fd3ff', '#b8a8ff'];
        cols.forEach((c, i) => {
          const band = new THREE.Mesh(new THREE.TorusGeometry(34 - i * 1.5, 0.75, 6, 48, Math.PI), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.75, depthWrite: false }));
          band.position.y = -3;
          this.root.add(band);
        });
        for (const x of [-31, 31]) for (let k = 0; k < 3; k++) {
          const cl = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), toon('#ffffff'));
          cl.scale.setScalar(4.5 - k);
          cl.position.set(x + (k - 1) * 3.5, k * 1.6, (k - 1) * 2);
          addOutline(cl, 0.2);
          this.root.add(cl);
        }
        radius = 32;
        this.centerY = 16;
        break;
      }
      case 'wreck': {
        const rocket = new THREE.Group();
        const hullM = toon('#efe4d2');
        const red = toon('#ff6f61');
        const body = new THREE.Mesh(new THREE.CapsuleGeometry(4, 12, 8, 16), hullM);
        addOutline(body, 0.25);
        rocket.add(body);
        const nose = new THREE.Mesh(new THREE.ConeGeometry(4, 7, 16), red);
        nose.position.y = 12.5;
        rocket.add(nose);
        for (let i = 0; i < 3; i++) {
          const fin = new THREE.Mesh(rbox(0.6, 5, 4, 0.25), red);
          const a = (i / 3) * Math.PI * 2;
          fin.position.set(Math.cos(a) * 4.5, -6, Math.sin(a) * 4.5);
          fin.rotation.y = -a;
          rocket.add(fin);
        }
        for (const y of [-1, 4]) {
          const port = new THREE.Mesh(new THREE.CircleGeometry(1.2, 16), toon('#5fb6e6', { emissive: '#2f86c6', emissiveIntensity: 0.4 }));
          port.position.set(0, y, 4.05);
          rocket.add(port);
          const ring = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.25, 6, 16), toon('#b9a68c'));
          ring.position.copy(port.position);
          rocket.add(ring);
        }
        for (let i = 0; i < 6; i++) {
          const moss = new THREE.Mesh(new THREE.SphereGeometry(1.4, 8, 6), toon(planet.type.colors.low));
          moss.scale.set(1, 0.4, 1);
          moss.position.set(rng.range(-3, 3), rng.range(-6, 6), rng.range(-3, 3)).setLength(3.9);
          rocket.add(moss);
        }
        rocket.rotation.set(1.1, 0, 0.35);
        rocket.position.y = 3;
        this.root.add(rocket);
        this.colliders.push({ c: new THREE.Vector3(0, 3, 0), r: 5 }, { c: new THREE.Vector3(0, 6, -6), r: 4.5 }, { c: new THREE.Vector3(0, 1, 6), r: 4.5 });
        radius = 13;
        this.centerY = 5;
        break;
      }
      case 'statue': {
        const stone = toon('#c9bfb4');
        const head = new THREE.Mesh(new THREE.SphereGeometry(9, 24, 18), stone);
        head.scale.set(1, 0.9, 1);
        head.position.y = 7;
        addOutline(head, 0.35);
        this.root.add(head);
        const dark = toon('#5a4f63');
        for (const x of [-3.4, 3.4]) {
          const eye = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.35, 6, 16, Math.PI), dark);
          eye.position.set(x, 8.5, 8.2);
          eye.rotation.z = Math.PI;
          this.root.add(eye);
          const blush = new THREE.Mesh(new THREE.SphereGeometry(1.4, 12, 8), toon('#ffb3c7'));
          blush.scale.set(1, 0.6, 0.3);
          blush.position.set(x * 1.45, 5.6, 7.3);
          this.root.add(blush);
        }
        const smile = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.35, 6, 16, Math.PI), dark);
        smile.position.set(0, 5.2, 8.5);
        smile.rotation.z = Math.PI;
        this.root.add(smile);
        const moss = new THREE.Mesh(new THREE.SphereGeometry(7, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon(planet.type.colors.low));
        moss.scale.set(1, 0.45, 1);
        moss.position.y = 13.2;
        this.root.add(moss);
        const fl = new THREE.Mesh(new THREE.SphereGeometry(1.2, 10, 8), toon('#ff8fb1'));
        fl.position.set(2, 16.5, 1);
        this.root.add(fl);
        this.colliders.push({ c: new THREE.Vector3(0, 7, 0), r: 9 });
        radius = 11;
        this.centerY = 7;
        break;
      }
      case 'fallenStar': {
        const crater = new THREE.Mesh(new THREE.TorusGeometry(11, 3, 8, 24), rock);
        crater.rotation.x = Math.PI / 2;
        crater.scale.z = 0.45;
        this.root.add(crater);
        const shape = new THREE.Shape();
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
          const r = i % 2 ? 2.2 : 5;
          if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r); else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        const star = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 1.6, bevelEnabled: true, bevelThickness: 0.6, bevelSize: 0.6, bevelSegments: 3 }), this.glowMat('#ffe27a', 0.6));
        star.geometry.center();
        star.position.y = 4.5;
        star.rotation.set(-0.4, 0.3, 0.2);
        addOutline(star, 0.2);
        this.root.add(star);
        this.anim.push(star);
        for (const x of [-1.6, 1.6]) {
          const e = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), toon('#2a2140'));
          e.position.set(x, 0.6, 1.9);
          star.add(e);
        }
        for (let i = 0; i < 8; i++) {
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#fff6b0', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
          sp.position.set(rng.range(-8, 8), rng.range(2, 12), rng.range(-8, 8));
          sp.scale.setScalar(rng.range(1, 2.4));
          this.root.add(sp);
          this.sparkles.push(sp);
        }
        this.colliders.push({ c: new THREE.Vector3(0, 4.5, 0), r: 4.5 });
        radius = 12;
        this.centerY = 4;
        this.nightTag = { label: 'Twinkling', mult: 1.4 };
        break;
      }
      case 'giantShroom': {
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(3, 4.5, 26, 14), toon('#fff3e0'));
        stem.position.y = 13;
        addOutline(stem, 0.3);
        this.root.add(stem);
        const capC = rng.pick(['#ff7aa8', '#7fe0ff', '#ffb84d', '#b48aff']);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(16, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), this.glowMat(capC, 0.15));
        cap.scale.y = 0.6;
        cap.position.y = 25;
        addOutline(cap, 0.5);
        this.root.add(cap);
        const under = new THREE.Mesh(new THREE.CircleGeometry(16, 28), toon('#fff3e0', { side: THREE.DoubleSide }));
        under.rotation.x = Math.PI / 2;
        under.position.y = 25;
        this.root.add(under);
        for (let i = 0; i < 9; i++) {
          const a = rng.range(0, Math.PI * 2), e = rng.range(0.25, 1.3);
          const sp = new THREE.Mesh(new THREE.SphereGeometry(1.8, 10, 8), toon('#ffffff'));
          sp.position.set(Math.cos(a) * Math.cos(e) * 16, 25 + Math.sin(e) * 9.6, Math.sin(a) * Math.cos(e) * 16);
          sp.scale.set(1, 0.4, 1);
          sp.lookAt(sp.position.clone().sub(new THREE.Vector3(0, 25, 0)).multiplyScalar(2).add(new THREE.Vector3(0, 25, 0)));
          this.root.add(sp);
        }
        this.colliders.push({ c: new THREE.Vector3(0, 3, 0), r: 4.6 }, { c: new THREE.Vector3(0, 11, 0), r: 3.6 }, { c: new THREE.Vector3(0, 18, 0), r: 3.4 }, { c: new THREE.Vector3(0, 26, 0), r: 9.5 });
        radius = 20;
        this.centerY = 20;
        this.nightTag = { label: 'Glowing', mult: 1.3 };
        break;
      }
      case 'skyJellies': {
        const cols = ['#ff9fe0', '#9fe7ff', '#c8a8ff', '#a8ffcf'];
        for (let i = 0; i < 7; i++) {
          const j = new THREE.Group();
          const r = i === 0 ? 5 : rng.range(2.2, 3.8);
          const m = this.glowMat(rng.pick(cols), 0.35);
          m.transparent = true;
          m.opacity = 0.8;
          const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), m);
          j.add(dome);
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * Math.PI * 2;
            const ten = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.25, r * 2.2, 5), m);
            ten.position.set(Math.cos(a) * r * 0.55, -r * 1.1, Math.sin(a) * r * 0.55);
            j.add(ten);
          }
          for (const x of [-r * 0.35, r * 0.35]) {
            const e = new THREE.Mesh(new THREE.SphereGeometry(r * 0.1, 8, 6), toon('#2a2140'));
            e.position.set(x, r * 0.4, r * 0.85);
            j.add(e);
          }
          const a = i * 2.3;
          j.position.set(Math.cos(a) * (i ? 14 : 0), 22 + rng.range(0, 18), Math.sin(a) * (i ? 14 : 0));
          j.userData.y0 = j.position.y;
          this.root.add(j);
          this.anim.push(j);
        }
        radius = 22;
        this.centerY = 30;
        this.nightTag = { label: 'Glowing', mult: 1.3 };
        break;
      }
      case 'hotSprings': {
        const pools = [[0, 0, 6], [10, 4, 4], [-7, 8, 3.5]] as const;
        for (const [x, z, r] of pools) {
          const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 1.2, 8, 20), rock);
          rim.rotation.x = Math.PI / 2;
          rim.scale.z = 0.5;
          rim.position.set(x, 0.3, z);
          this.root.add(rim);
          const water = new THREE.Mesh(new THREE.CircleGeometry(r, 20), toon('#8ff0e8', { emissive: '#3fc6c0', emissiveIntensity: 0.5 }));
          water.rotation.x = -Math.PI / 2;
          water.position.set(x, 0.45, z);
          this.root.add(water);
        }
        this.makeParticles(160, 4, '#ffffff', 0.5);
        radius = 14;
        this.centerY = 3;
        break;
      }
      case 'portal': {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(9, 1.4, 10, 36), toon('#b9b0c9'));
        ring.position.y = 10;
        addOutline(ring, 0.25);
        this.root.add(ring);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const rune = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), this.glowMat(glowC, 0.8));
          rune.position.set(Math.cos(a) * 9, 10 + Math.sin(a) * 9, 1.3);
          this.root.add(rune);
        }
        const disc = new THREE.Mesh(new THREE.CircleGeometry(7.8, 32), new THREE.MeshBasicMaterial({ map: swirlTexture(), transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
        disc.position.y = 10;
        this.root.add(disc);
        this.anim.push(disc);
        for (const x of [-7, 7]) {
          const base = new THREE.Mesh(rbox(3, 2, 3, 0.4), rock);
          base.position.set(x, 0.5, 0);
          this.root.add(base);
          this.colliders.push({ c: new THREE.Vector3(x, 2, 0), r: 2.5 });
        }
        radius = 11;
        this.centerY = 10;
        this.nightTag = { label: 'Shimmering', mult: 1.3 };
        break;
      }
      case 'bigFlower': {
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.4, 22, 10), toon('#5aa65a'));
        stem.position.y = 11;
        this.root.add(stem);
        for (const side of [-1, 1]) {
          const leaf = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), toon('#6cc46e'));
          leaf.scale.set(6, 0.5, 2.5);
          leaf.position.set(side * 5, 6 + side, 0);
          leaf.rotation.z = side * 0.4;
          this.root.add(leaf);
        }
        const head = new THREE.Group();
        head.position.y = 22;
        const petalC = rng.pick(['#ff9fc4', '#fff19f', '#c8a8ff', '#ffb38a', '#9fe7ff']);
        for (let i = 0; i < 10; i++) {
          const pivot = new THREE.Group();
          pivot.rotation.y = (i / 10) * Math.PI * 2;
          const petal = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), toon(petalC));
          petal.scale.set(1.8, 0.35, 5);
          petal.position.z = 5;
          addOutline(petal, 0.08);
          const tilt = new THREE.Group();
          tilt.add(petal);
          pivot.add(tilt);
          head.add(pivot);
          this.petals.push(tilt);
        }
        const center = new THREE.Mesh(new THREE.SphereGeometry(3, 16, 10), toon('#ffcf4a'));
        center.scale.y = 0.5;
        head.add(center);
        this.root.add(head);
        this.colliders.push({ c: new THREE.Vector3(0, 3, 0), r: 1.6 }, { c: new THREE.Vector3(0, 9, 0), r: 1.5 }, { c: new THREE.Vector3(0, 22, 0), r: 4 });
        radius = 15;
        this.centerY = 18;
        break;
      }
      case 'geode': {
        const shell = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16, 0, Math.PI), toon(C.high, { side: THREE.DoubleSide }));
        shell.position.y = 6;
        shell.rotation.y = Math.PI / 2;
        addOutline(shell, 0.3);
        this.root.add(shell);
        const gc = rng.pick(['#c8a8ff', '#ff9fe0', '#9fe7ff']);
        const gm = this.glowMat(gc, 0.4);
        for (let i = 0; i < 40; i++) {
          const a = rng.range(-Math.PI / 2, Math.PI / 2), e = rng.range(-1.2, 1.2);
          const d = new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a));
          d.x = -Math.abs(d.x);
          const cr = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), gm);
          cr.position.copy(d).multiplyScalar(8.6).add(new THREE.Vector3(0, 6, 0));
          cr.scale.set(0.6, rng.range(1.5, 2.6), 0.6);
          cr.lookAt(new THREE.Vector3(0, 6, 0));
          cr.rotateX(Math.PI / 2);
          this.root.add(cr);
        }
        this.colliders.push({ c: new THREE.Vector3(-8, 6, 0), r: 4 });
        radius = 12;
        this.centerY = 6;
        this.nightTag = { label: 'Glowing', mult: 1.3 };
        break;
      }
      case 'snowfriend': {
        const snow = toon('#ffffff');
        const parts = [[0, 7, 8], [0, 19, 6], [0, 28, 4.5]] as const;
        for (const [x, y, r] of parts) {
          const b = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), snow);
          b.position.set(x, y, 0);
          addOutline(b, 0.25);
          this.root.add(b);
          this.colliders.push({ c: new THREE.Vector3(x, y, 0), r });
        }
        const coal = toon('#2a2140');
        for (const x of [-1.6, 1.6]) {
          const e = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), coal);
          e.position.set(x, 29.2, 4);
          this.root.add(e);
        }
        const nose = new THREE.Mesh(new THREE.ConeGeometry(0.7, 3.5, 10), toon('#ff9a3c'));
        nose.rotation.x = Math.PI / 2;
        nose.position.set(0, 28, 6);
        this.root.add(nose);
        const scarf = new THREE.Mesh(new THREE.TorusGeometry(4.6, 1.1, 8, 24), toon('#ff6f91'));
        scarf.rotation.x = Math.PI / 2;
        scarf.position.y = 24.5;
        this.root.add(scarf);
        const hat = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 4, 16), toon('#6c5ce7'));
        hat.position.y = 33.5;
        this.root.add(hat);
        for (const side of [-1, 1]) {
          const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 9, 6), toon('#8a5f45'));
          arm.position.set(side * 9, 21, 0);
          arm.rotation.z = side * -1.0;
          this.root.add(arm);
        }
        radius = 16;
        this.centerY = 17;
        break;
      }
      case 'haunted': {
        // a crooked little haunted house: tower, pointy roofs, glowing windows, and a pumpkin on the step
        const wall = toon('#6e5f8a');
        const roof = toon('#3b2f52');
        const trimM = toon('#2a2140');
        const win = this.glowMat('#ffcf5a', 0.5);
        const house = new THREE.Group();
        house.rotation.z = 0.04;
        this.root.add(house);
        const body = new THREE.Mesh(rbox(16, 12, 12, 0.6), wall);
        body.position.y = 6;
        addOutline(body, 0.25);
        const top = new THREE.Mesh(new THREE.ConeGeometry(12, 9, 4), roof);
        top.position.y = 16.5;
        top.rotation.y = Math.PI / 4;
        top.scale.set(1, 1, 0.8);
        addOutline(top, 0.25);
        const tower = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.8, 20, 10), wall);
        tower.position.set(7, 10, -3);
        addOutline(tower, 0.2);
        const towerTop = new THREE.Mesh(new THREE.ConeGeometry(4.6, 9, 10), roof);
        towerTop.position.set(7, 24.5, -3);
        towerTop.rotation.z = -0.15;
        addOutline(towerTop, 0.2);
        const chimney = new THREE.Mesh(rbox(2, 6, 2, 0.2), trimM);
        chimney.position.set(-4.5, 18, -2);
        house.add(body, top, tower, towerTop, chimney);
        // windows (front face is +Z)
        for (const [x, y, w, h] of [[-4.5, 8, 3, 3.4], [2, 8, 3, 3.4], [7, 15, 2.2, 3], [7, 7, 2.2, 3]] as const) {
          const m = new THREE.Mesh(rbox(w, h, 0.4, 0.15), win);
          const onTower = x === 7;
          m.position.set(x, y, onTower ? 0.9 : 6.05);
          house.add(m);
          const bar = new THREE.Mesh(rbox(0.3, h, 0.5, 0.05), trimM);
          bar.position.copy(m.position);
          const bar2 = new THREE.Mesh(rbox(w, 0.3, 0.5, 0.05), trimM);
          bar2.position.copy(m.position);
          house.add(bar, bar2);
        }
        const round = new THREE.Mesh(new THREE.CircleGeometry(1.6, 16), win);
        round.position.set(0, 15.5, 4.7);
        round.rotation.x = -0.6;
        house.add(round);
        const door = new THREE.Mesh(rbox(3.4, 5.5, 0.6, 0.4), toon('#8a5f45'));
        door.position.set(-0.8, 2.75, 6.1);
        house.add(door);
        const pumpkin = new THREE.Mesh(new THREE.SphereGeometry(1.1, 12, 10), toon('#ff9a3c'));
        pumpkin.scale.y = 0.8;
        pumpkin.position.set(2.2, 0.9, 7.6);
        const face = new THREE.Mesh(new THREE.CircleGeometry(0.5, 3), this.glowMat('#ffd84a', 0.8));
        face.position.set(2.2, 1.0, 8.7);
        house.add(pumpkin, face);
        this.colliders.push({ c: new THREE.Vector3(-3, 6, 0), r: 7.5 }, { c: new THREE.Vector3(4, 6, 0), r: 7.5 }, { c: new THREE.Vector3(7, 14, -3), r: 4.5 });
        radius = 16;
        this.centerY = 12;
        this.nightTag = { label: 'Haunted glow', mult: 1.4 };
        break;
      }
      case 'giantClam': {
        const shell = toon('#f8c8d8', { side: THREE.DoubleSide });
        const ridge = toon('#ffe4ec');
        const half = (y: number, z: number, tilt: number) => {
          const g = new THREE.Group();
          g.position.set(0, y, z);
          g.rotation.x = tilt;
          const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 26, 12, 0, Math.PI * 2, 0, Math.PI / 2), shell);
          dome.scale.set(17, 6.5, 14);
          g.add(dome);
          // a scalloped rim
          for (let i = 0; i < 26; i++) {
            const a = (i / 26) * Math.PI * 2;
            const lip = new THREE.Mesh(new THREE.SphereGeometry(1.5, 8, 6), ridge);
            lip.scale.y = 0.55;
            lip.position.set(Math.cos(a) * 17, 0, Math.sin(a) * 14);
            g.add(lip);
          }
          this.root.add(g);
        };
        half(6.5, 0, Math.PI); // (the bowl it's sitting in)
        half(7.5, -9, -0.75);
        const pearl = new THREE.Mesh(new THREE.SphereGeometry(5.2, 22, 16), this.glowMat('#fff4f0', 0.45));
        pearl.position.set(0, 8.5, 2);
        addOutline(pearl, 0.25);
        this.root.add(pearl);
        this.colliders.push({ c: new THREE.Vector3(0, 3, 0), r: 13 }, { c: new THREE.Vector3(0, 14, -9), r: 10 });
        radius = 22;
        this.centerY = 8;
        this.nightTag = { label: 'Glowing', mult: 1.3 };
        break;
      }
      case 'sunkenShip': {
        // an old galleon, leaning over on the sand
        const wood = toon('#a87f5f');
        const dark = toon('#7a5a42');
        const sailMat = toon('#f0e8d8', { side: THREE.DoubleSide });
        const ship = new THREE.Group();
        ship.position.y = 4.5;
        ship.rotation.z = 0.2;
        const hull = new THREE.Mesh(new THREE.CylinderGeometry(8, 5, 8, 18, 1), wood);
        hull.scale.set(0.75, 1, 3);
        addOutline(hull, 0.3);
        ship.add(hull);
        const deck = new THREE.Mesh(new THREE.BoxGeometry(11, 0.6, 40), dark);
        deck.position.y = 4;
        ship.add(deck);
        const stern = new THREE.Mesh(new THREE.BoxGeometry(11, 5, 8), wood);
        stern.position.set(0, 6.5, -17);
        addOutline(stern, 0.25);
        ship.add(stern);
        for (const z of [-8, 7]) {
          const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 24, 7), dark);
          mast.position.set(0, 15, z);
          ship.add(mast);
          const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 13, 6), dark);
          yard.rotation.z = Math.PI / 2;
          yard.position.set(0, 21, z);
          ship.add(yard);
          // tattered sails
          const sail = new THREE.Mesh(new THREE.PlaneGeometry(11, 10, 6, 4), sailMat);
          const pos = sail.geometry.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < pos.count; i++) {
            pos.setZ(i, Math.sin(pos.getX(i) * 0.5) * 0.5 + (pos.getY(i) < 0 ? 0.8 : 0));
            if (pos.getY(i) < -4.9) pos.setY(i, pos.getY(i) + Math.sin(pos.getX(i) * 2.3) * 1.6 + 1);
          }
          sail.geometry.computeVertexNormals();
          sail.position.set(0, 15, z + 0.5);
          ship.add(sail);
        }
        const flag = new THREE.Mesh(new THREE.ConeGeometry(1.6, 4, 3), toon('#ff8fa8', { side: THREE.DoubleSide }));
        flag.rotation.z = -Math.PI / 2;
        flag.position.set(2, 26, 7);
        ship.add(flag);
        this.root.add(ship);
        for (const z of [-18, -9, 0, 9, 18]) this.colliders.push({ c: new THREE.Vector3(0.5, 5, z), r: 7 });
        radius = 24;
        this.centerY = 9;
        this.nightTag = null;
        break;
      }
      case 'coralTower': {
        const pinks = ['#ff8fa8', '#ffb08f', '#d88fe0'];
        let y = 0;
        for (let i = 0; i < 7; i++) {
          const r = 14 - i * 1.6;
          const h = 7 + (i % 2) * 2;
          const tier = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r, h, 11), toon(pinks[i % 3]));
          tier.position.y = y + h / 2;
          tier.rotation.y = i * 0.7;
          addOutline(tier, 0.28);
          this.root.add(tier);
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2 + i;
            const knob = new THREE.Mesh(new THREE.SphereGeometry(1.2 + (k % 2) * 0.7, 10, 8), toon(pinks[(i + k) % 3]));
            knob.position.set(Math.cos(a) * r * 0.86, y + h * 0.75, Math.sin(a) * r * 0.86);
            this.root.add(knob);
          }
          y += h * 0.92;
          this.colliders.push({ c: new THREE.Vector3(0, y - h / 2, 0), r: r * 0.88 });
        }
        const star = new THREE.Mesh(new THREE.SphereGeometry(2.6, 14, 10), this.glowMat('#fff0a8', 0.6));
        star.position.y = y + 2;
        this.root.add(star);
        radius = 30;
        this.centerY = y * 0.5;
        this.nightTag = { label: 'Glowing', mult: 1.3 };
        break;
      }
      case 'sandCastle': {
        const sand = toon('#f0d8a0');
        const wet = toon('#d8bc84');
        const walls = new THREE.Mesh(new THREE.BoxGeometry(32, 7, 32), sand);
        walls.position.y = 3.5;
        addOutline(walls, 0.3);
        this.root.add(walls);
        const keep = new THREE.Mesh(new THREE.BoxGeometry(16, 10, 16), sand);
        keep.position.y = 12;
        addOutline(keep, 0.28);
        this.root.add(keep);
        const tower = (x: number, z: number, h: number, r: number, y0 = 0) => {
          const t = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r, h, 14), sand);
          t.position.set(x, y0 + h / 2, z);
          addOutline(t, 0.25);
          this.root.add(t);
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            const notch = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.3, 1.1), wet);
            notch.position.set(x + Math.cos(a) * r * 0.86, y0 + h + 0.5, z + Math.sin(a) * r * 0.86);
            this.root.add(notch);
          }
        };
        for (const [x, z] of [[-16, -16], [16, -16], [-16, 16], [16, 16]]) tower(x, z, 12, 4.5);
        tower(0, 0, 8, 5.5, 17);
        // a door, and the flag on a stick
        const door = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 1, 16, 1, false, 0, Math.PI), toon('#7a5f4f'));
        door.rotation.x = Math.PI / 2;
        door.rotation.z = Math.PI / 2;
        door.position.set(0, 2, 16.1);
        this.root.add(door);
        const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 8, 6), toon('#a87f5f'));
        stick.position.set(0, 29, 0);
        this.root.add(stick);
        const flag = new THREE.Mesh(new THREE.ConeGeometry(1.6, 4.5, 3), toon('#ff7fa8', { side: THREE.DoubleSide }));
        flag.rotation.z = -Math.PI / 2;
        flag.position.set(2.2, 31.5, 0);
        this.root.add(flag);
        for (const [x, z] of [[0, 0], [-12, -12], [12, -12], [-12, 12], [12, 12]]) this.colliders.push({ c: new THREE.Vector3(x, 5, z), r: 10 });
        radius = 30;
        this.centerY = 12;
        this.nightTag = null;
        break;
      }
      case 'sacredGate': {
        const red = toon('#e8574f');
        const dark = toon('#3a3238');
        for (const x of [-11, 11]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.8, 28, 12), red);
          post.position.set(x, 14, 0);
          addOutline(post, 0.25);
          this.root.add(post);
          const foot = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.4, 2.5, 12), dark);
          foot.position.set(x, 1.2, 0);
          this.root.add(foot);
          this.colliders.push({ c: new THREE.Vector3(x, 4, 0), r: 2.5 });
        }
        const low = new THREE.Mesh(new THREE.BoxGeometry(27, 1.6, 1.6), red);
        low.position.y = 22;
        this.root.add(low);
        const beam = new THREE.Mesh(new THREE.BoxGeometry(35, 2.4, 3), red);
        beam.position.y = 27;
        addOutline(beam, 0.2);
        this.root.add(beam);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(38, 1.3, 3.8), dark);
        cap.position.y = 28.8;
        this.root.add(cap);
        const plaque = new THREE.Mesh(new THREE.BoxGeometry(2.6, 5, 0.6), dark);
        plaque.position.y = 24.5;
        this.root.add(plaque);
        for (let i = 0; i < 9; i++) {
          const tuft = new THREE.Mesh(new THREE.SphereGeometry(1.4 + (i % 3) * 0.5, 8, 6), toon('#7fbf6a'));
          tuft.scale.y = 0.5;
          tuft.position.set(-16 + i * 4, 29.5, 0);
          this.root.add(tuft);
        }
        radius = 22;
        this.centerY = 16;
        this.nightTag = null;
        break;
      }
      case 'giantBonsai': {
        const bark = toon('#7a5f4f');
        const base = new THREE.Mesh(new THREE.CylinderGeometry(16, 18, 3, 18), toon('#a8a898'));
        base.position.y = 1.5;
        addOutline(base, 0.28);
        this.root.add(base);
        const curve = new THREE.CatmullRomCurve3([[0, 2, 0], [-3, 12, 1], [4, 22, -1], [-2, 32, 0], [2, 40, 1]].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
        const trunk = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 2.6, 9), bark);
        addOutline(trunk, 0.25);
        this.root.add(trunk);
        const leaves = ['#5f9f5f', '#7fb86a', '#4f8f5f'];
        for (const [x, y, z, sx, sy, sz, arm] of [[2, 42, 1, 14, 6, 12, 0], [-15, 32, 2, 11, 4.5, 9, 1], [15, 25, -2, 12, 5, 10, 1], [-13, 17, 1, 9, 4, 8, 1]] as const) {
          const pad = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), toon(leaves[(y | 0) % 3]));
          pad.scale.set(sx, sy, sz);
          pad.position.set(x, y, z);
          addOutline(pad, 0.1);
          this.root.add(pad);
          if (arm) {
            const b = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.2, Math.abs(x) + 3, 7), bark);
            b.rotation.z = Math.sign(x) * (Math.PI / 2 - 0.25);
            b.position.set(x / 2, y - 2, z / 2);
            this.root.add(b);
          }
        }
        this.colliders.push({ c: new THREE.Vector3(0, 6, 0), r: 5 }, { c: new THREE.Vector3(1, 22, 0), r: 4 });
        radius = 30;
        this.centerY = 22;
        this.nightTag = null;
        break;
      }
      case 'mossPagoda': {
        const wall = toon('#b8a890');
        const roof = toon('#6f9a6a');
        const bell = this.glowMat('#ffd88f', 0.5);
        let y = 0;
        for (let i = 0; i < 5; i++) {
          const w = 18 - i * 2.6;
          const h = 7;
          const room = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), wall);
          room.position.y = y + h / 2;
          addOutline(room, 0.22);
          this.root.add(room);
          const eave = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.45, w * 1.0, 2.4, 4, 1), roof);
          eave.rotation.y = Math.PI / 4;
          eave.position.y = y + h + 1.2;
          addOutline(eave, 0.2);
          this.root.add(eave);
          for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
            const b = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), bell);
            b.position.set(sx * w * 0.68, y + h, sz * w * 0.68);
            this.root.add(b);
          }
          this.colliders.push({ c: new THREE.Vector3(0, y + 3.5, 0), r: w * 0.6 });
          y += h + 2;
        }
        const spire = new THREE.Mesh(new THREE.ConeGeometry(1, 7, 8), toon('#c8a860'));
        spire.position.y = y + 3;
        this.root.add(spire);
        radius = 28;
        this.centerY = y * 0.5;
        this.nightTag = { label: 'Lit up', mult: 1.3 };
        break;
      }
      case 'stoneBridge': {
        const stone = toon('#a8a898');
        const arc = new THREE.Mesh(new THREE.TorusGeometry(20, 2.6, 8, 28, Math.PI), stone);
        arc.scale.y = 0.55;
        arc.position.y = -1;
        addOutline(arc, 0.3);
        this.root.add(arc);
        for (const side of [-1, 1]) {
          for (let i = 0; i <= 8; i++) {
            const a = (i / 8) * Math.PI;
            const postTop = Math.sin(a) * 11 + 1.5;
            const p = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.8, 0.8), toon('#8f8f80'));
            p.position.set(Math.cos(a) * 20, postTop, side * 2);
            this.root.add(p);
          }
        }
        for (let i = 0; i < 14; i++) {
          const a = (i / 13) * Math.PI;
          const tuft = new THREE.Mesh(new THREE.SphereGeometry(1.1 + (i % 3) * 0.3, 8, 6), toon('#7fbf6a'));
          tuft.scale.y = 0.45;
          tuft.position.set(Math.cos(a) * 20, Math.sin(a) * 11 + 0.8, (i % 2 ? 1 : -1) * 1.4);
          this.root.add(tuft);
        }
        for (const [x, y] of [[-17, 3], [17, 3], [-10, 8], [10, 8], [0, 9]]) this.colliders.push({ c: new THREE.Vector3(x, y, 0), r: 3.5 });
        radius = 24;
        this.centerY = 6;
        this.nightTag = null;
        break;
      }
      case 'megaTower': {
        // far taller than anything around it, and it still has power
        const wall = toon('#5c5680');
        const neon = this.glowMat('#ff5fd8', 0.7);
        const neon2 = this.glowMat('#5ff0ff', 0.7);
        const tiers: [number, number, number][] = [[24, 38, 19], [18, 30, 53], [12, 24, 80]];
        for (const [w, h, y] of tiers) {
          const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), wall);
          m.position.y = y;
          addOutline(m, 0.3);
          this.root.add(m);
          for (let k = 0; k < 4; k++) {
            const line = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.5, w + 0.3), k % 2 ? neon : neon2);
            line.position.y = y - h / 2 + (h / 4) * (k + 0.5);
            this.root.add(line);
          }
        }
        // the broken crown, and a mast with a beacon
        const stub = new THREE.Mesh(new THREE.BoxGeometry(7, 7, 7), wall);
        stub.position.set(-1.5, 95, 1);
        stub.rotation.set(0.15, 0.3, 0.2);
        addOutline(stub, 0.25);
        this.root.add(stub);
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.5, 16, 6), toon('#3a3650'));
        mast.position.set(3, 104, -2);
        mast.rotation.z = -0.15;
        this.root.add(mast);
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(1.1, 10, 8), this.glowMat('#ffd84a', 1));
        beacon.position.set(4.2, 112, -2);
        this.root.add(beacon);
        for (let y = 8; y < 90; y += 13) this.colliders.push({ c: new THREE.Vector3(0, y, 0), r: y < 38 ? 15 : y < 68 ? 11 : 8 });
        radius = 48;
        this.centerY = 52;
        this.nightTag = { label: 'Lit up', mult: 1.3 };
        break;
      }
      case 'fallenBot': {
        // the head of an enormous robot, half buried, dreaming
        const steel = toon('#c4ccdc');
        const dark = toon('#3a3650');
        const head = new THREE.Group();
        head.position.y = 9;
        head.rotation.set(-0.2, 0, 0.22);
        const skull = new THREE.Mesh(rbox(26, 20, 22, 3, 2), steel);
        addOutline(skull, 0.4);
        head.add(skull);
        const screen = new THREE.Mesh(rbox(21, 13, 1, 0.8, 2), toon('#191530'));
        screen.position.z = 11;
        head.add(screen);
        // closed, sleepy eyes, and a tiny smile
        const lit = this.glowMat('#5ff0ff', 0.9);
        for (const x of [-5.5, 5.5]) {
          const eye = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.4, 6, 14, Math.PI), lit);
          eye.rotation.z = Math.PI;
          eye.position.set(x, 1.5, 11.6);
          head.add(eye);
        }
        const mouth = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.3, 6, 12, Math.PI), lit);
        mouth.rotation.z = Math.PI;
        mouth.position.set(0, -2.4, 11.6);
        head.add(mouth);
        const line = this.glowMat('#ff5fd8', 0.7);
        const ring = new THREE.Mesh(new THREE.BoxGeometry(26.4, 0.5, 22.4), line);
        ring.position.y = -7.5;
        head.add(ring);
        for (const side of [-1, 1]) {
          const ear = new THREE.Mesh(rbox(3, 8, 8, 0.8, 2), dark);
          ear.position.x = side * 14;
          head.add(ear);
        }
        const aerial = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 11, 6), dark);
        aerial.position.set(6, 14.5, 0);
        aerial.rotation.z = -0.5;
        head.add(aerial);
        const tip = new THREE.Mesh(new THREE.SphereGeometry(1.3, 10, 8), this.glowMat('#ffd84a', 0.9));
        tip.position.set(9, 19, 0);
        head.add(tip);
        this.root.add(head);
        // and one huge hand, reaching out of the ground beside it
        const hand = new THREE.Group();
        hand.position.set(-24, 2, 8);
        hand.rotation.set(0.1, 0.6, 0.2);
        const palm = new THREE.Mesh(rbox(9, 5, 7, 1, 2), steel);
        addOutline(palm, 0.25);
        hand.add(palm);
        for (let i = 0; i < 3; i++) {
          const finger = new THREE.Mesh(rbox(2, 6, 2, 0.5, 2), steel);
          finger.position.set(-3 + i * 3, 4.5, 2);
          finger.rotation.x = -0.25;
          hand.add(finger);
        }
        this.root.add(hand);
        this.colliders.push({ c: new THREE.Vector3(0, 8, 0), r: 13 }, { c: new THREE.Vector3(-24, 3, 8), r: 5 });
        radius = 30;
        this.centerY = 9;
        this.nightTag = { label: 'Dreaming', mult: 1.3 };
        break;
      }
      case 'dataCore': {
        // a big glowing cube, held up by nothing, turning slowly between four pillars
        const dark = toon('#4a4668');
        const cube = new THREE.Group();
        cube.position.y = 22;
        const glass = new THREE.Mesh(new THREE.BoxGeometry(14, 14, 14), this.glowMat('#7f6fff', 0.5));
        addOutline(glass, 0.3);
        cube.add(glass);
        const trace = this.glowMat('#5ff0ff', 1);
        for (const [x, y, w, h] of [[-3, 3, 6, 0.4], [2, -2, 8, 0.4], [-4, -4, 0.4, 5], [4, 3, 0.4, 7], [0, 0, 3, 3]] as const) {
          for (const z of [-7.1, 7.1]) {
            const t = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.1), trace);
            t.position.set(x, y, z);
            cube.add(t);
          }
        }
        this.root.add(cube);
        this.anim.push(cube);
        for (const [x, z] of [[-15, -15], [15, -15], [-15, 15], [15, 15]]) {
          const pillar = new THREE.Mesh(new THREE.BoxGeometry(4, 34, 4), dark);
          pillar.position.set(x, 15, z);
          addOutline(pillar, 0.25);
          this.root.add(pillar);
          const light = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.5, 4.2), this.glowMat('#ff5fd8', 0.8));
          light.position.set(x, 28, z);
          this.root.add(light);
          this.colliders.push({ c: new THREE.Vector3(x, 8, z), r: 4 });
        }
        radius = 28;
        this.centerY = 22;
        this.nightTag = { label: 'Lit up', mult: 1.3 };
        break;
      }
      case 'holoBoard': {
        // a giant sign on legs, still showing its last advert: a pink pixel heart
        const dark = toon('#3a3650');
        for (const x of [-16, 16]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(2.5, 20, 2.5), dark);
          leg.position.set(x, 10, 0);
          addOutline(leg, 0.2);
          this.root.add(leg);
          this.colliders.push({ c: new THREE.Vector3(x, 4, 0), r: 2.5 });
        }
        const frame = new THREE.Mesh(new THREE.BoxGeometry(46, 26, 1.6), dark);
        frame.position.y = 32;
        addOutline(frame, 0.25);
        this.root.add(frame);
        const screen = this.glowMat('#2a2070', 0.7);
        const heart = this.glowMat('#ff6fb0', 1);
        for (const z of [-0.9, 0.9]) {
          const panel = new THREE.Mesh(new THREE.BoxGeometry(43, 23, 0.1), screen);
          panel.position.set(0, 32, z);
          this.root.add(panel);
          const rows = ['.##...##.', '#########', '#########', '.#######.', '..#####..', '...###...', '....#....'];
          rows.forEach((row, r) => [...row].forEach((c, i) => {
            if (c !== '#') return;
            const px = new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.3, 0.1), heart);
            px.position.set((i - 4) * 2.5, 39.5 - r * 2.5, z + Math.sign(z) * 0.08);
            this.root.add(px);
          }));
        }
        radius = 30;
        this.centerY = 30;
        this.nightTag = { label: 'Lit up', mult: 1.3 };
        break;
      }
      case 'volcano': {
        const cone = new THREE.Mesh(new THREE.CylinderGeometry(8, 34, 40, 16, 1, true), rock);
        cone.position.y = 16;
        addOutline(cone, 0.4);
        this.root.add(cone);
        const lava = new THREE.Mesh(new THREE.CircleGeometry(8, 16), toon('#ff6a22', { emissive: '#ff5a10', emissiveIntensity: 1.2 }));
        lava.rotation.x = -Math.PI / 2;
        lava.position.y = 34;
        this.root.add(lava);
        for (let i = 0; i < 4; i++) this.colliders.push({ c: new THREE.Vector3(0, 4 + i * 8, 0), r: 30 - i * 6 });
        const n = 200;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
        this.pVel = new Float32Array(n * 4);
        this.particles = new THREE.Points(g, new THREE.PointsMaterial({ size: 6, map: glowTexture(), color: '#7a6a6a', transparent: true, depthWrite: false, opacity: 0.6 }));
        this.particles.frustumCulled = false;
        this.root.add(this.particles);
        radius = 36;
        break;
      }
    }
    this.radius = radius;
    const floating = kind === 'isles' || kind === 'skyJellies';
    placeOnSurface(this.root, planet, dir, floating ? 0 : 1.5, rng.range(0, 6));
    if (!floating && kind !== 'rainbow') this.reachDown();
  }

  /**
   * The landmark sits at the ground height under its centre, so on a slope its base would hang in the air downhill.
   * Each part that stands on the ground gets a skirt in its own material, flaring down to the lowest ground beneath it.
   */
  private reachDown() {
    const planet = this.planet;
    const root = this.root;
    root.updateMatrix();
    root.updateMatrixWorld(true);
    const toPlanet = root.matrix.clone();
    const toLocal = toPlanet.clone().invert();
    const rootInv = root.matrixWorld.clone().invert();
    const parts: { box: THREE.Box3; mat: THREE.Material }[] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      if (mat.side === THREE.BackSide || mat.transparent) return; // outlines and see-through bits
      const box = new THREE.Box3().setFromObject(m).applyMatrix4(rootInv);
      if (box.min.y < 2 && box.max.y - box.min.y > 0.2) parts.push({ box, mat });
    });
    const p = new THREE.Vector3();
    for (const { box, mat } of parts) {
      const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
      const r = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
      // the lowest ground under this part (root-local height)
      let low = Infinity;
      for (const k of [0, 0.5, 1]) {
        for (let i = 0; i < (k ? 12 : 1); i++) {
          const a = (i / 12) * Math.PI * 2;
          p.set(cx + Math.cos(a) * r * k, 0, cz + Math.sin(a) * r * k).applyMatrix4(toPlanet);
          const d = p.normalize();
          p.copy(d).multiplyScalar(planet.groundRadius(d)).applyMatrix4(toLocal);
          low = Math.min(low, p.y);
        }
      }
      const depth = box.min.y - low + 0.8;
      if (depth < 1.2) continue; // close enough to the ground already
      const top = r * 0.92;
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(top, top + depth * 0.5, depth, 20), mat);
      skirt.position.set(cx, box.min.y + 0.05 - depth / 2, cz);
      skirt.name = 'skirt';
      root.add(skirt);
    }
  }

  private glowMat(color: string, base: number): THREE.MeshToonMaterial {
    const m = new THREE.MeshToonMaterial({ color, emissive: color, emissiveIntensity: base, gradientMap: (toon('#fff') as THREE.MeshToonMaterial).gradientMap });
    m.userData.base = base;
    this.glowMats.push(m);
    return m;
  }

  private makeParticles(n: number, size: number, color: string, opacity: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3).fill(-9999), 3));
    this.pVel = new Float32Array(n * 4);
    this.particles = new THREE.Points(g, new THREE.PointsMaterial({ size, map: glowTexture(), color, transparent: true, depthWrite: false, opacity }));
    this.particles.frustumCulled = false;
    this.root.add(this.particles);
  }

  photographable() { return true; }
  behaviorTag() {
    if (this.erupt > 0) return { label: 'Erupting!', mult: 1.8 };
    if (this.night && this.nightTag) return this.nightTag;
    if (this.kindName === 'bigFlower' && !this.night) return { label: 'Blooming', mult: 1.3 };
    return null;
  }
  worldCenter(out: THREE.Vector3) {
    const y = this.centerY || (this.kindName === 'isles' ? 30 : this.kindName === 'bigtree' ? 28 : this.kindName === 'volcano' ? 20 : this.radius * 0.5);
    return this.root.localToWorld(out.set(0, y, 0));
  }

  update(dt: number, t: number) {
    this.night = this.planet.sunElevation(this.dir) < -0.05;
    for (const m of this.glowMats) {
      const want = (m.userData.base as number) + (this.night ? 0.9 : 0);
      m.emissiveIntensity += (want - m.emissiveIntensity) * Math.min(1, dt * 2);
    }
    this.anim.forEach((o, i) => {
      switch (this.kindName) {
        case 'isles': o.position.y += Math.sin(t * 0.6 + i * 1.7) * 0.01; o.rotation.y += dt * 0.03; break;
        case 'skyJellies': o.position.y = o.userData.y0 + Math.sin(t * 0.5 + i * 1.3) * 2.5; o.rotation.y += dt * 0.1; o.scale.setScalar(1 + Math.sin(t * 1.6 + i) * 0.05); break;
        case 'portal': o.rotation.z -= dt * 0.8; break;
        case 'dataCore': o.rotation.y += dt * 0.25; o.rotation.x = Math.sin(t * 0.3) * 0.2; o.position.y = 22 + Math.sin(t * 0.6) * 1; break;
        case 'fallenStar': o.rotation.y = Math.sin(t * 0.7) * 0.2; o.position.y = 4.5 + Math.sin(t * 1.2) * 0.3; break;
        default: o.rotation.y = Math.sin(t * 0.5 + i) * 0.03;
      }
    });
    for (let i = 0; i < this.sparkles.length; i++) this.sparkles[i].material.opacity = 0.3 + 0.7 * Math.max(0, Math.sin(t * 2.5 + i * 1.7));
    if (this.petals.length) {
      // petals open by day, close up at night
      const open = this.night ? -1.1 : -0.15;
      for (const p of this.petals) p.rotation.x += (open - p.rotation.x) * Math.min(1, dt * 0.8);
    }
    if (!this.particles || !this.pVel) return;
    const volcano = this.kindName === 'volcano';
    const steam = this.kindName === 'hotSprings';
    if (!volcano && !steam) {
      this.nextErupt -= dt;
      if (this.nextErupt <= 0 && this.erupt <= 0) { this.erupt = 5; this.nextErupt = 12 + Math.random() * 10; }
      if (this.erupt > 0) this.erupt -= dt;
    }
    const pos = this.particles.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const v = this.pVel;
    const n = pos.count;
    const emitting = volcano || steam || this.erupt > 0;
    for (let i = 0; i < n; i++) {
      let life = v[i * 4 + 3];
      life -= dt;
      if (life <= 0) {
        if (!emitting || Math.random() > (volcano ? 0.05 : steam ? 0.08 : 0.5)) { arr[i * 3 + 1] = -9999; v[i * 4 + 3] = 0; continue; }
        if (steam) {
          const pool = [[0, 0, 5], [10, 4, 3], [-7, 8, 3]][i % 3];
          arr[i * 3] = pool[0] + (Math.random() - 0.5) * pool[2];
          arr[i * 3 + 1] = 0.8;
          arr[i * 3 + 2] = pool[1] + (Math.random() - 0.5) * pool[2];
          v[i * 4] = (Math.random() - 0.5) * 0.6;
          v[i * 4 + 1] = 1.5 + Math.random();
          v[i * 4 + 2] = (Math.random() - 0.5) * 0.6;
          life = 3 + Math.random() * 2;
        } else {
          const y0 = volcano ? 35 : 5;
          arr[i * 3] = (Math.random() - 0.5) * 2;
          arr[i * 3 + 1] = y0;
          arr[i * 3 + 2] = (Math.random() - 0.5) * 2;
          v[i * 4] = (Math.random() - 0.5) * (volcano ? 3 : 4);
          v[i * 4 + 1] = volcano ? 6 + Math.random() * 4 : 22 + Math.random() * 12;
          v[i * 4 + 2] = (Math.random() - 0.5) * (volcano ? 3 : 4);
          life = volcano ? 8 + Math.random() * 4 : 2 + Math.random();
        }
      }
      v[i * 4 + 3] = life;
      if (!volcano && !steam) v[i * 4 + 1] -= 14 * dt;
      arr[i * 3] += v[i * 4] * dt;
      arr[i * 3 + 1] += v[i * 4 + 1] * dt;
      arr[i * 3 + 2] += v[i * 4 + 2] * dt;
    }
    pos.needsUpdate = true;
  }
}

let swirl: THREE.Texture | null = null;
function swirlTexture(): THREE.Texture {
  if (swirl) return swirl;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(128, 128, 10, 128, 128, 128);
  grd.addColorStop(0, 'rgba(255,255,255,0.95)');
  grd.addColorStop(0.5, 'rgba(180,140,255,0.8)');
  grd.addColorStop(1, 'rgba(110,220,255,0.6)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(255,255,255,0.7)';
  g.lineWidth = 6;
  for (let arm = 0; arm < 4; arm++) {
    g.beginPath();
    for (let k = 0; k < 60; k++) {
      const t = k / 60;
      const a = arm * (Math.PI / 2) + t * Math.PI * 2.5;
      const r = t * 120;
      const x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r;
      if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  swirl = new THREE.CanvasTexture(c);
  swirl.colorSpace = THREE.SRGBColorSpace;
  return swirl;
}
