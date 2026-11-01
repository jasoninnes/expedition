import * as THREE from 'three';
import { clamp, damp } from '../core/rng';
import type { Input } from '../core/input';
import { controls } from '../core/bindings';
import type { Planet } from '../world/planet';
import { INT, type Interior } from '../ship/interior';
import { audio } from '../core/audio';
import { resolveCapsule, type Collider } from '../core/physics';

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _m = new THREE.Matrix4();
const LOOK = 0.0022;

/** First-person walking inside the ship (flat floor, ship-local coordinates). */
export class InteriorWalker {
  pos = INT.start.clone();
  yaw = 0; // 0 = facing -Z (towards cockpit)
  pitch = 0;
  /** Which way the body faces (third person turns it towards the walk direction). */
  bodyYaw = 0;
  speed = 0;
  faceMove = false;
  private stepT = 0;

  update(dt: number, input: Input, interior: Interior, framing = false) {
    if (!input.uiOpen) {
      const sens = framing ? LOOK * 0.5 : LOOK;
      this.yaw -= input.mouseDX * sens;
      this.pitch = clamp(this.pitch - input.mouseDY * sens, -1.4, 1.4);
    }
    const f = input.axis('back', 'forward');
    const s = input.axis('left', 'right');
    const speed = input.key('boost') ? 5 : 3;
    const fwd = _v.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = _v2.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const move = fwd.multiplyScalar(f).add(right.multiplyScalar(s));
    if (move.lengthSq() > 1) move.normalize();
    const bx = this.pos.x, bz = this.pos.z;
    this.pos.addScaledVector(move, speed * dt);
    interior.collide(this.pos, 0.35);
    this.speed = Math.hypot(this.pos.x - bx, this.pos.z - bz) / Math.max(dt, 1e-4);
    if (!this.faceMove || framing) this.bodyYaw = this.yaw;
    else if (move.lengthSq() > 0.01) {
      const want = Math.atan2(-move.x, -move.z);
      let d = want - this.bodyYaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.bodyYaw += d * damp(12, dt);
    }
    if (move.lengthSq() > 0.01) {
      this.stepT -= dt * speed;
      if (this.stepT <= 0) { this.stepT = 1.6; audio.step(0.03); }
    }
  }

  eyeLocal(out: THREE.Vector3) {
    return out.set(this.pos.x, 1.6, this.pos.z);
  }

  lookQuatLocal(out: THREE.Quaternion) {
    return out.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
  }
}

/** First-person explorer on a planet surface with spherical gravity and a jetpack. */
export class SurfaceWalker {
  planet: Planet | null = null;
  readonly pos = new THREE.Vector3(); // planet-local
  readonly vel = new THREE.Vector3();
  readonly heading = new THREE.Vector3(1, 0, 0); // tangent forward (where you look)
  /** Tangent direction the body faces; in third person it turns towards the walk direction. */
  readonly body = new THREE.Vector3(1, 0, 0);
  faceMove = false;
  speed = 0;
  pitch = 0;
  grounded = false;
  crouched = false;
  sprinting = false;
  swimming = false;
  jetting = false;
  fuel = 1;
  fuelMax = 5;
  jetPower = 1;
  private spaceHeld = 0;
  private crouchLatch = false;
  private stepT = 0;
  eyeH = 1.6;
  bobT = 0;

  place(planet: Planet, pos: THREE.Vector3, facing: THREE.Vector3) {
    this.planet = planet;
    this.pos.copy(pos);
    this.vel.set(0, 0, 0);
    const up = _v.copy(pos).normalize();
    this.heading.copy(facing).addScaledVector(up, -facing.dot(up)).normalize();
    this.body.copy(this.heading);
    this.pitch = 0;
    this.fuel = this.fuelMax;
    this.crouchLatch = false;
  }

  get up(): THREE.Vector3 {
    return _v.copy(this.pos).normalize();
  }

  /** Extra colliders (planet-local spheres) the walker is pushed out of. */
  update(dt: number, input: Input, colliders: Collider[], framing: boolean) {
    const p = this.planet!;
    const up = this.pos.clone().normalize();
    // mouse look: yaw rotates heading around up
    if (!input.uiOpen) {
      const sens = framing ? LOOK * 0.5 : LOOK;
      this.heading.applyAxisAngle(up, -input.mouseDX * sens);
      this.pitch = clamp(this.pitch - input.mouseDY * sens, -1.45, 1.45);
    }
    this.heading.addScaledVector(up, -this.heading.dot(up)).normalize();
    const right = _v2.crossVectors(this.heading, up).normalize();

    // crouch: held, or toggled on/off (an option on the controls screen); jumping or sprinting stands you up
    if (controls.crouchToggle) { if (input.hit('down')) this.crouchLatch = !this.crouchLatch; }
    else this.crouchLatch = input.key('down');
    if (input.key('boost') || (input.hit('up') && this.grounded)) this.crouchLatch = false;
    this.crouched = this.crouchLatch && this.grounded;
    this.sprinting = input.key('boost') && !this.crouched;
    const f = input.axis('back', 'forward');
    const s = input.axis('left', 'right');
    const wish = new THREE.Vector3().addScaledVector(this.heading, f).addScaledVector(right, s);
    if (wish.lengthSq() > 1) wish.normalize();
    // body facing: follows the look direction in first person (and while framing), the walk direction in third
    this.body.addScaledVector(up, -this.body.dot(up));
    if (!this.faceMove || framing) this.body.copy(this.heading);
    else if (wish.lengthSq() > 0.01) {
      const w = wish.clone().normalize();
      if (this.body.dot(w) < -0.9) this.body.addScaledVector(right, 0.2); // turning right round: pick a side
      this.body.lerp(w, damp(12, dt));
    }
    this.body.normalize();
    let speed = this.crouched ? 2.2 : this.sprinting ? 11 : 6;
    if (this.swimming) speed = 3.5;
    if (!this.grounded) speed = this.jetting ? 12 * this.jetPower : 8;

    // split velocity into vertical/tangent parts
    const vUp = this.vel.dot(up);
    const vTan = this.vel.clone().addScaledVector(up, -vUp);
    const accel = this.grounded ? 10 : 2.5;
    vTan.lerp(wish.multiplyScalar(speed), damp(accel, dt));

    // jump / jetpack
    let vy = vUp;
    const space = input.key('up');
    this.jetting = false;
    if (space) this.spaceHeld += dt; else this.spaceHeld = 0;
    if (input.hit('up') && (this.grounded || this.swimming)) {
      vy = 6.5;
      this.grounded = false;
    } else if (space && !this.grounded && this.fuel > 0 && this.spaceHeld > 0.15) {
      this.jetting = true;
      vy += (26 * this.jetPower) * dt;
      vy = Math.min(vy, 9 * this.jetPower);
      if (vy < 0) vy += 30 * dt; // hover: arrest falls quickly
      this.fuel = Math.max(0, this.fuel - dt);
    }
    // gravity always pulls; ground/colliders cancel it (so walking off a ledge or rock just works)
    vy -= 12 * dt;
    if (this.grounded || this.swimming) this.fuel = Math.min(this.fuelMax, this.fuel + dt * 1.5);
    audio.setJet(this.jetting ? 1 : 0);

    this.vel.copy(vTan).addScaledVector(up, vy);
    this.pos.addScaledVector(this.vel, dt);

    // rocks, trunks, landmarks, the ship…
    const onSomething = resolveCapsule(this.pos, this.vel, up, colliders, 0.4, this.crouched ? 1.1 : 1.7);

    // ground
    const dir = _v.copy(this.pos).normalize();
    const ground = p.groundRadius(dir);
    const r = this.pos.length();
    const liquid = p.isLiquidAt(dir);
    const wasGrounded = this.grounded;
    if (r <= ground + (wasGrounded && vy <= 0.5 ? 0.35 : 0)) {
      if (liquid && p.type.water?.kind === 'lava') {
        // boing! lava bounces you back up
        this.pos.copy(dir).multiplyScalar(ground + 0.1);
        this.vel.addScaledVector(dir, 14 - this.vel.dot(dir));
        this.grounded = false;
        audio.error();
        return 'lava';
      }
      this.pos.copy(dir).multiplyScalar(ground);
      const vn = this.vel.dot(dir);
      if (vn < 0) this.vel.addScaledVector(dir, -vn);
      if (!wasGrounded && vn < -8) audio.thump(0.15);
      this.grounded = true;
      this.swimming = liquid;
    } else {
      if (onSomething && !wasGrounded && vy < -8) audio.thump(0.15);
      this.grounded = onSomething;
      this.swimming = false;
    }

    // footsteps + head bob
    const moving = vTan.length();
    this.speed = moving;
    if (this.grounded && moving > 0.5) {
      this.bobT += dt * moving * 1.1;
      this.stepT -= dt * moving;
      if (this.stepT <= 0) { this.stepT = 2.2; audio.step(this.swimming ? 0.02 : 0.05); }
    }
    const targetEye = this.crouched ? 0.95 : this.swimming ? 1.1 : 1.6;
    this.eyeH += (targetEye - this.eyeH) * damp(10, dt);
    return null;
  }

  /** Planet-local eye position and look rotation. */
  eye(outPos: THREE.Vector3, outQuat: THREE.Quaternion) {
    const up = this.pos.clone().normalize();
    const bob = this.grounded ? Math.sin(this.bobT * 2) * 0.04 : 0;
    outPos.copy(this.pos).addScaledVector(up, this.eyeH + bob + (this.swimming ? Math.sin(performance.now() / 600) * 0.08 : 0));
    const fwd = this.heading.clone();
    _m.lookAt(new THREE.Vector3(), fwd, up);
    outQuat.setFromRotationMatrix(_m);
    const pitchQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), this.pitch);
    outQuat.multiply(pitchQ);
  }
}
