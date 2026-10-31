import * as THREE from 'three';
import { toon, addOutline, rbox, glowTexture, blobShadow } from '../core/gfx';
import { clamp, damp } from '../core/rng';
import type { SuitId } from '../game/items';

interface SuitLook { suit: string; accent: string; pack: string; glove: string; boot: string; helmet: string; pod: string; visor: string; visorGlow: string; eye: string; puffy: number }

const SUIT_LOOKS: Record<SuitId, SuitLook> = {
  default: { suit: '#fffaf2', accent: '#ffb36b', pack: '#5fd0cf', glove: '#ff8fa3', boot: '#3b3f6b', helmet: '#fffaf2', pod: '#5fd0cf', visor: '#2f3466', visorGlow: '#1d3a66', eye: '#8ff4ff', puffy: 1 },
  coldSuit: { suit: '#a9d8ff', accent: '#ffffff', pack: '#ff8fa3', glove: '#ffffff', boot: '#5a6fb0', helmet: '#e8f4ff', pod: '#ff8fa3', visor: '#2f3466', visorGlow: '#1d3a66', eye: '#bff4ff', puffy: 1.12 },
  heatSuit: { suit: '#ffd77a', accent: '#ff6f3c', pack: '#dfe4ee', glove: '#ff6f3c', boot: '#8a4a3a', helmet: '#ffe9a8', pod: '#dfe4ee', visor: '#d9822e', visorGlow: '#ff6a10', eye: '#fff3c4', puffy: 1 },
  radSuit: { suit: '#ffe14a', accent: '#2a2140', pack: '#3b3f6b', glove: '#2a2140', boot: '#2a2140', helmet: '#ffe14a', pod: '#3b3f6b', visor: '#1e3a2a', visorGlow: '#1f8a4a', eye: '#b8ffb0', puffy: 1.06 },
  sporeMask: { suit: '#c8f0b8', accent: '#8a6fcb', pack: '#8a6fcb', glove: '#8a6fcb', boot: '#4a3a6a', helmet: '#eaffe2', pod: '#8a6fcb', visor: '#2f3466', visorGlow: '#2a6a5a', eye: '#d0ffb0', puffy: 1 },
};

/** Leg proportions: hip height, hip→knee length, and the crouched pose (thigh and knee angles, and how far the hips drop). */
const HIP = 0.48;
const THIGH = 0.22;
const CROUCH_HIP = 1.1;
const CROUCH_KNEE = -1.9;
const CROUCH_DROP = HIP - THIGH * Math.cos(CROUCH_HIP) - (HIP - THIGH) * Math.cos(CROUCH_HIP + CROUCH_KNEE);

/** What the animation needs to know about the walker this frame. */
export interface PlayerPose {
  speed: number; // horizontal speed, m/s
  grounded: boolean;
  crouched: boolean;
  jetting: boolean;
  swimming: boolean;
}

/** The little explorer: chunky suit, bubble helmet with glowing eyes, jetpack and a chest camera. Faces -Z, feet at y=0. */
export class PlayerModel {
  readonly root = new THREE.Group();
  /** Contact shadow; the owner places it on the ground (it doesn't follow jumps). */
  readonly shadow = blobShadow(0.42);
  private body = new THREE.Group();
  private head = new THREE.Group();
  private legs: THREE.Group[] = [];
  private knees: THREE.Group[] = [];
  private boots: THREE.Mesh[] = [];
  /** Everything above the hips, pivoting at the hips so the explorer can lean and crouch. */
  private upper = new THREE.Group();
  private arms: THREE.Group[] = [];
  private flames: THREE.Sprite[] = [];
  private roles: [keyof SuitLook, THREE.Mesh][] = [];
  private torso!: THREE.Mesh;
  private visor!: THREE.Mesh;
  private eyes: THREE.Mesh[] = [];
  private extras = new Map<SuitId, THREE.Group>();
  private phase = 0;
  private air = 0;
  private crouch = 0;
  private swim = 0;
  private t = 0;

  constructor() {
    const navy = toon('#3b3f6b');
    const o = (m: THREE.Mesh, k = 0.025) => { addOutline(m, k); return m; };
    // meshes recoloured per suit
    const role = (r: keyof SuitLook, m: THREE.Mesh) => { this.roles.push([r, m]); return m; };
    const placeholder = toon('#ffffff');

    this.root.add(this.body);

    // legs: thigh pivots at the hip, shin at the knee, boot kept level at the ankle
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * 0.14, HIP, 0);
      const thigh = o(role('suit', new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.1, 4, 10), placeholder)));
      thigh.position.y = -0.1;
      const knee = new THREE.Group();
      knee.position.y = -THIGH;
      const shin = o(role('suit', new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.06, 4, 10), placeholder)));
      shin.position.y = -0.08;
      const boot = o(role('boot', new THREE.Mesh(rbox(0.24, 0.16, 0.32, 0.07), placeholder)));
      boot.position.set(0, -0.18, -0.04);
      knee.add(shin, boot);
      hip.add(thigh, knee);
      this.body.add(hip);
      this.legs.push(hip);
      this.knees.push(knee);
      this.boots.push(boot);
    }

    // torso, belt, chest camera
    this.torso = o(role('suit', new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.28, 4, 14), placeholder)));
    this.torso.position.y = 0.82;
    const belt = role('accent', new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.05, 6, 20), placeholder));
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 0.62;
    const cam = o(new THREE.Mesh(rbox(0.24, 0.16, 0.1, 0.04), navy), 0.015);
    cam.position.set(0, 0.84, -0.25);
    const lens = role('glove', new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 12), placeholder));
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0.03, 0.84, -0.31);
    this.body.add(this.torso, belt, cam, lens);

    // jetpack with two nozzles and flame glows
    const bp = o(role('pack', new THREE.Mesh(rbox(0.42, 0.44, 0.22, 0.08), placeholder)));
    bp.position.set(0, 0.88, 0.3);
    this.body.add(bp);
    const flameMat = new THREE.SpriteMaterial({ map: glowTexture(), color: '#ffb36b', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    for (const side of [-1, 1]) {
      const nz = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.075, 0.12, 10), navy);
      nz.position.set(side * 0.12, 0.62, 0.32);
      const f = new THREE.Sprite(flameMat);
      f.position.set(side * 0.12, 0.45, 0.32);
      f.visible = false;
      this.body.add(nz, f);
      this.flames.push(f);
    }

    // arms (pivot at the shoulder)
    for (const side of [-1, 1]) {
      const sh = new THREE.Group();
      sh.position.set(side * 0.32, 1.0, 0);
      const arm = o(role('suit', new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.24, 4, 10), placeholder)));
      arm.position.y = -0.19;
      const hand = o(role('glove', new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), placeholder)));
      hand.position.y = -0.39;
      sh.add(arm, hand);
      this.body.add(sh);
      this.arms.push(sh);
    }

    // bubble helmet with a visor, glowing eyes, blush, antenna and ear pods
    this.head.position.y = 1.4;
    const helmet = o(role('helmet', new THREE.Mesh(new THREE.SphereGeometry(0.4, 24, 18), placeholder)), 0.03);
    this.visor = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), placeholder);
    this.visor.scale.set(0.3, 0.24, 0.2);
    this.visor.position.set(0, -0.02, -0.26);
    const blushMat = toon('#ff8fa3', { emissive: '#ff6f91', emissiveIntensity: 0.4 });
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), placeholder);
      eye.scale.set(0.8, 1.15, 0.5);
      eye.position.set(side * 0.11, 0.0, -0.44);
      this.eyes.push(eye);
      const blush = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), blushMat);
      blush.scale.set(1.4, 0.7, 0.4);
      blush.position.set(side * 0.2, -0.1, -0.385);
      const pod = o(role('pod', new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.1, 14), placeholder)), 0.015);
      pod.rotation.z = Math.PI / 2;
      pod.position.set(side * 0.4, 0, 0);
      this.head.add(eye, blush, pod);
    }
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), toon('#ffffff', { emissive: '#ffffff' }));
    glint.position.set(-0.16, 0.1, -0.4);
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.2, 6), navy);
    stalk.position.y = 0.47;
    const bulb = role('accent', new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), placeholder));
    bulb.position.y = 0.59;
    this.head.add(helmet, this.visor, glint, stalk, bulb);
    this.body.add(this.head);

    this.buildExtras();
    // move the upper body into its own group, pivoting at the hips
    this.upper.position.y = HIP;
    for (const c of [...this.body.children]) {
      if (this.legs.includes(c as THREE.Group)) continue;
      c.position.y -= HIP;
      this.upper.add(c);
    }
    this.body.add(this.upper);
    this.setSuit('default');
    this.root.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.frustumCulled = false; });
  }

  /** Suit-specific add-ons, shown only with their suit. */
  private buildExtras() {
    const add = (suit: SuitId, ...objs: THREE.Object3D[]) => {
      const g = this.extras.get(suit) ?? new THREE.Group();
      g.add(...objs);
      this.extras.set(suit, g);
      this.body.add(g);
    };
    // Thermal Suit: scarf and a fluffy hood rim around the visor
    const scarfMat = toon('#ff6f91');
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.075, 8, 20), scarfMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 1.08;
    const tail = new THREE.Mesh(rbox(0.12, 0.3, 0.05, 0.03), scarfMat);
    tail.position.set(0.12, -0.05, 0.2);
    tail.rotation.set(Math.PI / 2, 0.3, 0);
    scarf.add(tail);
    const fur = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.06, 8, 24), toon('#ffffff'));
    fur.position.set(0, 1.38, -0.33);
    fur.scale.set(1, 0.85, 1);
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), toon('#ff6f91'));
    pom.position.set(0, 1.83, 0.05);
    add('coldSuit', scarf, fur, pom);

    // Heat Suit: silver shoulder pads and cooling fins on the pack
    const silver = toon('#dfe4ee');
    const heat: THREE.Object3D[] = [];
    for (const side of [-1, 1]) {
      const pad = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), silver);
      pad.position.set(side * 0.31, 1.02, 0);
      heat.push(pad);
    }
    for (let i = 0; i < 3; i++) {
      const fin = new THREE.Mesh(rbox(0.36, 0.05, 0.12, 0.02), silver);
      fin.position.set(0, 0.76 + i * 0.12, 0.45);
      heat.push(fin);
    }
    add('heatSuit', ...heat);

    // Radiation Suit: trefoil badges on chest pocket and pack, plus a dosimeter on the belt
    const badge = () => {
      const g = new THREE.Group();
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.1, 20), toon('#ffe14a'));
      g.add(disc);
      const ink = toon('#2a2140');
      for (let k = 0; k < 3; k++) {
        const w = new THREE.Mesh(new THREE.CircleGeometry(0.085, 6, Math.PI / 2 - Math.PI / 6 + (k * Math.PI * 2) / 3, Math.PI / 3), ink);
        w.position.z = 0.002;
        g.add(w);
      }
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.022, 10), ink);
      dot.position.z = 0.004;
      g.add(dot);
      return g;
    };
    const back = badge();
    back.position.set(0, 0.9, 0.413);
    const front = badge();
    front.position.set(-0.15, 1.0, -0.245);
    front.rotation.y = Math.PI;
    front.scale.setScalar(0.6);
    const meter = new THREE.Mesh(rbox(0.08, 0.12, 0.05, 0.02), toon('#3b3f6b'));
    meter.position.set(0.2, 0.62, -0.2);
    const meterLight = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), toon('#9dff4a', { emissive: '#9dff4a', emissiveIntensity: 1 }));
    meterLight.position.set(0.2, 0.66, -0.23);
    add('radSuit', back, front, meter, meterLight);

    // Gas Suit: filter canisters on the cheeks and a little snout
    const can = toon('#8a6fcb');
    const gas: THREE.Object3D[] = [];
    for (const side of [-1, 1]) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.12, 12), can);
      c.position.set(side * 0.2, 1.24, -0.36);
      c.rotation.set(Math.PI / 2 - 0.5, 0, side * -0.5);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 12), toon('#b8f2a6'));
      cap.position.y = 0.07;
      c.add(cap);
      gas.push(c);
    }
    const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.1, 12), can);
    snout.position.set(0, 1.25, -0.43);
    snout.rotation.x = Math.PI / 2 - 0.3;
    gas.push(snout);
    add('sporeMask', ...gas);
  }

  /** Dress the explorer in a suit: recolours the base suit and shows that suit's add-ons. */
  setSuit(id: SuitId) {
    const look = SUIT_LOOKS[id];
    for (const [r, m] of this.roles) m.material = toon(look[r] as string);
    this.visor.material = toon(look.visor, { emissive: look.visorGlow, emissiveIntensity: 0.5 });
    const eyeMat = toon('#ffffff', { emissive: look.eye, emissiveIntensity: 1 });
    for (const e of this.eyes) e.material = eyeMat;
    this.torso.scale.set(look.puffy, 1, 0.88 * look.puffy);
    for (const [k, g] of this.extras) g.visible = k === id;
  }

  update(dt: number, s: PlayerPose) {
    this.t += dt;
    const moving = s.grounded && !s.swimming ? clamp(s.speed / 6, 0, 1.4) : 0;
    this.air = THREE.MathUtils.lerp(this.air, s.grounded || s.swimming ? 0 : 1, damp(10, dt));
    this.crouch = THREE.MathUtils.lerp(this.crouch, s.crouched ? 1 : 0, damp(12, dt));
    this.swim = THREE.MathUtils.lerp(this.swim, s.swimming ? 1 : 0, damp(6, dt));
    if (moving > 0.05) this.phase += dt * (5 + s.speed * 0.9);
    else if (s.swimming) this.phase += dt * 4;
    else this.phase = THREE.MathUtils.lerp(this.phase, Math.round(this.phase / Math.PI) * Math.PI, damp(8, dt));

    const sw = Math.sin(this.phase);
    const amt = Math.min(1, moving);
    const air = this.air;
    const cr = this.crouch;
    // legs: walk swing (knee bends on the back-swing), tucked in the air, folded when crouching
    for (let i = 0; i < 2; i++) {
      const swing = (i === 0 ? sw : -sw) * amt;
      let hip = THREE.MathUtils.lerp(swing * 0.75, i === 0 ? -0.5 : 0.25, air);
      let knee = THREE.MathUtils.lerp(-0.6 * Math.max(0, -swing), -0.7, air);
      // crouch: thighs forward, knees deeply bent; a little shuffle when sneaking along
      hip = THREE.MathUtils.lerp(hip, CROUCH_HIP + swing * 0.35, cr);
      knee = THREE.MathUtils.lerp(knee, CROUCH_KNEE + Math.max(0, swing) * 0.3, cr);
      this.legs[i].rotation.x = hip;
      this.knees[i].rotation.x = knee;
      this.boots[i].rotation.x = -(hip + knee) * (1 - air * 0.6);
    }
    // arms: counter-swing, flung up in the air, paddling when swimming
    const paddle = Math.sin(this.phase * 1.2) * 1.1 * this.swim;
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const a = this.arms[i];
      a.rotation.x = THREE.MathUtils.lerp(side * sw * 0.7 * amt, -0.3, air) + paddle * side + cr * 0.7;
      a.rotation.z = side * (0.18 + air * 0.9 + this.swim * 0.6 - cr * 0.1);
    }
    // body: bob, lean into the run, gentle idle breathing
    const bob = Math.abs(sw) * 0.06 * amt + Math.sin(this.t * 2.2) * 0.012 * (1 - amt);
    this.body.position.y = bob * (1 - cr * 0.5) - this.swim * 0.95 - cr * CROUCH_DROP;
    this.body.rotation.x = -0.14 * amt * (s.speed > 8 ? 1.6 : 1);
    // crouch: hunch forward with the head tipped up to keep looking ahead
    this.upper.rotation.x = -0.42 * cr;
    this.head.rotation.x = 0.32 * cr;
    this.head.rotation.z = Math.sin(this.t * 1.3) * 0.04 * (1 - amt) + sw * 0.03 * amt;
    // jet flames flicker
    for (const f of this.flames) {
      f.visible = s.jetting;
      if (s.jetting) f.scale.set(0.28 + Math.random() * 0.08, 0.5 + Math.random() * 0.2, 1);
    }
  }
}
