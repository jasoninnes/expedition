import * as THREE from 'three';
import { buildShip, LEG_DOWN, type ShipModel } from './shipModel';
import { damp, clamp, smoothstep } from '../core/rng';
import type { Planet } from '../world/planet';
import type { Station } from '../world/station';
import { STAR } from '../world/stars';
import type { SolarSystem } from '../world/system';
import type { Collider } from '../core/physics';

/** Ship hull pieces as ellipsoids (ship-local centre, radii) for walking into / standing on. */
const HULL: [THREE.Vector3, THREE.Vector3][] = [
  [new THREE.Vector3(0, 1.2, 0), new THREE.Vector3(6, 4.2, 15)],
  [new THREE.Vector3(-10, 0.6, 8), new THREE.Vector3(1.6, 1.6, 4)],
  [new THREE.Vector3(10, 0.6, 8), new THREE.Vector3(1.6, 1.6, 4)],
  [new THREE.Vector3(-7.5, 0.2, 7), new THREE.Vector3(2.6, 0.45, 2.2)],
  [new THREE.Vector3(7.5, 0.2, 7), new THREE.Vector3(2.6, 0.45, 2.2)],
  [new THREE.Vector3(0, 5.6, 9.2), new THREE.Vector3(0.4, 1.8, 2)],
];

export type ShipState = 'flying' | 'landing' | 'landed' | 'takeoff' | 'docking' | 'docked' | 'undocking';
export type Frame = Planet | Station | null;

export interface PilotInput {
  yaw: number;
  pitch: number;
  move: THREE.Vector3; // x strafe, y vertical, z forward
  boost: boolean;
}

/** Altitude (m) at which the ship enters a planet's local frame — the space→planet transition. */
export const SOI_ALT = 1000;

/** How far the ship runs out from the port when it undocks (clear of the last guide light), and how long that takes. */
const UNDOCK_RUN = 240;
const UNDOCK_TIME = 3.5;
const _up = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();

function isPlanet(f: Frame): f is Planet {
  return !!f && (f as Planet).R !== undefined;
}

/** How far the ship's middle stays from a building. */
const SHIP_CLEARANCE = 8;
/** A building, as an upright cylinder (see Collider). */
export interface BuildingCyl { base: THREE.Vector3; axis: THREE.Vector3; r: number; h: number; off?: boolean }

export class Ship {
  readonly model: ShipModel;
  readonly root: THREE.Group;
  /** Velocity in the current frame's local space. */
  readonly vel = new THREE.Vector3();
  state: ShipState = 'docked';
  frame: Frame = null;
  autopilot: Planet | Station | null = null;
  throttle = 0;
  /** 0 = stock engine, 1 = Engine Upgrade, 2 = Engine Upgrade II. */
  engineLevel = 0;
  private anim = 0;
  private animFrom = new THREE.Vector3();
  private animTo = new THREE.Vector3();
  private qFrom = new THREE.Quaternion();
  private qTo = new THREE.Quaternion();
  private legT = 1;
  /** How much further each leg reaches down (metres) to touch the ground beneath it, and how far it has stretched so far. */
  private legReach = [0, 0, 0, 0];
  private legReachNow = [0, 0, 0, 0];
  private legsFitted = false;
  private bank = 0;
  /** Set when something worth a sound/toast happened this frame. */
  events: string[] = [];

  constructor(private sys: SolarSystem, private scene: THREE.Scene) {
    this.model = buildShip();
    this.root = this.model.root;
    scene.add(this.root);
  }

  get planet(): Planet | null { return isPlanet(this.frame) ? this.frame : null; }
  get station(): Station | null { return this.frame && !isPlanet(this.frame) ? this.frame : null; }
  get speed() { return this.vel.length(); }
  get maxBoost() { return [260, 420, 650][this.engineLevel]; }
  /** Autopilot top speed: the same as boosting by hand, so trips leave time to potter about the ship (or nap through them). */
  get cruise() { return this.maxBoost; }

  worldPos(out = new THREE.Vector3()) { return this.root.getWorldPosition(out); }
  worldQuat(out = new THREE.Quaternion()) { return this.root.getWorldQuaternion(out); }

  /** Local "up" for auto-levelling in the current frame. */
  refUp(out: THREE.Vector3): THREE.Vector3 {
    if (isPlanet(this.frame)) return out.copy(this.root.position).normalize();
    return out.set(0, 1, 0);
  }

  /**
   * How firmly the ship levels its roll to the reference up (a damping rate, per second). Firm near the ground; hardly at
   * all high above a planet, so arriving from space doesn't twist you round; gently out in space (back to the orbital plane).
   */
  private levelRate(): number {
    const alt = this.altitude();
    if (isFinite(alt)) return 1.8 * (1 - smoothstep(120, 800, alt));
    return 0.6;
  }

  /** Roll the ship towards level (its up towards the reference up, keeping where it points) at `rate`. */
  private autoLevel(dt: number, rate: number) {
    const q = this.root.quaternion;
    const up = this.refUp(_v3);
    const fwd = _v.set(0, 0, -1).applyQuaternion(q);
    const desiredUp = _v2.copy(up).addScaledVector(fwd, -up.dot(fwd));
    if (desiredUp.lengthSq() < 0.01 || rate <= 0) return;
    desiredUp.normalize();
    _m.lookAt(new THREE.Vector3(), fwd, desiredUp);
    _q.setFromRotationMatrix(_m);
    q.slerp(_q, damp(rate, dt));
    q.normalize();
  }

  altitude(): number {
    const p = this.planet;
    if (!p) return Infinity;
    const d = _v.copy(this.root.position).normalize();
    return this.root.position.length() - p.groundRadius(d) - this.model.legHeight;
  }

  /** A world's buildings, for flying into (from Game: this doesn't know what's on a planet). */
  buildingsOn: ((p: Planet) => { cyls: BuildingCyl[]; spheres: { c: THREE.Vector3; r: number }[] } | null) | null = null;

  /** Big solid things out in space (and the odd one in the sky): from Game, in world space. */
  solidsNear: (() => { c: THREE.Vector3; r: number }[]) | null = null;

  /** Rogue planets, giant turtles and so on are solid: the ship bounces off them. */
  private dodgeSolids() {
    const list = this.solidsNear?.();
    if (!list?.length) return;
    const group = this.frameGroup(this.frame);
    group.updateMatrixWorld();
    const pos = this.root.position;
    for (const s of list) {
      const c = group.worldToLocal(s.c.clone());
      const rel = _v.copy(pos).sub(c);
      const dd = rel.length();
      const reach = s.r + SHIP_CLEARANCE;
      if (dd >= reach || dd < 0.01) continue;
      rel.divideScalar(dd);
      pos.copy(c).addScaledVector(rel, reach);
      const vn = this.vel.dot(rel);
      if (vn < 0) { this.vel.addScaledVector(rel, -vn * 1.3); if (vn < -15) this.events.push('bump'); }
    }
  }

  /** Buildings stop the ship: out sideways off a wall, or back up off a roof. */
  private dodgeBuildings(p: Planet) {
    const b = this.buildingsOn?.(p);
    if (!b) return;
    const pos = this.root.position;
    const bounce = (n: THREE.Vector3) => {
      const vn = this.vel.dot(n);
      if (vn < 0) { this.vel.addScaledVector(n, -vn * 1.3); if (vn < -15) this.events.push('bump'); }
    };
    for (const c of b.cyls) {
      if (c.off) continue;
      const rel = _v.copy(pos).sub(c.base);
      if (rel.lengthSq() > (c.h + 40) ** 2) continue;
      const along = rel.dot(c.axis);
      if (along < -4 || along > c.h + SHIP_CLEARANCE) continue;
      rel.addScaledVector(c.axis, -along);
      const out = rel.length();
      const reach = c.r + SHIP_CLEARANCE;
      if (out >= reach) continue;
      if (along > c.h) {
        pos.addScaledVector(c.axis, c.h + SHIP_CLEARANCE - along);
        bounce(_v.copy(c.axis));
      } else {
        const n = out > 0.01 ? rel.divideScalar(out) : rel.set(1, 0, 0);
        pos.addScaledVector(n, reach - out);
        bounce(n);
      }
    }
    for (const c of b.spheres) {
      const rel = _v.copy(pos).sub(c.c);
      const dd = rel.length();
      const reach = c.r + SHIP_CLEARANCE;
      if (dd >= reach || dd < 0.01) continue;
      rel.divideScalar(dd);
      pos.copy(c.c).addScaledVector(rel, reach);
      bounce(rel);
    }
  }

  /** Hull colliders in the current frame's local space. */
  colliders(): Collider[] {
    this.root.updateMatrix();
    const m = this.root.matrix.clone();
    const inv = m.clone().invert();
    return HULL.map(([center, radii]) => ({ kind: 'ellipsoid' as const, center, radii, m, inv }));
  }

  /** Is a frame-local point within `margin` metres of the hull (roughly)? */
  near(p: THREE.Vector3, margin: number): boolean {
    this.root.updateMatrix();
    const l = p.clone().applyMatrix4(this.root.matrix.clone().invert()).sub(HULL[0][0]);
    const r = HULL[0][1];
    return Math.hypot(l.x / (r.x + margin), l.y / (r.y + margin), l.z / (r.z + margin)) < 1;
  }

  // ------------------------------------------------------------ frames
  private frameGroup(f: Frame): THREE.Object3D {
    return f ? f.group : this.scene;
  }

  private frameVel(f: Frame, time: number, worldPos: THREE.Vector3, out: THREE.Vector3) {
    if (!f) return out.set(0, 0, 0);
    return f.frameVelocity(time, worldPos, out);
  }

  setFrame(f: Frame, time: number) {
    if (f === this.frame) return;
    const wp = this.worldPos();
    const oldQ = this.frameGroup(this.frame).getWorldQuaternion(new THREE.Quaternion());
    const worldVel = this.vel.clone().applyQuaternion(oldQ).add(this.frameVel(this.frame, time, wp, _v2));
    const newGroup = this.frameGroup(f);
    newGroup.updateMatrixWorld(true);
    newGroup.attach(this.root);
    const newQ = newGroup.getWorldQuaternion(new THREE.Quaternion());
    this.vel.copy(worldVel.sub(this.frameVel(f, time, wp, _v2))).applyQuaternion(newQ.invert());
    this.frame = f;
  }

  private chooseFrame(time: number) {
    const wp = this.worldPos(_v);
    let best: Frame = null;
    for (const p of this.sys.planets) {
      const lim = p === this.frame ? SOI_ALT + 150 : SOI_ALT;
      if (wp.distanceTo(p.group.position) < p.R + lim) best = p;
    }
    const st = this.sys.station;
    if (!best && wp.distanceTo(st.group.position) < (this.frame === st ? 1000 : 900)) best = st;
    this.setFrame(best, time);
  }

  // ------------------------------------------------------------ actions
  canLand(): boolean {
    return this.state === 'flying' && !!this.planet && this.altitude() < 45 && this.speed < 30;
  }

  canDock(): boolean {
    const st = this.station;
    return this.state === 'flying' && !!st && this.root.position.distanceTo(st.dockPos) < 150 && this.speed < 60;
  }

  land() {
    const p = this.planet!;
    const up = _v.copy(this.root.position).normalize();
    // highest ground under the four feet
    let ground = p.groundRadius(up);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.root.quaternion);
    fwd.addScaledVector(up, -fwd.dot(up)).normalize();
    const right = new THREE.Vector3().crossVectors(fwd, up);
    for (const [a, b] of [[7, 4.5], [7, -4.5], [-7, 4.5], [-7, -4.5]]) {
      const d = up.clone().multiplyScalar(p.R).addScaledVector(fwd, a).addScaledVector(right, b).normalize();
      ground = Math.max(ground, p.groundRadius(d));
    }
    this.animFrom.copy(this.root.position);
    this.animTo.copy(up).multiplyScalar(ground + this.model.legHeight);
    this.qFrom.copy(this.root.quaternion);
    _m.lookAt(new THREE.Vector3(), fwd, up);
    this.qTo.setFromRotationMatrix(_m);
    this.fitLegs(this.animTo, this.qTo);
    this.anim = 0;
    this.state = 'landing';
    this.autopilot = null;
  }

  /** For the ship resting at `pos`/`quat` (planet-local): how far must each leg stretch to reach the ground under it? */
  private fitLegs(pos: THREE.Vector3, quat: THREE.Quaternion) {
    const p = this.planet;
    if (!p) return;
    const m = new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(1, 1, 1));
    const inv = m.clone().invert();
    this.model.legs.forEach((leg, i) => {
      const foot = new THREE.Vector3(leg.position.x, -this.model.legHeight, leg.position.z).applyMatrix4(m);
      const d = foot.normalize();
      const ground = d.multiplyScalar(p.groundRadius(d)).applyMatrix4(inv);
      this.legReach[i] = clamp(-this.model.legHeight - ground.y, 0, 8);
    });
    this.legsFitted = true;
  }

  takeOff() {
    this.legsFitted = false;
    this.legReach.fill(0);
    this.animFrom.copy(this.root.position);
    this.animTo.copy(this.root.position).addScaledVector(_v.copy(this.root.position).normalize(), 22);
    this.anim = 0;
    this.state = 'takeoff';
    this.events.push('takeoff');
  }

  dock() {
    const st = this.station!;
    st.extendGangway(true);
    this.animFrom.copy(this.root.position);
    this.animTo.copy(st.dockPos);
    this.qFrom.copy(this.root.quaternion);
    this.qTo.copy(st.dockQuat);
    this.anim = 0;
    this.state = 'docking';
    this.autopilot = null;
  }

  undock() {
    const st = this.station!;
    st.extendGangway(false);
    this.animFrom.copy(this.root.position);
    // straight out between the guide lights, turning to face along them
    this.animTo.set(0, 0, st.dockPos.z + UNDOCK_RUN);
    this.qFrom.copy(this.root.quaternion);
    this.qTo.setFromAxisAngle(_up, Math.PI);
    this.anim = 0;
    this.state = 'undocking';
    this.events.push('takeoff');
  }

  /** Place the ship docked at the station (game start / load). */
  placeDocked(time: number) {
    this.setFrame(this.sys.station, time);
    this.root.position.copy(this.sys.station.dockPos);
    this.root.quaternion.copy(this.sys.station.dockQuat);
    this.sys.station.extendGangway(true, true);
    this.vel.set(0, 0, 0);
    this.state = 'docked';
    this.legT = 0;
  }

  /** Teleport-land near a planet-local direction (recall beacon). */
  recallTo(p: Planet, dir: THREE.Vector3, time: number) {
    this.setFrame(p, time);
    const d = dir.clone().normalize();
    this.root.position.copy(d).multiplyScalar(p.groundRadius(d) + 60);
    _m.lookAt(new THREE.Vector3(), new THREE.Vector3(1, 0, 0).cross(d).normalize(), d);
    this.root.quaternion.setFromRotationMatrix(_m);
    this.vel.set(0, 0, 0);
    this.state = 'flying';
    this.land();
  }

  // ------------------------------------------------------------ update
  update(dt: number, time: number, input: PilotInput | null) {
    this.events.length = 0;
    if (this.state === 'flying') this.chooseFrame(time);

    switch (this.state) {
      case 'flying':
        if (this.autopilot) this.flyAutopilot(dt, time);
        else this.fly(dt, input);
        this.collide();
        break;
      case 'landing': {
        this.anim = Math.min(1, this.anim + dt / 2.2);
        const e = 1 - Math.pow(1 - this.anim, 3);
        this.root.position.lerpVectors(this.animFrom, this.animTo, e);
        this.root.quaternion.slerpQuaternions(this.qFrom, this.qTo, Math.min(1, e * 1.4));
        this.vel.set(0, 0, 0);
        this.throttle = 0.3 * (1 - e);
        if (this.anim >= 1) { this.state = 'landed'; this.events.push('landed'); }
        break;
      }
      case 'takeoff': {
        this.anim = Math.min(1, this.anim + dt / 1.5);
        const e = this.anim * this.anim;
        this.root.position.lerpVectors(this.animFrom, this.animTo, e);
        this.throttle = 0.6;
        if (this.anim >= 1) { this.state = 'flying'; this.vel.copy(this.root.position).normalize().multiplyScalar(14); }
        break;
      }
      case 'docking': {
        this.anim = Math.min(1, this.anim + dt / 3);
        const e = this.anim < 0.5 ? 4 * this.anim ** 3 : 1 - Math.pow(-2 * this.anim + 2, 3) / 2;
        this.root.position.lerpVectors(this.animFrom, this.animTo, e);
        this.root.quaternion.slerpQuaternions(this.qFrom, this.qTo, Math.min(1, e * 1.5));
        this.vel.set(0, 0, 0);
        this.throttle = 0.2;
        if (this.anim >= 1) { this.state = 'docked'; this.events.push('docked'); }
        break;
      }
      case 'undocking': {
        this.anim = Math.min(1, this.anim + dt / UNDOCK_TIME);
        // gathering speed all the way, and handed over at that speed, so there's no lurch as you take the controls
        this.root.position.lerpVectors(this.animFrom, this.animTo, this.anim * this.anim);
        // (just clear of the gangway first, so the tail doesn't swing into the port)
        this.root.quaternion.slerpQuaternions(this.qFrom, this.qTo, smoothstep(0.08, 0.5, this.anim));
        this.throttle = 0.4 + this.anim * 0.4;
        if (this.anim >= 1) { this.state = 'flying'; this.vel.set(0, 0, (2 * UNDOCK_RUN) / UNDOCK_TIME); }
        break;
      }
      case 'landed':
      case 'docked':
        this.vel.set(0, 0, 0);
        this.throttle = 0;
        break;
    }

    // legs extend when landed/landing or low and slow
    const wantLegs = this.state === 'landed' || this.state === 'landing' || (this.state === 'flying' && this.altitude() < 60 && this.speed < 40);
    this.legT += ((wantLegs ? 1 : 0) - this.legT) * damp(3, dt);
    // set down on uneven ground, each leg stretches until its foot touches; they fold back up on take-off
    if (this.state === 'landed' && !this.legsFitted) this.fitLegs(this.root.position, this.root.quaternion);
    const resting = this.state === 'landed' || this.state === 'landing';
    this.model.legs.forEach((l, i) => {
      // they fold right up into the hull, and once (almost) there they're out of sight altogether
      const { up } = l.userData as { up: number };
      l.position.y = LEG_DOWN + (1 - this.legT) * (up - LEG_DOWN);
      l.visible = this.legT > 0.02;
      this.legReachNow[i] += ((resting ? this.legReach[i] : 0) - this.legReachNow[i]) * damp(2.5, dt);
      const { strut, foot } = l.userData as { strut: THREE.Object3D; foot: THREE.Object3D };
      const len = 2.2 + this.legReachNow[i];
      strut.scale.y = len / 2.2;
      strut.position.y = -len / 2;
      foot.position.y = -len;
    });

    // visual banking & engine flames
    const yawRate = input ? input.yaw : 0;
    const strafe = input && this.state === 'flying' ? input.move.x : 0;
    this.bank += (clamp(-yawRate * 0.08 - strafe * 0.25, -0.6, 0.6) - this.bank) * damp(4, dt);
    this.model.hull.rotation.z = this.bank;
    const hover = this.state === 'landed' || this.state === 'docked' ? 0 : Math.sin(time * 1.7) * 0.15;
    this.model.hull.position.y = hover;
    for (const f of this.model.flames) {
      const s = 2 + this.throttle * 9 + Math.random() * this.throttle * 2;
      f.scale.set(2.5 + this.throttle * 2, s, 1);
      f.position.z = 13 + s * 0.3;
      f.material.opacity = 0.35 + this.throttle * 0.65;
    }
    (this.model.beacon.material as THREE.MeshToonMaterial).emissiveIntensity = Math.sin(time * 4) > 0.3 ? 1.5 : 0.1;
  }

  private fly(dt: number, input: PilotInput | null) {
    const q = this.root.quaternion;
    const up = this.refUp(new THREE.Vector3());
    const level = this.levelRate();
    if (input) {
      // yaw around the reference up once you're levelled to it (your own up until then), pitch around the ship's right
      const yawAxis = _v.set(0, 1, 0).applyQuaternion(q).lerp(up, clamp(level / 1.8, 0, 1)).normalize();
      _q.setFromAxisAngle(yawAxis, -input.yaw * 0.0022);
      q.premultiply(_q);
      const right = _v.set(1, 0, 0).applyQuaternion(q);
      _q.setFromAxisAngle(right, -input.pitch * 0.0022);
      q.premultiply(_q);
    }
    this.autoLevel(dt, level);

    const mv = input ? input.move : new THREE.Vector3();
    const boost = input?.boost ?? false;
    let fwdMax = boost ? this.maxBoost : 95;
    const alt = this.altitude();
    if (isFinite(alt)) fwdMax = Math.min(fwdMax, Math.max(45, alt * 1.3));
    const desired = new THREE.Vector3(mv.x * 45, 0, -mv.z * (mv.z > 0 ? fwdMax : 40)).applyQuaternion(q);
    // near a planet, Space/C go straight up/down relative to the ground (much easier to land)
    const vSpeed = mv.y < 0 && isFinite(alt) ? clamp(alt * 0.8, 6, 40) : 40;
    desired.addScaledVector(isPlanet(this.frame) ? up : _v.set(0, 1, 0).applyQuaternion(q), mv.y * vSpeed);
    const k = mv.lengthSq() > 0 ? (boost ? 1.2 : 1.8) : 1.0;
    this.vel.lerp(desired, damp(k, dt));
    if (isPlanet(this.frame)) {
      // follow the planet's curvature: carry orientation and velocity around with the local "up",
      // so level flight stays level and holds altitude instead of drifting off into space
      const upOld = _v2.copy(this.root.position).normalize();
      this.root.position.addScaledVector(this.vel, dt);
      const upNew = _v.copy(this.root.position).normalize();
      _q.setFromUnitVectors(upOld, upNew);
      q.premultiply(_q);
      this.vel.applyQuaternion(_q);
    } else this.root.position.addScaledVector(this.vel, dt);
    this.throttle += ((mv.z > 0 ? (boost ? 1 : 0.55) : mv.lengthSq() > 0 ? 0.3 : 0.05) - this.throttle) * damp(4, dt);
  }

  private flyAutopilot(dt: number, time: number) {
    const target = this.autopilot!;
    const wp = this.worldPos();
    const stop = this.autopilotStop(target, wp);
    const toStop = stop.clone().sub(wp);
    let dist = toStop.length();
    const dir = toStop.clone().normalize();
    // gently steer around anything in the way (sun and other planets)
    const avoid = new THREE.Vector3();
    const bodies: [THREE.Vector3, number][] = [[new THREE.Vector3(), STAR.keepOut + 600]];
    for (const p of this.sys.planets) if (p !== target) bodies.push([p.group.position, p.R * 2.4]);
    for (const [c, r] of bodies) {
      const rel = wp.clone().sub(c);
      const along = -rel.dot(dir);
      if (along < 0 || along > dist) continue;
      const closest = rel.clone().addScaledVector(dir, along);
      const miss = closest.length();
      if (miss < r) avoid.addScaledVector(closest.normalize(), (r - miss) / r);
    }
    const travelDir = dir.clone().add(avoid.multiplyScalar(1.5)).normalize();

    // turn towards travel direction
    const frameQ = this.frameGroup(this.frame).getWorldQuaternion(new THREE.Quaternion());
    const invFrame = frameQ.clone().invert();
    const localDir = travelDir.clone().applyQuaternion(invFrame);
    // turn to point along it keeping the ship's own roll (no sudden twist when the reference changes)…
    const shipUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.root.quaternion);
    _m.lookAt(new THREE.Vector3(), localDir, Math.abs(localDir.dot(shipUp)) > 0.98 ? new THREE.Vector3(1, 0, 0) : shipUp);
    _q.setFromRotationMatrix(_m);
    this.root.quaternion.slerp(_q, damp(1.6, dt));
    // …and level out gently, the same way as flying by hand
    this.autoLevel(dt, this.levelRate());
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.root.quaternion);
    const aligned = clamp((fwd.dot(localDir) - 0.85) / 0.15, 0, 1);

    const speed = Math.min(this.cruise, dist * 0.7 + 15) * aligned;
    // match the destination's motion. Its spin only matters close in: sampled far away, the spin term
    // grows with distance and would fling the ship sideways much faster than the cruise speed
    const tc = target.group.position;
    const near = wp.clone().sub(tc);
    const reach = isPlanet(target) ? target.R * 2.2 : 400;
    if (near.length() > reach) near.setLength(reach);
    const worldDesired = travelDir.multiplyScalar(speed).add(this.frameVel(target, time, near.add(tc), new THREE.Vector3()));
    const localDesired = worldDesired.sub(this.frameVel(this.frame, time, wp, new THREE.Vector3())).applyQuaternion(invFrame);
    this.vel.lerp(localDesired, damp(1.2, dt));
    this.root.position.addScaledVector(this.vel, dt);
    this.throttle += (Math.min(1, 0.3 + speed / 400) - this.throttle) * damp(3, dt);
    if (dist < 40) {
      this.autopilot = null;
      this.vel.multiplyScalar(0.2);
      this.events.push('arrived');
    }
    dist = 0;
  }

  /** Where the autopilot parks: above the near side of a planet, or just off the station's port. */
  private autopilotStop(target: Planet | Station, wp: THREE.Vector3): THREE.Vector3 {
    const tc = target.group.position;
    if (isPlanet(target)) return wp.clone().sub(tc).normalize().multiplyScalar(target.R * 1.9).add(tc);
    return target.group.localToWorld(target.dockPos.clone().add(new THREE.Vector3(0, 0, 90)));
  }

  /** Skip the rest of the journey (napping): jump to the autopilot's destination. */
  completeAutopilot(time: number) {
    const target = this.autopilot;
    if (!target) return;
    if (this.state !== 'flying') { this.state = 'flying'; this.legT = 0; }
    this.setFrame(null, time);
    const stop = this.autopilotStop(target, this.worldPos());
    this.root.position.copy(stop);
    if (isPlanet(target)) {
      // level flight, the planet below and its horizon ahead
      const up = stop.clone().sub(target.group.position).normalize();
      const fwd = new THREE.Vector3(0, 1, 0).cross(up);
      if (fwd.lengthSq() < 1e-4) fwd.set(1, 0, 0);
      _m.lookAt(stop, stop.clone().add(fwd.normalize()), up);
    } else _m.lookAt(stop, target.group.position, new THREE.Vector3(0, 1, 0));
    this.root.quaternion.setFromRotationMatrix(_m);
    this.vel.set(0, 0, 0);
    this.root.updateMatrixWorld(true);
    this.chooseFrame(time);
    this.autopilot = null;
    this.events.length = 0;
    this.events.push('arrived');
  }

  private collide() {
    const p = this.planet;
    if (p) {
      const d = this.root.position.length();
      const dir = _v.copy(this.root.position).divideScalar(d);
      const min = p.groundRadius(dir) + this.model.legHeight + 0.5;
      if (d < min) {
        this.root.position.copy(dir).multiplyScalar(min);
        const vn = this.vel.dot(dir);
        if (vn < 0) {
          if (vn < -15) this.events.push('bump');
          this.vel.addScaledVector(dir, -vn * 1.3);
        }
      }
      const moon = p.features?.moon;
      if (moon) {
        const mr = (moon.geometry.boundingSphere ?? (moon.geometry.computeBoundingSphere(), moon.geometry.boundingSphere!)).radius + 10;
        const rel = _v.copy(this.root.position).sub(moon.position);
        const dd = rel.length();
        if (dd < mr) {
          rel.divideScalar(dd);
          this.root.position.copy(moon.position).addScaledVector(rel, mr);
          const vn = this.vel.dot(rel);
          if (vn < 0) { this.vel.addScaledVector(rel, -vn * 1.3); if (vn < -15) this.events.push('bump'); }
        }
      }
    }
    if (p && this.state === 'flying') this.dodgeBuildings(p);
    if (this.state === 'flying') this.dodgeSolids();
    const st = this.station;
    if (st && this.state === 'flying') {
      for (const c of st.colliders) {
        const rel = _v.copy(this.root.position).sub(c.c);
        const dd = rel.length();
        const r = c.r + 9;
        if (dd < r) {
          rel.divideScalar(dd);
          this.root.position.copy(c.c).addScaledVector(rel, r);
          const vn = this.vel.dot(rel);
          if (vn < 0) { this.vel.addScaledVector(rel, -vn * 1.3); if (vn < -15) this.events.push('bump'); }
        }
      }
    }
    if (!this.frame) {
      const d = this.root.position.length();
      if (d < STAR.keepOut) {
        this.root.position.multiplyScalar(STAR.keepOut / d);
        const n = _v.copy(this.root.position).normalize();
        const vn = this.vel.dot(n);
        if (vn < 0) this.vel.addScaledVector(n, -vn * 1.5);
        this.events.push('hot');
      }
    }
  }
}
