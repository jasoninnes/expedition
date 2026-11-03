import * as THREE from 'three';
import { Mist } from './mist';
import { Rng } from '../core/rng';
import { toon } from '../core/gfx';
import type { Planet } from './planet';
import { FloraField, floraGlow } from './flora';
import { Creature, makeSpecies, type CreatureContext, type Special, type Species } from './creatures';
import { Landmark, RareFlora, findLand, makeRareFlora, type RareFloraSpecies, type LandmarkKind } from './landmarks';
import type { Subject } from '../game/subject';

const ACTIVE_RADIUS = 380;

/** A little bunch of Snack Berries with a leaf on top (y-up, base at the origin). */
export function berryMesh(): THREE.Group {
  const mesh = new THREE.Group();
  const berry = new THREE.SphereGeometry(0.16, 10, 8);
  const mat = toon('#ff4f7a');
  for (let i = 0; i < 5; i++) {
    const b = new THREE.Mesh(berry, mat);
    b.position.set(Math.cos(i * 1.3) * 0.18, 0.15 + (i === 4 ? 0.18 : 0), Math.sin(i * 1.3) * 0.18);
    mesh.add(b);
  }
  const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), toon('#5fbf5a'));
  leaf.scale.set(1, 0.3, 0.6);
  leaf.position.y = 0.45;
  mesh.add(leaf);
  return mesh;
}

/** Everything living on a planet's surface: decorative flora, creatures, rare plants and landmarks. */
export class PlanetContent {
  readonly flora: FloraField;
  readonly species: Species[];
  readonly creatures: Creature[] = [];
  readonly rareSpecies: RareFloraSpecies;
  readonly rare: RareFlora[] = [];
  readonly landmarks: Landmark[] = [];
  /** Dropped Snack Berries; `alt` > 0 while one is still falling (critters only notice it once it lands). */
  readonly baits: { dir: THREE.Vector3; until: number; mesh: THREE.Object3D; alt: number; vAlt: number }[] = [];
  /** Where activity is centred (player or ship), planet-local. */
  focus = new THREE.Vector3();
  mist: Mist | null = null;
  ctx!: CreatureContext;

  constructor(readonly planet: Planet, rng: Rng, special: Special, tier: number, landmarkKinds: LandmarkKind[], version: number) {
    this.flora = new FloraField(planet, rng.fork('flora'));
    planet.group.add(this.flora.group);

    this.species = makeSpecies(planet, rng.fork('species'), special, tier, version);
    for (const sp of this.species) {
      const r = rng.fork(sp.id);
      for (let g = 0; g < sp.groups; g++) {
        const center = findLand(planet, r, sp.biomes);
        const n = r.int(sp.groupSize[0], sp.groupSize[1]);
        let first: Creature | null = null;
        for (let k = 0; k < n; k++) {
          const off = new THREE.Vector3(r.range(-1, 1), r.range(-1, 1), r.range(-1, 1)).multiplyScalar(12 / planet.R);
          const home = center.clone().add(off).normalize();
          if (sp.gait === 'swim' ? !planet.isLiquidAt(home) : planet.isLiquidAt(home)) continue;
          if (planet.type.districts && this.solidAt(home)) continue;
          const c = new Creature(sp, home, r);
          c.mount(planet.group);
          c.setActive(false);
          this.creatures.push(c);
          first ??= c;
        }
        // some herds bring a little one along
        const babyOk = (sp.behavior === 'grazer' || sp.behavior === 'curious') && sp.special === 'none' && (sp.gait === 'walk' || sp.gait === 'hop');
        if (first && babyOk && r.chance(0.35)) {
          const baby = new Creature(sp, first.home, r, { parent: first });
          baby.mount(planet.group);
          baby.setActive(false);
          this.creatures.push(baby);
        }
      }
    }

    this.rareSpecies = makeRareFlora(planet, rng.fork('rare'), tier);
    const rr = rng.fork('rareplace');
    for (let i = 0; i < 14; i++) {
      const f = new RareFlora(this.rareSpecies, findLand(planet, rr, ['low', 'high', 'beach']));
      f.mount(planet.group);
      this.rare.push(f);
    }

    if (planet.type.haze) this.mist = new Mist(planet.group, planet.type.haze.mist);

    const lr = rng.fork('landmarks');
    landmarkKinds.forEach((kind, i) => {
      const lm = new Landmark(planet, findLand(planet, lr), i, kind, lr, tier);
      planet.group.add(lm.root);
      this.landmarks.push(lm);
      if (planet.type.districts) this.flora.clearAround(lm.dir, lm.radius + 8);
    });
  }

  get subjects(): Subject[] {
    return [...this.creatures, ...this.rare, ...this.landmarks];
  }

  /** Names/IDs of everything collectable on this planet (for the catalog). */
  catalogEntries(): { id: string; name: string; kind: Subject['kind']; hint: string; base: number }[] {
    const seen = new Set<string>();
    const out: { id: string; name: string; kind: Subject['kind']; hint: string; base: number }[] = [];
    for (const s of this.species) out.push({ id: s.id, name: s.name, kind: 'creature', hint: s.hint, base: s.baseValue });
    out.push({ id: this.rareSpecies.id, name: this.rareSpecies.name, kind: 'flora', hint: this.rareSpecies.hint, base: this.rareSpecies.base });
    for (const l of this.landmarks) if (!seen.has(l.id)) { seen.add(l.id); out.push({ id: l.id, name: l.name, kind: 'landmark', hint: l.hint, base: l.base }); }
    return out;
  }

  /** Drop a Snack Berry bunch at `dir`, starting `alt` metres up (it falls to the ground). */
  dropBait(dir: THREE.Vector3, time: number, alt = 0) {
    const mesh = berryMesh();
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    this.planet.group.add(mesh);
    const b = { dir: dir.clone(), until: time + 30, mesh, alt: Math.max(0, alt), vAlt: 0 };
    this.placeBait(b);
    this.baits.push(b);
  }

  private placeBait(b: { dir: THREE.Vector3; mesh: THREE.Object3D; alt: number }) {
    b.mesh.position.copy(b.dir).multiplyScalar(this.planet.groundRadius(b.dir) + b.alt);
  }

  /** What the ship can fly into on a world with buildings: the buildings, and the landmarks standing among them. */
  get obstacles() {
    if (!this.planet.type.districts) return null;
    return (this.obstacleCache ??= {
      cyls: this.flora.buildings,
      spheres: this.landmarks.flatMap((lm) => {
        lm.root.updateMatrix();
        return lm.colliders.map((c) => ({ c: c.c.clone().applyMatrix4(lm.root.matrix), r: c.r }));
      }),
    });
  }
  private obstacleCache: { cyls: FloraField['buildings']; spheres: { c: THREE.Vector3; r: number }[] } | null = null;

  /** Is there a building here? */
  private solidAt(dir: THREE.Vector3): boolean {
    const at = dir.clone().multiplyScalar(this.planet.groundRadius(dir));
    for (const c of this.flora.grid.query(at)) {
      if (c.kind === 'cyl' && !c.off && c.base.distanceTo(at) < c.r + 1) return true;
    }
    return false;
  }

  update(dt: number, ctx: CreatureContext, cameraLocal: THREE.Vector3) {
    if (this.planet.type.districts) ctx.solid = (d) => this.solidAt(d);
    this.ctx = ctx;
    this.flora.cull(cameraLocal);
    // night-time glow for flora
    const night = this.planet.sunElevation(cameraLocal.clone().normalize()) < 0;
    floraGlow.value += ((night ? 0.9 : 0.15) - floraGlow.value) * Math.min(1, dt);
    // expire bait
    for (let i = this.baits.length - 1; i >= 0; i--) {
      const b = this.baits[i];
      const left = b.until - ctx.time;
      if (left < 3) b.mesh.scale.setScalar(Math.max(0.01, left / 3));
      if (left <= 0) { this.planet.group.remove(b.mesh); this.baits.splice(i, 1); continue; }
      if (b.alt > 0) {
        b.vAlt -= 12 * dt;
        b.alt = Math.max(0, b.alt + b.vAlt * dt);
        this.placeBait(b);
      }
    }
    ctx.baits = this.baits.filter((b) => b.alt <= 0);
    const R = this.planet.R;
    const focusDir = this.focus.clone().normalize();
    const nearSurface = this.focus.length() < R * 1.6;
    for (const c of this.creatures) {
      const dist = c.dir.angleTo(focusDir) * R;
      const act = nearSurface && dist < ACTIVE_RADIUS;
      if (act !== c.active) c.setActive(act);
      if (act) c.update(dt, ctx);
    }
    for (const f of this.rare) {
      f.active = nearSurface && f.dir.angleTo(focusDir) * R < 300;
      f.root.visible = this.focus.length() < R * 3;
      if (f.active) f.update(dt, ctx.time);
    }
    for (const l of this.landmarks) l.update(dt, ctx.time);
    this.socialise(dt, ctx);
  }

  private socialTimer = 0;
  /** Now and then, two nearby critters strike up a chat or a game of chase. */
  private socialise(dt: number, ctx: CreatureContext) {
    this.socialTimer -= dt;
    if (this.socialTimer > 0) return;
    this.socialTimer = 1.2;
    const free = this.creatures.filter((c) => c.canSocialise());
    if (free.length < 2) return;
    const a = free[Math.floor(Math.random() * free.length)];
    const R = this.planet.R;
    const b = free.find((c) => c !== a && c.dir.angleTo(a.dir) * R < 8 && (c.species === a.species || Math.random() < 0.5));
    if (!b || Math.random() < 0.4) return;
    const kind = a.species === b.species && Math.random() < 0.55 ? 'chase' : 'chat';
    a.startSocial(b, kind, true, ctx.time);
    b.startSocial(a, kind, false, ctx.time);
  }

  /** Visiting creatures (rare events: migrations, parades) join the planet for a while. */
  addVisitors(list: Creature[]) {
    for (const c of list) { c.mount(this.planet.group); c.setActive(false); this.creatures.push(c); }
  }

  removeVisitors(list: Creature[]) {
    const gone = new Set(list);
    for (const c of list) c.unmount();
    for (let i = this.creatures.length - 1; i >= 0; i--) if (gone.has(this.creatures[i])) this.creatures.splice(i, 1);
  }
}
