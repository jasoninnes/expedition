import * as THREE from 'three';
import { glowTexture, toon, addOutline, rbox } from '../core/gfx';
import { Rng } from '../core/rng';
import { RareEvent, Swarm, inFrame, buildWhale, spaceFactories, UP, type CamInfo, type SpaceArgs } from './events';
import { STAR, BINARY, binarySunAt } from './stars';

/**
 * Rare events out in space: comets, whale pods, a turtle carrying a world… Reported ones float a few kilometres from a planet
 * (and follow it round its orbit), or by the sun, or far away in another star system. Surprises stay where they turned up.
 * None of them ever follows you: to visit one, you have to fly there (and maybe give chase). Importing this module registers them.
 */

const _v = new THREE.Vector3();
const Z = new THREE.Vector3(0, 0, 1);

const glowSprite = (color: string, size: number, opacity = 1) => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  s.scale.setScalar(size);
  return s;
};
const glowBasic = (color: string, opacity: number) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
/** Alpha that fades from 1 at a cone's tip (uv v = 1) to 0 at its wide end: soft comet tails. */
let tailFadeTex: THREE.Texture | null = null;
const tailFade = () => {
  if (tailFadeTex) return tailFadeTex;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 0, 128);
  grd.addColorStop(0, '#fff');
  grd.addColorStop(0.5, '#777');
  grd.addColorStop(1, '#000');
  g.fillStyle = grd;
  g.fillRect(0, 0, 4, 128);
  return (tailFadeTex = new THREE.CanvasTexture(c));
};
const ball = (mat: THREE.Material, sx: number, sy: number, sz: number, x = 0, y = 0, z = 0, outline = 0) => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  if (outline) addOutline(m, outline);
  return m;
};

abstract class SpaceEvent extends RareEvent {
  /** Everything the event shows, positioned at the event's centre each frame. */
  protected g = new THREE.Group();
  protected rng: Rng;
  /** Where it starts, relative to `from`. */
  protected offset: THREE.Vector3;
  /** The point it's measured from: its planet, as it goes round its orbit, if it was reported as near one; or else a fixed spot. */
  private from: THREE.Vector3;
  /** Some events wander: world metres per second. */
  protected drift = new THREE.Vector3();
  protected now: number;

  constructor(...a: SpaceArgs) {
    const [kind, planet, start, end, announced, offset, hooks] = a;
    super(kind, planet, start, end, announced, null, hooks);
    this.offset = offset.clone();
    // (the great comet has an orbit of its own)
    const nearPlanet = announced && !this.info.where && kind !== 'spaceComet';
    this.from = nearPlanet ? planet.group.position : this.info.where ? new THREE.Vector3() : planet.group.position.clone();
    this.now = start;
    this.rng = new Rng(this.uid * 7727);
    hooks.scene.add(this.g);
    this.centre(this.g.position);
  }

  /** The event's centre (world), right now. */
  protected centre(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.from).add(this.offset).addScaledVector(this.drift, this.now - this.start);
  }

  focusWorld(out: THREE.Vector3) { return out.copy(this.g.position); }
  focusLocal(out: THREE.Vector3) { return this.planet.group.worldToLocal(out.copy(this.g.position)); }

  tick(dt: number, t: number, cam: CamInfo) {
    const u = (t - this.start) / (this.end - this.start);
    this.fade = THREE.MathUtils.smoothstep(u, 0, 0.05) * (1 - THREE.MathUtils.smoothstep(u, 0.93, 1));
    this.now = t;
    this.centre(this.g.position);
    const near = this.info.where === 'far' || cam.world.distanceTo(this.g.position) < 30000;
    this.g.visible = this.fade > 0.001 && near;
    // things grow into being (and shrink away again)
    this.g.scale.setScalar(Math.max(0.001, this.fade));
    if (this.g.visible) this.update(dt, t, cam, u);
  }

  /** A sphere of the event (in its own frame), in world space, grown or shrunk along with it. */
  protected solid(from: THREE.Object3D, x: number, y: number, z: number, r: number) {
    return { c: from.localToWorld(new THREE.Vector3(x, y, z)), r: r * this.g.scale.x };
  }
  /** (only once it's properly there: nothing to bump into while it's fading in or out) */
  protected get solidNow() { return this.g.visible && this.fade > 0.3; }

  /** Is a thing at `world` (radius `r`) in the shot: there, in frame, big enough, and in plain view? */
  protected sees(camera: THREE.Camera, cam: CamInfo, world: THREE.Vector3, r: number, minSize = 0.05, margin = 1): boolean {
    if (this.fade < 0.5 || !this.g.visible) return false;
    const fov = (camera as THREE.PerspectiveCamera).fov;
    const size = r / (world.distanceTo(cam.world) * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    if (size < minSize || !inFrame(camera, world, margin)) return false;
    const clear = cam.clearSpace ?? cam.clear;
    return !clear || clear(world);
  }

  /** How many of these things are in the shot. */
  protected count(camera: THREE.Camera, cam: CamInfo, things: THREE.Object3D[], r: number, minSize: number): number {
    return things.filter((o) => this.sees(camera, cam, o.getWorldPosition(new THREE.Vector3()), r * this.g.scale.x, minSize)).length;
  }

  /** Turn the whole event to face (+Z) along its drift. */
  protected faceDrift() {
    if (this.drift.lengthSq() > 1e-6) this.g.quaternion.setFromUnitVectors(Z, _v.copy(this.drift).normalize());
  }

  dispose() {
    super.dispose();
    this.g.removeFromParent();
  }
}

// ---------------------------------------------------------------- the great comet

class GreatComet extends SpaceEvent {
  private tails: THREE.Object3D[] = [];
  /** Radians per second round the sun. */
  private orbit = 0;
  constructor(...a: SpaceArgs) {
    super(...a);
    // it swings round the sun, so there's some chasing to do
    const at = this.centre(new THREE.Vector3());
    this.orbit = (this.rng.range(60, 90) / Math.max(1, Math.hypot(at.x, at.z))) * (this.rng.chance(0.5) ? 1 : -1);
    this.g.add(glowSprite('#bff4ff', 300), glowSprite('#ffffff', 90));
    for (const [len, rad, op] of [[1800, 180, 0.22], [3000, 320, 0.1], [2400, 60, 0.35]] as const) {
      const cone = new THREE.ConeGeometry(rad, len, 18, 1, true).translate(0, -len / 2, 0);
      const mat = glowBasic(len === 2400 ? '#ffffff' : '#9fe7ff', op);
      mat.alphaMap = tailFade();
      const tail = new THREE.Mesh(cone, mat);
      this.g.add(tail);
      this.tails.push(tail);
    }
  }
  protected centre(out: THREE.Vector3) {
    return super.centre(out).applyAxisAngle(UP, (this.orbit ?? 0) * (this.now - this.start));
  }
  protected update() {
    // the tail always streams away from the sun
    _v.copy(this.g.position).normalize().negate();
    for (const t of this.tails) t.quaternion.setFromUnitVectors(UP, _v);
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.sees(camera, cam, this.g.position, 260, 0.03); }
}

// ---------------------------------------------------------------- asteroid drift

class AsteroidDrift extends SpaceEvent {
  private rocks: { m: THREE.Mesh; axis: THREE.Vector3; rate: number }[] = [];
  constructor(...a: SpaceArgs) {
    super(...a);
    const r = this.rng;
    this.drift.set(...r.dir()).multiplyScalar(8);
    // a few lumpy rock shapes, reused
    const shapes = [0, 1, 2, 3].map(() => {
      const geo = new THREE.IcosahedronGeometry(1, 1);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) _v.fromBufferAttribute(p, i).multiplyScalar(r.range(0.75, 1.2)), p.setXYZ(i, _v.x, _v.y, _v.z);
      geo.computeVertexNormals();
      return geo;
    });
    const cols = ['#a89a8c', '#8f8478', '#b8a898', '#9c8f99', '#c4a88a'];
    for (let i = 0; i < 70; i++) {
      const m = new THREE.Mesh(r.pick(shapes), toon(r.pick(cols)));
      const s = r.chance(0.15) ? r.range(35, 60) : r.range(6, 28);
      m.scale.set(s * r.range(0.8, 1.2), s * r.range(0.7, 1), s * r.range(0.8, 1.3));
      m.position.set(r.range(-1, 1) * 500, r.range(-1, 1) * 150, r.range(-1, 1) * 500);
      if (s > 30) addOutline(m, 0.04);
      this.g.add(m);
      this.rocks.push({ m, axis: new THREE.Vector3(...r.dir()), rate: r.range(0.05, 0.4) });
    }
  }
  protected update(dt: number) {
    for (const k of this.rocks) k.m.rotateOnAxis(k.axis, k.rate * dt);
    this.g.rotation.y += dt * 0.01;
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.sees(camera, cam, this.g.position, 500, 0.1); }
  /** (the bigger rocks) */
  solids() { return this.solidNow ? this.rocks.filter((k) => k.m.scale.y > 18).map((k) => ({ c: k.m.getWorldPosition(new THREE.Vector3()), r: k.m.scale.x * this.g.scale.x })) : []; }
}

// ---------------------------------------------------------------- supernova (far away)

class Supernova extends SpaceEvent {
  private core: THREE.Sprite;
  private halo: THREE.Sprite;
  private ring: THREE.Mesh;
  constructor(...a: SpaceArgs) {
    super(...a);
    this.core = glowSprite('#ffffff', 14000);
    this.halo = glowSprite('#9fd8ff', 55000, 0.45);
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 8, 96), glowBasic('#ff9fd8', 0.6));
    // the shell faces back towards the system
    this.ring.quaternion.setFromUnitVectors(Z, _v.copy(this.offset).negate().normalize());
    this.g.add(this.halo, this.core, this.ring);
  }
  protected update(_dt: number, t: number, _c: CamInfo, u: number) {
    this.g.scale.setScalar(1); // far away: brightness does the fading, not size
    // a blinding flash, then a slow, colourful fade as the shell spreads out
    const flash = THREE.MathUtils.smoothstep(u, 0, 0.03) * (1 - THREE.MathUtils.smoothstep(u, 0.08, 0.5) * 0.6);
    const flicker = 0.92 + Math.sin(t * 9) * 0.04 + Math.sin(t * 23) * 0.04;
    (this.core.material as THREE.SpriteMaterial).opacity = flash * flicker * this.fade;
    this.core.scale.setScalar(14000 * (0.6 + flash * 0.7));
    (this.halo.material as THREE.SpriteMaterial).opacity = 0.4 * this.fade * (0.5 + flash * 0.5);
    (this.halo.material as THREE.SpriteMaterial).color.setHSL(0.58 - u * 0.45, 0.8, 0.75);
    this.ring.scale.setScalar(9000 + u * 30000);
    (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.5 * this.fade * THREE.MathUtils.smoothstep(u, 0.04, 0.12);
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.sees(camera, cam, this.g.position, 14000, 0.02, 0.95); }
}

// ---------------------------------------------------------------- star whale pod

class WhalePod extends SpaceEvent {
  private whales: { w: THREE.Group; tail: THREE.Group; fins: THREE.Object3D[]; a: number; h: number; r: number }[] = [];
  private songT = 3;
  private spin = new THREE.Quaternion();
  constructor(...a: SpaceArgs) {
    super(...a);
    const n = this.rng.int(3, 4);
    this.spin.setFromAxisAngle(new THREE.Vector3(1, 0, 0), this.rng.range(-0.3, 0.3));
    // the whole pod swims along as it loops
    this.drift.set(...this.rng.dir()).setY(0).normalize().multiplyScalar(12);
    for (let i = 0; i < n; i++) {
      const { whale, tail, fins } = buildWhale(this.rng);
      // a grown-up or two, and a little one
      whale.scale.setScalar(i === n - 1 ? 4.5 : this.rng.range(6.5, 7.5));
      this.g.add(whale);
      // spread well out round the loop, at different heights and distances from its middle
      this.whales.push({ w: whale, tail, fins, a: i * 0.6 + this.rng.range(-0.08, 0.08), h: this.rng.range(-150, 150), r: 700 + this.rng.range(-150, 180) });
    }
  }
  protected update(dt: number, t: number, cam: CamInfo) {
    for (const k of this.whales) {
      // round and round in a big lazy loop, following one another
      const R = k.r;
      const a = (t - this.start) * 0.035 + k.a;
      const p = new THREE.Vector3(Math.cos(a) * R, k.h + Math.sin(t * 0.3 + k.a * 5) * 20, Math.sin(a) * R).applyQuaternion(this.spin);
      // (facing the way it's really going: round the loop, plus the pod's own travel)
      const next = new THREE.Vector3(Math.cos(a + 0.02) * R, k.h, Math.sin(a + 0.02) * R).applyQuaternion(this.spin).addScaledVector(this.drift, 0.02 / 0.035);
      k.w.position.copy(p);
      k.w.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(next, p, UP));
      k.tail.rotation.x = Math.sin(t * 0.8 + k.a * 4) * 0.3;
      k.fins.forEach((f, i) => (f.rotation.z = (i ? -1 : 1) * Math.sin(t * 0.8 + k.a * 4 + 1) * 0.25));
    }
    this.songT -= dt;
    if (this.songT <= 0) {
      this.songT = 8 + Math.random() * 5;
      const d = cam.world.distanceTo(this.g.position);
      if (d < 3500) this.hooks.sound('whale', 0.3 * (1 - d / 3500));
    }
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.count(camera, cam, this.whales.map((k) => k.w), 110, 0.035) >= 2; }
  /** Each whale's body, front and back (in the whale's own units: it's scaled up a lot). */
  solids() {
    if (!this.solidNow) return [];
    return this.whales.flatMap((k) => ([[0, 0, 6, 9], [0, 0, -9, 7]] as const).map(([x, y, z, r]) => ({ c: k.w.localToWorld(new THREE.Vector3(x, y, z)), r: r * k.w.scale.x * this.g.scale.x })));
  }
}

// ---------------------------------------------------------------- the world turtle

class WorldTurtle extends SpaceEvent {
  private flippers: THREE.Object3D[] = [];
  private head: THREE.Object3D;
  constructor(...a: SpaceArgs) {
    super(...a);
    const r = this.rng;
    this.drift.set(...r.dir()).setY(0).normalize().multiplyScalar(9);
    const turtle = new THREE.Group();
    const skin = toon('#9fd38a');
    // shell, belly and a few plates
    turtle.add(ball(toon('#5f9c6a'), 260, 110, 320, 0, 0, 0, 0.03));
    turtle.add(ball(toon('#e8d8a8'), 240, 60, 300, 0, -40, 0));
    for (const [x, z] of [[0, 0], [-130, 90], [130, 90], [-130, -110], [130, -110], [0, 190], [0, -200]] as const) {
      turtle.add(ball(toon('#4f8a5a'), 70, 30, 70, x, 95 - Math.abs(x) * 0.25 - Math.abs(z) * 0.12, z));
    }
    this.head = new THREE.Group();
    this.head.position.set(0, 10, 330);
    this.head.add(ball(skin, 70, 60, 85, 0, 0, 40, 0.02));
    for (const side of [-1, 1]) {
      this.head.add(ball(toon('#2a2140'), 10, 12, 6, side * 45, 18, 95));
      this.head.add(ball(new THREE.MeshBasicMaterial({ color: '#ffffff' }), 3.5, 3.5, 2, side * 47, 23, 100));
    }
    turtle.add(this.head);
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
      const f = new THREE.Group();
      f.position.set(x * 230, -30, z * 200);
      f.add(ball(skin, 150, 18, 60, x * 120, 0, 0));
      turtle.add(f);
      this.flippers.push(f);
    }
    // the little world on its back
    const world = new THREE.Group();
    world.position.y = 120;
    const soil = new THREE.Mesh(new THREE.CylinderGeometry(210, 180, 40, 40), toon('#a8805a'));
    addOutline(soil, 0.02);
    const grass = new THREE.Mesh(new THREE.CylinderGeometry(212, 212, 6, 40), toon('#79c97a'));
    grass.position.y = 22;
    const lake = new THREE.Mesh(new THREE.CircleGeometry(55, 24), toon('#5fc8f0'));
    lake.rotation.x = -Math.PI / 2;
    lake.position.set(-70, 25.5, 40);
    world.add(soil, grass, lake);
    // a waterfall spilling off the edge
    const fall = new THREE.Mesh(new THREE.PlaneGeometry(30, 160), new THREE.MeshBasicMaterial({ color: '#bfeaff', transparent: true, opacity: 0.6, side: THREE.DoubleSide }));
    fall.position.set(-200, -55, 60);
    fall.rotation.y = Math.PI / 2;
    world.add(fall);
    for (let i = 0; i < 14; i++) {
      const a = r.range(0, Math.PI * 2), d = r.range(60, 190);
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (Math.hypot(x + 70, z - 40) < 70) continue;
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(4, 5, 18, 6), toon('#8a5a3c'));
      trunk.position.y = 9;
      const top = new THREE.Mesh(new THREE.ConeGeometry(16, 40, 8), toon(r.pick(['#4fa860', '#5fb86e', '#3f9a58'])));
      top.position.y = 36;
      tree.add(trunk, top);
      tree.position.set(x, 25, z);
      tree.scale.setScalar(r.range(0.8, 1.3));
      world.add(tree);
    }
    // somebody lives here!
    const house = new THREE.Group();
    const walls = new THREE.Mesh(rbox(34, 26, 30, 3), toon('#fff1dc'));
    walls.position.y = 13;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(30, 22, 4), toon('#ff8fa3'));
    roof.position.y = 37;
    roof.rotation.y = Math.PI / 4;
    const win = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshBasicMaterial({ color: '#ffe27a' }));
    win.position.set(0, 14, 15.2);
    house.add(walls, roof, win);
    house.position.set(80, 25, -40);
    world.add(house);
    const hill = new THREE.Mesh(new THREE.ConeGeometry(70, 70, 10), toon('#6cbf6e'));
    hill.position.set(20, 55, 110);
    world.add(hill);
    turtle.add(world);
    this.g.add(turtle);
  }
  protected update(_dt: number, t: number) {
    this.faceDrift();
    this.flippers.forEach((f, i) => (f.rotation.y = Math.sin(t * 0.5 + (i % 2) * Math.PI) * 0.35));
    this.head.rotation.y = Math.sin(t * 0.2) * 0.25;
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.sees(camera, cam, this.g.position, 380, 0.08); }
  /** Its shell (and the little world on it), and its head. */
  solids() { return this.solidNow ? [this.solid(this.g, 0, 30, 0, 300), this.solid(this.head, 0, 0, 40, 85)] : []; }
}

// ---------------------------------------------------------------- nebula bloom

class Nebula extends SpaceEvent {
  private puffs: THREE.Sprite[] = [];
  private stars = new Swarm(160, 18);
  constructor(...a: SpaceArgs) {
    super(...a);
    const r = this.rng;
    const cols = r.chance(0.5) ? ['#ff8fd8', '#b88aff', '#7fb8ff', '#ffb3c7'] : ['#7ff0d8', '#8fb8ff', '#d89fff', '#9fffcf'];
    for (let i = 0; i < 36; i++) {
      const s = glowSprite(r.pick(cols), r.range(400, 1100), r.range(0.2, 0.42));
      s.position.set(r.range(-1, 1) * 900, r.range(-1, 1) * 350, r.range(-1, 1) * 900);
      s.userData.op = (s.material as THREE.SpriteMaterial).opacity;
      this.puffs.push(s);
      this.g.add(s);
    }
    for (let i = 0; i < this.stars.n; i++) {
      this.stars.pos.set([r.range(-1, 1) * 800, r.range(-1, 1) * 300, r.range(-1, 1) * 800], i * 3);
      this.stars.data[i * 4] = r.range(0, 10);
    }
    this.g.add(this.stars.points);
  }
  protected update(dt: number, t: number) {
    this.g.rotation.y += dt * 0.012;
    this.puffs.forEach((p, i) => ((p.material as THREE.SpriteMaterial).opacity = p.userData.op * (0.8 + Math.sin(t * 0.4 + i) * 0.2)));
    const c = new THREE.Color('#ffffff');
    for (let i = 0; i < this.stars.n; i++) this.stars.setColor(i, c, 0.4 + 0.6 * Math.max(0, Math.sin(t * 2 + this.stars.data[i * 4])));
    this.stars.flush();
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.sees(camera, cam, this.g.position, 1000, 0.15); }
}

// ---------------------------------------------------------------- solar flare (by the sun)

class SolarFlare extends SpaceEvent {
  private arc = new THREE.Group();
  private sparks = new Swarm(160, 90);
  private curve: THREE.QuadraticBezierCurve3;
  constructor(...a: SpaceArgs) {
    super(...a);
    // stand the loop up on the sun's surface
    this.g.quaternion.setFromUnitVectors(UP, _v.copy(this.offset).normalize());
    this.curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-1000, -100, 0), new THREE.Vector3(0, 2700, 0), new THREE.Vector3(1000, -100, 0));
    for (const [r, c, op] of [[110, '#fff2a8', 0.95], [240, '#ff9a3c', 0.45], [450, '#ff5a1f', 0.16]] as const) {
      this.arc.add(new THREE.Mesh(new THREE.TubeGeometry(this.curve, 48, r, 10), glowBasic(c, op)));
    }
    this.g.add(this.arc, this.sparks.points);
    for (let i = 0; i < this.sparks.n; i++) {
      this.sparks.data[i * 4] = Math.random();
      this.sparks.setColor(i, new THREE.Color(i % 3 ? '#ffb347' : '#fff2a8'));
    }
  }
  protected update(_dt: number, t: number) {
    // it leaps up, sags back and leaps again
    const k = 0.55 + 0.45 * Math.sin((t - this.start) * 0.18);
    this.arc.scale.set(1, k, 1);
    for (let i = 0; i < this.sparks.n; i++) {
      const u = (this.sparks.data[i * 4] + t * 0.05) % 1;
      const p = this.curve.getPoint(u);
      this.sparks.pos.set([p.x + Math.sin(i * 7 + t) * 90, p.y * k + Math.cos(i * 3 + t) * 90, Math.sin(i * 11) * 140], i * 3);
    }
    this.sparks.flush();
  }
  /** The top of the loop. */
  private apex() { return this.arc.localToWorld(new THREE.Vector3(0, 1300, 0)); }
  focusWorld(out: THREE.Vector3) { return out.copy(this.apex()); }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.sees(camera, cam, this.apex(), 1100, 0.05); }
}

// ---------------------------------------------------------------- star jellies

class StarJellies extends SpaceEvent {
  private jellies: { j: THREE.Group; bell: THREE.Mesh; tent: THREE.Object3D[]; ph: number; base: THREE.Vector3 }[] = [];
  constructor(...a: SpaceArgs) {
    super(...a);
    const r = this.rng;
    this.drift.set(...r.dir()).multiplyScalar(4);
    const bellGeo = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    for (let i = 0; i < 12; i++) {
      const c = r.pick(['#ff9fe0', '#9fd8ff', '#c8a8ff', '#9fffd8']);
      const j = new THREE.Group();
      const bell = new THREE.Mesh(bellGeo, toon(c, { emissive: c, emissiveIntensity: 0.6, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
      bell.scale.setScalar(1);
      j.add(bell, glowSprite(c, 2.6, 0.7));
      const tent: THREE.Object3D[] = [];
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const t = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.02, 2.6, 4).translate(0, -1.3, 0), glowBasic(c, 0.55));
        t.position.set(Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6);
        j.add(t);
        tent.push(t);
      }
      j.scale.setScalar(r.range(22, 42));
      const base = new THREE.Vector3(r.range(-1, 1) * 420, r.range(-1, 1) * 160, r.range(-1, 1) * 420);
      j.position.copy(base);
      this.g.add(j);
      this.jellies.push({ j, bell, tent, ph: r.range(0, 6), base });
    }
  }
  protected update(_dt: number, t: number) {
    for (const k of this.jellies) {
      const pulse = Math.sin(t * 1.6 + k.ph);
      k.bell.scale.set(1 + pulse * 0.12, 1 - pulse * 0.15, 1 + pulse * 0.12);
      k.tent.forEach((tt, i) => (tt.rotation.z = Math.sin(t * 1.3 + k.ph + i) * 0.25));
      // a slow upward drift with each push of the bell
      k.j.position.set(k.base.x + Math.sin(t * 0.2 + k.ph) * 20, k.base.y + ((t - this.start) * 3 + k.ph * 20) % 320 - 160, k.base.z);
    }
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.count(camera, cam, this.jellies.map((k) => k.j), 35, 0.025) >= 3; }
}

// ---------------------------------------------------------------- ghost ship

class GhostShip extends SpaceEvent {
  private ship = new THREE.Group();
  private sails: THREE.Mesh[] = [];
  constructor(...a: SpaceArgs) {
    super(...a);
    this.drift.set(...this.rng.dir()).setY(0).normalize().multiplyScalar(8);
    const ghost = toon('#9ff0e0', { emissive: '#3fbfa8', emissiveIntensity: 0.35, transparent: true, opacity: 0.8 });
    const dark = toon('#5f8f88', { emissive: '#1f5f58', emissiveIntensity: 0.3, transparent: true, opacity: 0.85 });
    const hull = new THREE.Mesh(rbox(50, 30, 170, 14), ghost);
    const stern = new THREE.Mesh(rbox(50, 28, 40, 8), dark);
    stern.position.set(0, 26, -65);
    const bow = new THREE.Mesh(new THREE.ConeGeometry(24, 50, 8).rotateX(Math.PI / 2), ghost);
    bow.position.set(0, 4, 104);
    this.ship.add(hull, stern, bow);
    for (const [z, h] of [[35, 150], [-25, 125]] as const) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 3.5, h, 6), dark);
      mast.position.set(0, h / 2, z);
      this.ship.add(mast);
      for (const [y, w] of [[h * 0.45, 100], [h * 0.8, 70]] as const) {
        const sail = new THREE.Mesh(new THREE.PlaneGeometry(w, h * 0.32, 8, 1), glowBasic('#c8fff0', 0.32));
        sail.position.set(0, y, z + 3);
        // a gentle billow
        const p = sail.geometry.attributes.position;
        for (let i = 0; i < p.count; i++) p.setZ(i, Math.cos((p.getX(i) / w) * Math.PI) * 10);
        this.ship.add(sail);
        this.sails.push(sail);
      }
    }
    const lantern = glowSprite('#ffe27a', 40, 0.9);
    lantern.position.set(0, 50, -85);
    this.ship.add(lantern);
    for (let i = 0; i < 5; i++) {
      const port = new THREE.Mesh(new THREE.CircleGeometry(3.5, 12), new THREE.MeshBasicMaterial({ color: '#ffe9a8' }));
      port.position.set(25.5, 4, -50 + i * 25);
      port.rotation.y = Math.PI / 2;
      this.ship.add(port);
      const p2 = port.clone();
      p2.position.x = -25.5;
      p2.rotation.y = -Math.PI / 2;
      this.ship.add(p2);
    }
    this.g.add(this.ship);
  }
  protected update(_dt: number, t: number) {
    this.faceDrift();
    this.ship.rotation.z = Math.sin(t * 0.3) * 0.06;
    this.ship.position.y = Math.sin(t * 0.25) * 12;
    this.sails.forEach((s, i) => ((s.material as THREE.MeshBasicMaterial).opacity = 0.26 + Math.sin(t * 0.7 + i) * 0.08));
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.sees(camera, cam, this.g.position, 110, 0.05); }
  /** The hull, bow to stern. (Sails and rigging you can sail right through: it's a ghost ship.) */
  solids() { return this.solidNow ? [-65, -20, 25, 70, 105].map((z) => this.solid(this.ship, 0, 4, z, 34)) : []; }
}

// ---------------------------------------------------------------- rogue planet

class RoguePlanet extends SpaceEvent {
  private world: THREE.Mesh;
  constructor(...a: SpaceArgs) {
    super(...a);
    const r = this.rng;
    this.drift.set(...r.dir()).multiplyScalar(6);
    const R = 260;
    this.world = new THREE.Mesh(new THREE.IcosahedronGeometry(R, 4), toon('#3f4373'));
    addOutline(this.world, 0.01);
    // icy patches and glowing cracks
    for (let i = 0; i < 26; i++) {
      const d = new THREE.Vector3(...r.dir());
      const crack = i % 3 !== 0;
      const m = new THREE.Mesh(new THREE.CircleGeometry(crack ? r.range(6, 14) : r.range(30, 60), 10), crack ? new THREE.MeshBasicMaterial({ color: '#7ff6ff' }) : toon('#c8d8ff'));
      if (crack) m.scale.set(r.range(3, 7), 1, 1);
      m.position.copy(d).multiplyScalar(R * 1.004);
      m.lookAt(d.multiplyScalar(R * 2));
      m.rotateZ(r.range(0, Math.PI));
      this.world.add(m);
    }
    this.g.add(this.world, glowSprite('#7fd8ff', R * 3, 0.18));
  }
  protected update(dt: number) {
    this.world.rotation.y += dt * 0.02;
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.sees(camera, cam, this.g.position, 260, 0.1); }
  solids() { return this.solidNow ? [this.solid(this.g, 0, 0, 0, 260)] : []; }
}

// ---------------------------------------------------------------- wormhole

class Wormhole extends SpaceEvent {
  private disc = new THREE.Group();
  private rings: { m: THREE.Mesh; rate: number }[] = [];
  private swirl = new Swarm(260, 16);
  constructor(...a: SpaceArgs) {
    super(...a);
    const r = this.rng;
    this.disc.quaternion.setFromUnitVectors(Z, new THREE.Vector3(...r.dir()));
    const cols = ['#b88aff', '#7fb8ff', '#ff8fd8', '#9fffef', '#d8b8ff', '#ffffff'];
    cols.forEach((c, i) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(90 + i * 45, 6 + (5 - i) * 2, 8, 64), glowBasic(c, 0.45));
      m.rotation.set(r.range(-0.15, 0.15), r.range(-0.15, 0.15), 0);
      this.disc.add(m);
      this.rings.push({ m, rate: (i % 2 ? -1 : 1) * r.range(0.3, 0.8) });
    });
    const core = new THREE.Mesh(new THREE.CircleGeometry(85, 40), new THREE.MeshBasicMaterial({ color: '#1a1030', side: THREE.DoubleSide }));
    this.disc.add(core, glowSprite('#b88aff', 520, 0.55), glowSprite('#ffffff', 120, 0.6));
    for (let i = 0; i < this.swirl.n; i++) {
      this.swirl.data[i * 4] = Math.random();
      this.swirl.data[i * 4 + 1] = Math.random() * Math.PI * 2;
      this.swirl.setColor(i, new THREE.Color(r.pick(cols)));
    }
    this.disc.add(this.swirl.points);
    this.g.add(this.disc);
  }
  protected update(dt: number, t: number) {
    for (const k of this.rings) k.m.rotateZ(k.rate * dt);
    // sparks spiralling in towards the middle
    for (let i = 0; i < this.swirl.n; i++) {
      const u = (this.swirl.data[i * 4] + t * 0.08) % 1;
      const rad = 340 * (1 - u) + 60;
      const a = this.swirl.data[i * 4 + 1] + u * 9;
      this.swirl.pos.set([Math.cos(a) * rad, Math.sin(a) * rad, (1 - u) * 40 * Math.sin(i)], i * 3);
    }
    this.swirl.flush();
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.sees(camera, cam, this.g.position, 320, 0.06); }
}

// ---------------------------------------------------------------- star mantas

class Mantas extends SpaceEvent {
  private mantas: { m: THREE.Group; wings: THREE.Object3D[]; a: number; h: number }[] = [];
  constructor(...a: SpaceArgs) {
    super(...a);
    const r = this.rng;
    const c = r.pick(['#8a7fff', '#5fb8e8', '#ff8fc8']);
    const body = toon(c, { emissive: c, emissiveIntensity: 0.25 });
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, -0.6);
    wingShape.quadraticCurveTo(1.2, -0.2, 2.2, 0.15);
    wingShape.quadraticCurveTo(1.0, 0.5, 0, 0.8);
    wingShape.closePath();
    const wingGeo = new THREE.ShapeGeometry(wingShape, 8).rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Group();
      m.add(ball(body, 0.7, 0.25, 1.1));
      const wings: THREE.Object3D[] = [];
      for (const side of [-1, 1]) {
        const w = new THREE.Group();
        const mesh = new THREE.Mesh(wingGeo, toon(c, { emissive: c, emissiveIntensity: 0.25, side: THREE.DoubleSide }));
        mesh.scale.set(side, 1, 1);
        w.add(mesh);
        const tip = glowSprite('#ffffff', 0.6, 0.8);
        tip.position.set(side * 2.1, 0, 0.15);
        w.add(tip);
        m.add(w);
        wings.push(w);
      }
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.06, 1.6, 4).rotateX(Math.PI / 2), body);
      tail.position.z = -1.6;
      m.add(tail);
      m.scale.setScalar(r.range(16, 24));
      this.g.add(m);
      this.mantas.push({ m, wings, a: i * 0.16 + r.range(-0.03, 0.03), h: r.range(-50, 50) });
    }
  }
  protected update(_dt: number, t: number) {
    const R = 420;
    for (const k of this.mantas) {
      const a = (t - this.start) * 0.05 + k.a;
      const p = new THREE.Vector3(Math.cos(a) * R, k.h + Math.sin(t * 0.5 + k.a * 9) * 25, Math.sin(a) * R);
      const next = new THREE.Vector3(Math.cos(a + 0.02) * R, p.y, Math.sin(a + 0.02) * R);
      k.m.position.copy(p);
      k.m.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(next, p, UP));
      const flap = Math.sin(t * 1.4 + k.a * 20) * 0.35;
      k.wings[0].rotation.z = flap;
      k.wings[1].rotation.z = -flap;
    }
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.count(camera, cam, this.mantas.map((k) => k.m), 40, 0.025) >= 3; }
}

// ---------------------------------------------------------------- crystal drift

class Crystals extends SpaceEvent {
  private gems: { m: THREE.Mesh; axis: THREE.Vector3; rate: number }[] = [];
  private glints: THREE.Sprite[] = [];
  constructor(...a: SpaceArgs) {
    super(...a);
    const r = this.rng;
    this.drift.set(...r.dir()).multiplyScalar(5);
    const geo = new THREE.OctahedronGeometry(1, 0);
    for (let i = 0; i < 26; i++) {
      const c = r.pick(['#9fe7ff', '#c4b0ff', '#ffb3e6', '#b8fff0', '#fff1a8']);
      const m = new THREE.Mesh(geo, toon(c, { emissive: c, emissiveIntensity: 0.35, transparent: true, opacity: 0.85 }));
      const s = r.chance(0.2) ? r.range(45, 70) : r.range(12, 35);
      m.scale.set(s, s * r.range(1.8, 3), s);
      m.position.set(r.range(-1, 1) * 450, r.range(-1, 1) * 160, r.range(-1, 1) * 450);
      m.rotation.set(r.range(0, 3), r.range(0, 3), r.range(0, 3));
      addOutline(m, 0.04);
      this.g.add(m);
      this.gems.push({ m, axis: new THREE.Vector3(...r.dir()), rate: r.range(0.05, 0.25) });
      if (i % 2 === 0) {
        const gl = glowSprite('#ffffff', s * 1.5, 0);
        gl.position.copy(m.position);
        this.g.add(gl);
        this.glints.push(gl);
      }
    }
  }
  protected update(dt: number, t: number) {
    for (const k of this.gems) k.m.rotateOnAxis(k.axis, k.rate * dt);
    this.glints.forEach((gl, i) => ((gl.material as THREE.SpriteMaterial).opacity = Math.max(0, Math.sin(t * 1.3 + i * 2.1)) ** 6));
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.sees(camera, cam, this.g.position, 450, 0.1); }
  /** (the bigger crystals) */
  solids() { return this.solidNow ? this.gems.filter((k) => k.m.scale.x > 25).map((k) => ({ c: k.m.getWorldPosition(new THREE.Vector3()), r: k.m.scale.x * 1.6 * this.g.scale.x })) : []; }
}

// ---------------------------------------------------------------- lantern drift

class Lanterns extends SpaceEvent {
  private s = new Swarm(500, 26);
  constructor(...a: SpaceArgs) {
    super(...a);
    // the column rises straight up from the planet
    this.g.quaternion.setFromUnitVectors(UP, _v.copy(this.offset).normalize());
    const cols = ['#ffb36b', '#ffd27a', '#ff9a5c', '#ffe9a8'].map((c) => new THREE.Color(c));
    for (let i = 0; i < this.s.n; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * 300;
      this.s.data.set([Math.cos(a) * d, Math.random() * 900, Math.sin(a) * d, Math.random() * 10], i * 4);
      this.s.setColor(i, cols[i % cols.length]);
    }
    // and a warm haze over the whole column
    const haze = glowSprite('#ffb36b', 1100, 0.22);
    haze.position.y = 150;
    this.g.add(this.s.points, haze);
  }
  protected update(_dt: number, t: number) {
    const s = this.s, d = s.data;
    for (let i = 0; i < s.n; i++) {
      const o = i * 4;
      // each one rises gently and sways, and the column keeps on coming
      const y = (d[o + 1] + (t - this.start) * (2 + (i % 5) * 0.4)) % 900;
      s.pos.set([d[o] + Math.sin(t * 0.4 + d[o + 3]) * 12, y - 300, d[o + 2] + Math.cos(t * 0.35 + d[o + 3]) * 12], i * 3);
    }
    s.flush();
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.sees(camera, cam, this.g.position, 400, 0.1); }
}

// ---------------------------------------------------------------- friendly probe

class Probe extends SpaceEvent {
  private probe = new THREE.Group();
  private light: THREE.Sprite;
  private halo: THREE.Sprite;
  private beepT = 2;
  constructor(...a: SpaceArgs) {
    super(...a);
    this.drift.set(...this.rng.dir()).multiplyScalar(12);
    const gold = toon('#ffd27a');
    const body = ball(gold, 2.4, 2.4, 2.4, 0, 0, 0, 0.06);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(3, 16, 8, 0, Math.PI * 2, 0, Math.PI / 3), toon('#ffffff', { side: THREE.DoubleSide }));
    dish.position.y = 2.2;
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4, 6), toon('#3b3f6b'));
    ant.position.y = 4;
    const panelMat = toon('#5f7fe8', { emissive: '#2f4fb8', emissiveIntensity: 0.3 });
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 3, 6).rotateZ(Math.PI / 2), toon('#9aa3c7'));
      arm.position.x = sx * 3.5;
      const panel = new THREE.Mesh(rbox(6, 0.25, 3, 0.1), panelMat);
      panel.position.x = sx * 7.5;
      this.probe.add(arm, panel);
    }
    // two big friendly eyes
    for (const sx of [-1, 1]) this.probe.add(ball(toon('#2a2140'), 0.45, 0.6, 0.3, sx * 0.8, 0.3, 2.25));
    this.light = glowSprite('#ff6f91', 2.5);
    this.light.position.y = 6.2;
    this.probe.add(body, dish, ant, this.light);
    this.probe.scale.setScalar(1.6);
    // tiny, so it wears a soft glow that shows from a long way off (and fades as you close in, to let you see it)
    this.halo = glowSprite('#ffd27a', 220, 0.7);
    this.g.add(this.probe, this.halo);
  }
  protected update(dt: number, t: number, cam: CamInfo) {
    // it goes its own way, but always turns to watch you go by
    const d = this.g.position.distanceTo(cam.world);
    (this.halo.material as THREE.SpriteMaterial).opacity = 0.7 * THREE.MathUtils.smoothstep(d, 80, 450);
    this.probe.lookAt(cam.world);
    this.probe.position.y = Math.sin(t * 1.2) * 1.2;
    this.light.visible = Math.sin(t * 5) > 0;
    this.beepT -= dt;
    if (this.beepT <= 0) {
      this.beepT = 6 + Math.random() * 4;
      if (d < 250) this.hooks.sound('chime', 0.8);
    }
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.sees(camera, cam, this.g.position, 8, 0.04); }
}

// ---------------------------------------------------------------- star dandelions

class Dandelions extends SpaceEvent {
  private puffs: { p: THREE.Group; axis: THREE.Vector3; base: THREE.Vector3; ph: number }[] = [];
  constructor(...a: SpaceArgs) {
    super(...a);
    const r = this.rng;
    this.drift.set(...r.dir()).multiplyScalar(4);
    // one puff's seeds: thin rays with a glowing tip each, reused for every puff
    const rays: number[] = [];
    const tips: number[] = [];
    for (let i = 0; i < 48; i++) {
      const d = new THREE.Vector3(...r.dir());
      const len = r.range(0.8, 1);
      rays.push(0, 0, 0, d.x * len, d.y * len, d.z * len);
      tips.push(d.x * len, d.y * len, d.z * len);
    }
    const rayGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(rays, 3));
    const tipGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(tips, 3));
    const rayMat = new THREE.LineBasicMaterial({ color: '#fffbe8', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    // (point sizes are in world metres: the puff's scale doesn't change them)
    const tipMat = new THREE.PointsMaterial({ size: 5, map: glowTexture(), color: '#fff2b0', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    for (let i = 0; i < 30; i++) {
      const p = new THREE.Group();
      p.add(new THREE.LineSegments(rayGeo, rayMat), new THREE.Points(tipGeo, tipMat), glowSprite('#fff6c8', 0.7, 0.9));
      p.scale.setScalar(r.range(18, 30));
      const base = new THREE.Vector3(r.range(-1, 1) * 420, r.range(-1, 1) * 160, r.range(-1, 1) * 420);
      p.position.copy(base);
      this.g.add(p);
      this.puffs.push({ p, axis: new THREE.Vector3(...r.dir()), base, ph: r.range(0, 6) });
    }
  }
  protected update(dt: number, t: number) {
    for (const k of this.puffs) {
      k.p.rotateOnAxis(k.axis, dt * 0.15);
      k.p.position.set(k.base.x + Math.sin(t * 0.3 + k.ph) * 15, k.base.y + Math.sin(t * 0.4 + k.ph * 2) * 10, k.base.z + Math.cos(t * 0.25 + k.ph) * 15);
    }
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.count(camera, cam, this.puffs.map((k) => k.p), 25, 0.02) >= 3; }
}

// ---------------------------------------------------------------- twin eclipse (binary suns)

class TwinEclipse extends SpaceEvent {
  private moon: THREE.Mesh;
  private corona: THREE.Sprite;
  private flare: THREE.Sprite;
  private sunNow = new THREE.Vector3();
  constructor(...a: SpaceArgs) {
    super(...a);
    this.offset.set(0, 0, 0);
    const size = BINARY[0].size;
    this.moon = new THREE.Mesh(new THREE.CircleGeometry(size * 0.98, 48), new THREE.MeshBasicMaterial({ color: '#07050f', side: THREE.DoubleSide, fog: false }));
    this.corona = glowSprite('#ffe2a0', size * 5, 0);
    this.flare = glowSprite('#ffffff', size * 3, 0);
    this.g.add(this.corona, this.moon, this.flare);
  }
  protected update(_dt: number, t: number, cam: CamInfo) {
    binarySunAt(0, t, this.sunNow);
    const toCam = _v.copy(cam.world).sub(this.sunNow).normalize();
    // it crosses the sun's face once a minute, always between it and you, wherever you are
    const across = Math.sin(((t - this.start) * Math.PI * 2) / 60) * BINARY[0].size * 2.4;
    const side = new THREE.Vector3().crossVectors(toCam, UP).normalize();
    this.moon.position.copy(this.sunNow).addScaledVector(toCam, BINARY[0].size + 40).addScaledVector(side, across);
    this.moon.lookAt(cam.world);
    const covered = 1 - THREE.MathUtils.smoothstep(Math.abs(across), 0, BINARY[0].size * 1.4);
    this.corona.position.copy(this.sunNow);
    this.flare.position.copy(this.moon.position).addScaledVector(side, -BINARY[0].size * Math.sign(across || 1));
    (this.corona.material as THREE.SpriteMaterial).opacity = 0.25 + covered * 0.75;
    (this.flare.material as THREE.SpriteMaterial).opacity = covered > 0.2 && covered < 0.8 ? 0.9 : 0;
  }
  focusWorld(out: THREE.Vector3) { return out.copy(this.sunNow); }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.sees(camera, cam, this.sunNow, BINARY[0].size * 2, 0.03); }
}

// ---------------------------------------------------------------- flare ribbons (red dwarf)

class FlareRibbons extends SpaceEvent {
  private ribbons: { g: THREE.Group; ph: number; rate: number }[] = [];
  constructor(...a: SpaceArgs) {
    super(...a);
    this.offset.set(0, 0, 0);
    const R = STAR.radius, r = this.rng;
    const count = 18;
    for (let i = 0; i < count; i++) {
      const g = new THREE.Group();
      // low, wide loops of fire, like a great burning flower
      const reach = r.range(420, 820);
      const height = r.range(520, 1250);
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-reach, -90, 0), new THREE.Vector3(-reach * 0.75, height * 0.75, 0), new THREE.Vector3(0, height, reach * 0.12), new THREE.Vector3(reach * 0.75, height * 0.75, 0), new THREE.Vector3(reach, -90, 0),
      ]);
      for (const [w, c, op] of [[r.range(22, 40), '#ffe9c0', 0.8], [85, '#ff8a4a', 0.28], [190, '#ff3a5a', 0.1]] as const) {
        g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, w, 8), glowBasic(c, op)));
      }
      // spread evenly over the whole star (a golden spiral), each turned its own way
      const y = 1 - ((i + 0.5) / count) * 2;
      const a = i * 2.39996;
      const d = new THREE.Vector3(Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y));
      g.quaternion.setFromUnitVectors(UP, d);
      g.rotateY(r.range(0, Math.PI));
      g.position.copy(d).multiplyScalar(R * 0.97);
      this.g.add(g);
      this.ribbons.push({ g, ph: r.range(0, 6), rate: r.range(0.14, 0.28) });
    }
  }
  protected update(_dt: number, t: number) {
    for (const k of this.ribbons) k.g.scale.set(1, 0.7 + 0.3 * Math.sin((t - this.start) * k.rate + k.ph), 1);
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.sees(camera, cam, this.g.position, 3200, 0.06); }
}

// ---------------------------------------------------------------- star nursery (nebula)

class StarNursery extends SpaceEvent {
  private babies: { s: THREE.Sprite; ph: number; rate: number; size: number }[] = [];
  constructor(...a: SpaceArgs) {
    super(...a);
    const r = this.rng;
    for (let i = 0; i < 22; i++) {
      const s = glowSprite(r.pick(['#ff7ac8', '#b06fff', '#6f9fff', '#ff9a8a']), r.range(300, 760), r.range(0.05, 0.12));
      s.position.set(r.range(-1, 1) * 480, r.range(-1, 1) * 240, r.range(-1, 1) * 480);
      this.g.add(s);
    }
    for (let i = 0; i < 40; i++) {
      const size = r.range(36, 95);
      const s = glowSprite(r.pick(['#ffffff', '#fff1a8', '#bfe8ff']), size, 0);
      s.position.set(r.range(-1, 1) * 420, r.range(-1, 1) * 200, r.range(-1, 1) * 420);
      this.g.add(s);
      this.babies.push({ s, ph: r.range(0, 1), rate: r.range(0.04, 0.12), size });
    }
  }
  protected update(_dt: number, t: number) {
    // each one blinks on, burns bright for a while, and settles down to a twinkle
    for (const b of this.babies) {
      const u = (t * b.rate + b.ph) % 1;
      const on = THREE.MathUtils.smoothstep(u, 0, 0.1) * (1 - THREE.MathUtils.smoothstep(u, 0.75, 1));
      (b.s.material as THREE.SpriteMaterial).opacity = on * (0.75 + Math.sin(t * 5 + b.ph * 20) * 0.25);
      b.s.scale.setScalar(b.size * (0.6 + on * 0.6 + (u < 0.12 ? (0.12 - u) * 14 : 0)));
    }
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.sees(camera, cam, this.g.position, 560, 0.1); }
}

// ---------------------------------------------------------------- stardust spiral (black hole)

class StardustSpiral extends SpaceEvent {
  private dust = new Swarm(1400, 130);
  constructor(...a: SpaceArgs) {
    super(...a);
    this.offset.set(0, 0, 0);
    const near = new THREE.Color('#fff1d0'), far = new THREE.Color('#a88aff');
    for (let i = 0; i < this.dust.n; i++) {
      this.dust.data[i * 4] = Math.random();
      this.dust.data[i * 4 + 1] = (Math.random() - 0.5) * 2;
      this.dust.setColor(i, near.clone().lerp(far, Math.random()));
    }
    this.g.add(this.dust.points);
    this.g.rotation.set(0.28, 0, 0.12);
  }
  protected update(_dt: number, t: number) {
    const d = this.dust;
    for (let i = 0; i < d.n; i++) {
      // two arms winding in, faster and faster as they near the hole
      const u = (d.data[i * 4] + t * 0.025) % 1;
      const rad = STAR.radius * 1.15 + (1 - u) ** 1.6 * 6000;
      const a = (i % 2) * Math.PI + (1 - u) * 11 + t * 0.12 + d.data[i * 4 + 1] * 0.22;
      d.pos.set([Math.cos(a) * rad, d.data[i * 4 + 1] * (60 + (1 - u) * 240), Math.sin(a) * rad], i * 3);
    }
    d.flush();
  }
  seen(camera: THREE.Camera, cam: CamInfo) { return this.sees(camera, cam, this.g.position, 4500, 0.06); }
}

// ---------------------------------------------------------------- registration

Object.assign(spaceFactories, {
  spaceComet: (...a: SpaceArgs) => new GreatComet(...a),
  asteroids: (...a: SpaceArgs) => new AsteroidDrift(...a),
  supernova: (...a: SpaceArgs) => new Supernova(...a),
  whalePod: (...a: SpaceArgs) => new WhalePod(...a),
  worldTurtle: (...a: SpaceArgs) => new WorldTurtle(...a),
  nebula: (...a: SpaceArgs) => new Nebula(...a),
  solarFlare: (...a: SpaceArgs) => new SolarFlare(...a),
  starJellies: (...a: SpaceArgs) => new StarJellies(...a),
  ghostShip: (...a: SpaceArgs) => new GhostShip(...a),
  roguePlanet: (...a: SpaceArgs) => new RoguePlanet(...a),
  wormhole: (...a: SpaceArgs) => new Wormhole(...a),
  mantas: (...a: SpaceArgs) => new Mantas(...a),
  crystals: (...a: SpaceArgs) => new Crystals(...a),
  lanterns: (...a: SpaceArgs) => new Lanterns(...a),
  probe: (...a: SpaceArgs) => new Probe(...a),
  dandelions: (...a: SpaceArgs) => new Dandelions(...a),
  twinEclipse: (...a: SpaceArgs) => new TwinEclipse(...a),
  flareRibbons: (...a: SpaceArgs) => new FlareRibbons(...a),
  starNursery: (...a: SpaceArgs) => new StarNursery(...a),
  stardustSpiral: (...a: SpaceArgs) => new StardustSpiral(...a),
});
