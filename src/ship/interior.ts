import * as THREE from 'three';
import { toon, rbox, addOutline, colored, merge, mat } from '../core/gfx';
import { Rng } from '../core/rng';
import { SUITS, type ItemId, type SuitId } from '../game/items';
import type { Trophy } from '../game/progress';
import { buildTrophy } from './trophyModel';
import { PlayerModel } from '../player/playerModel';
import { AIRLOCK_SIDE } from './shipModel';

/** The airlock room's side; the stateroom is on the other. Everything at the back of the cabin is laid out with x times this. */
const S = AIRLOCK_SIDE;

/** Floor-plan collision box; `h` is the height of furniture (walls are full height). */
export interface Box2 { minX: number; maxX: number; minZ: number; maxZ: number; h?: number; off?: boolean }

export interface Interactable {
  id: string;
  pos: THREE.Vector3;
  radius: number;
  label: () => string;
  action: () => void;
  /** When present and false, the station can't be focused (e.g. gear you don't own yet). */
  enabled?: () => boolean;
}

/** A pinned hint as shown on the science room's cards. */
export interface PinCard { icon: string; title: string; clue: string }

/** The one soft, pale-yellow colour used for all the trim lighting, and how strongly it shows. */
const LIGHT = '#fff0c2';
/** How deep the cockpit's curved console is. */
const DASH = 0.9;
const LIGHT_OPACITY = 0.55;

/** Interior layout constants (ship-local; floor at y=0, forward = -Z). */
export const INT = {
  W: 4, // half-width
  /** The cockpit's rounded nose: a half-ellipse (half-width W, depth noseB) in front of z = noseZ. */
  noseZ: -7.5,
  noseB: 3.5,
  front: -11, // tip of the nose
  back: 9,
  ceil: 3.2,
  seat: new THREE.Vector3(0, 0, -8.4),
  airlockInside: new THREE.Vector3(2.6 * S, 0, 2.5),
  start: new THREE.Vector3(0, 0, -3.5),
  /** Bio Reconstructor pod (science room corner) and the aquarium that comes with it. */
  pod: new THREE.Vector3(-2.05, 0, -4.35),
  tank: new THREE.Vector3(-3.4, 0, -0.55),
  tankWater: 1.0,
};

/** The walkable inside of the ship: rooms, furniture, stations. Lives in its own scene. */
export class Interior {
  readonly scene = new THREE.Scene();
  readonly root = new THREE.Group();
  /** Pets and what goes with them. They don't count as blocking the view (see viewRays), so even a crowd costs nothing there. */
  readonly petLayer = new THREE.Group();
  readonly walls: Box2[] = [];
  readonly interactables: Interactable[] = [];
  private holo: THREE.Mesh;
  private plants: THREE.Group[] = [];
  private photoFrame!: THREE.Mesh;
  private photoPic!: THREE.Mesh;
  private photoUrl: string | null = null;
  /** The projector at each place in the trophy cabinet, and the trophies on them. */
  private trophyPads: THREE.Mesh[] = [];
  private trophyModels: THREE.Group[] = [];
  private trophyOrbiters: { pivot: THREE.Object3D; rate: number }[] = [];
  private gear = new Map<ItemId, THREE.Object3D>();
  private screens: THREE.MeshToonMaterial[] = [];
  readonly windowGlass: THREE.Mesh[] = [];
  /** Suit locker mannequins, one per suit (shown when owned and not being worn). */
  private mannequins = new Map<SuitId, PlayerModel>();
  private blinkers: { m: THREE.Mesh; rate: number; phase: number }[] = [];
  // main lighting (switched off together), and the trim glow that dims with it
  private amb!: THREE.AmbientLight;
  private sun!: THREE.DirectionalLight;
  private roomLights: THREE.PointLight[] = [];
  private stripMat!: THREE.MeshToonMaterial;
  private trimMats: { m: THREE.Material; base: number }[] = [];
  private toggles: THREE.Object3D[] = [];
  private podGlow: THREE.MeshToonMaterial[] = [];
  private podPulseUntil = 0;
  private labSolids: Box2[] = [];
  /** Cards above the science window showing the pinned hints. */
  private pinCards: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture }[] = [];
  private lastPins: PinCard[] = [];
  // the science station's hologram: a globe, or (when you're close) your photos, one after another
  private holoCard!: THREE.Mesh;
  private holoMat!: THREE.ShaderMaterial;
  private holoBeam!: THREE.Mesh;
  private holoTex = new Map<string, THREE.Texture>();
  private holoUrl: string | null = null;
  private holoNear = false;
  private holoMix = 0;
  private holoNext = 0;
  private holoSwapT = -9;
  private holoT = 0;
  private holoEye = new THREE.Vector3();
  /** Thumbnails the hologram can show (your camera roll and catalog). */
  holoSource: (() => string[]) | null = null;
  lightsOn = true;

  constructor() {
    this.scene.add(this.root);
    this.root.add(this.petLayer);
    this.root.matrixAutoUpdate = false;
    this.amb = new THREE.AmbientLight('#ffe8d6', 0.55);
    this.scene.add(this.amb);
    this.sun = new THREE.DirectionalLight('#ffffff', 0.5);
    this.sun.position.set(0.3, 1, 0.2);
    this.root.add(this.sun, this.sun.target);

    const floor = toon('#d8c8b8');
    const wallM = toon('#f7f1ea');
    const trim = toon('#ffb36b');
    const teal = toon('#5fd0cf');
    const navy = toon('#3b3f6b');
    const W = INT.W;

    // floor + ceiling
    const flatLen = INT.back - INT.noseZ + 0.1;
    const flatMid = (INT.back + INT.noseZ - 0.1) / 2;
    const fl = new THREE.Mesh(rbox(W * 2, 0.2, flatLen, 0.08), floor);
    fl.position.set(0, -0.1, flatMid);
    this.root.add(fl);
    const rug = new THREE.Mesh(rbox(2.2, 0.03, 9.6, 0.01), toon('#b9a3d9'));
    rug.position.set(0, 0.01, 0);
    this.root.add(rug);
    const ce = new THREE.Mesh(rbox(W * 2, 0.2, flatLen, 0.08), wallM);
    ce.position.set(0, INT.ceil + 0.1, flatMid);
    this.root.add(ce);
    // ceiling light strips
    this.stripMat = toon('#fff6d8', { emissive: '#fff0c0', emissiveIntensity: 0.8 }).clone();
    for (const x of [-2.6, 0, 2.6]) {
      const strip = new THREE.Mesh(rbox(0.3, 0.05, 15, 0.02), this.stripMat);
      strip.position.set(x, INT.ceil - 0.02, 0);
      this.root.add(strip);
    }

    // --- walls (with window and door openings) ---
    // outer walls: the science window (left) and galley window (right) up front; behind them, the stateroom's window on one
    // side and the little gap behind the airlock hatch's porthole on the other
    const frontWindow = { a: -4.2, b: -0.8, y0: 1.0, y1: 2.5 };
    const stateroomWindow = { a: 1.0, b: 4.2, y0: 1.0, y1: 2.5 };
    const hatchGap = { a: 2.27, b: 2.73, y0: 1.37, y1: 1.83 };
    this.wall('x', -W, INT.noseZ, INT.back, [frontWindow, S > 0 ? stateroomWindow : hatchGap], wallM);
    this.wall('x', W, INT.noseZ, INT.back, [frontWindow, S > 0 ? hatchGap : stateroomWindow], wallM);
    this.wall('z', INT.back, -W, W, [], wallM);
    // corridor walls with doorways
    this.wall('x', -1.2, -5, 5, [{ a: -3.6, b: -1.4, y0: 0, y1: 2.5 }, { a: 1.4, b: 3.6, y0: 0, y1: 2.5 }], wallM);
    this.wall('x', 1.2, -5, 5, [{ a: -3.6, b: -1.4, y0: 0, y1: 2.5 }, { a: 1.4, b: 3.6, y0: 0, y1: 2.5 }], wallM);
    // room dividers
    this.wall('z', -5, -W, -1.2, [], wallM);
    this.wall('z', -5, 1.2, W, [], wallM);
    this.wall('z', 0, -W, -1.2, [], wallM);
    this.wall('z', 0, 1.2, W, [], wallM);
    this.wall('z', 5, -W, -1.2, [], wallM);
    this.wall('z', 5, 1.2, W, [], wallM);
    // trim around the cockpit opening
    const arch = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.08, 6, 24, Math.PI), trim);
    arch.position.set(0, 2.45, -5);
    this.root.add(arch);

    // glass for windows
    const glassMat = new THREE.MeshBasicMaterial({ color: '#bfe8ff', transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
    const glass = (w: number, h: number, x: number, y: number, z: number, ry: number) => {
      const g = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glassMat);
      g.position.set(x, y, z);
      g.rotation.y = ry;
      this.root.add(g);
      this.windowGlass.push(g);
    };
    glass(3.4, 1.5, -W, 1.75, -2.5, Math.PI / 2);
    glass(3.2, 1.5, -W * S, 1.75, 2.6, Math.PI / 2);
    glass(3.4, 1.5, W, 1.75, -2.5, Math.PI / 2);
    // window frames
    for (const [x, z, len] of [[-W, -2.5, 3.4], [-W * S, 2.6, 3.2], [W, -2.5, 3.4]]) {
      const fr = new THREE.Mesh(rbox(0.3, 0.12, len + 0.2, 0.05), trim);
      fr.position.set(x * 0.98, 0.98, z);
      this.root.add(fr);
      const fr2 = fr.clone();
      fr2.position.y = 2.52;
      this.root.add(fr2);
    }

    // --- cockpit: a rounded nose with a big wraparound window, like the bubble canopy outside ---
    this.buildNose(wallM, floor, trim, glassMat);
    this.buildPilotChair(navy);
    this.buildConsolePanels();

    // --- science station (left front) ---
    const desk = new THREE.Mesh(rbox(1.0, 0.9, 3.0, 0.15), wallM);
    desk.position.set(-3.45, 0.45, -2.5);
    this.root.add(desk);
    this.solid(-W, -2.9, -4, -1);
    this.buildPinCards(trim);
    this.holo = new THREE.Mesh(new THREE.IcosahedronGeometry(0.35, 2), toon('#8fd3ff', { emissive: '#4fb6ff', emissiveIntensity: 0.6, transparent: true, opacity: 0.8 }));
    this.holo.position.set(-3.3, 1.5, -2.5);
    this.root.add(this.holo);
    const proj = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 0.1, 16), teal);
    proj.position.set(-3.3, 0.95, -2.5);
    this.root.add(proj);
    this.buildPhotoHolo();

    // --- galley (right front) ---
    const counter = new THREE.Mesh(rbox(0.9, 1.0, 3.6, 0.12), toon('#fff7ee'));
    counter.position.set(3.5, 0.5, -2.6);
    this.root.add(counter);
    this.solid(3.0, W, -4.6, -0.6);
    const kettle = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), trim);
    kettle.position.set(3.5, 1.2, -1.4);
    this.root.add(kettle);
    for (let i = 0; i < 3; i++) {
      const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.07, 0.16, 10), toon(['#ff8fa3', '#9fe8d0', '#ffd59e'][i]));
      mug.position.set(3.5, 1.08, -3.6 + i * 0.25);
      this.root.add(mug);
    }
    // hydroponics rack along the front divider
    const rack = new THREE.Mesh(rbox(2.6, 0.3, 0.7, 0.1), toon('#9a6b4f'));
    rack.position.set(2.6, 0.9, -4.5);
    this.root.add(rack);
    const growLight = new THREE.Mesh(rbox(2.6, 0.06, 0.5, 0.03), toon('#ff9ff0', { emissive: '#ff7fe0', emissiveIntensity: 0.9 }));
    growLight.position.set(2.6, 2.4, -4.5);
    this.root.add(growLight);
    this.solid(1.3, W, -5, -4.1);
    for (let i = 0; i < 4; i++) {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.13, 0.25, 10), toon('#e8865a'));
      pot.position.set(1.7 + i * 0.6, 1.17, -4.5);
      this.root.add(pot);
      const plant = new THREE.Group();
      plant.position.set(1.7 + i * 0.6, 1.3, -4.5);
      const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 1), toon('#6cc46e'));
      leaves.position.y = 0.2;
      plant.add(leaves);
      for (let k = 0; k < 3; k++) {
        const berry = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), toon('#ff4f7a'));
        berry.position.set(Math.cos(k * 2.1) * 0.2, 0.2 + (k % 2) * 0.1, Math.sin(k * 2.1) * 0.2);
        berry.name = 'berry';
        plant.add(berry);
      }
      plant.visible = false;
      this.root.add(plant);
      this.plants.push(plant);
    }
    const table = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.08, 20), toon('#fff7ee'));
    table.position.set(2.2, 0.8, -2.2);
    const tleg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.2, 0.8, 8), navy);
    tleg.position.set(2.2, 0.4, -2.2);
    this.root.add(table, tleg);
    this.solid(1.7, 2.7, -2.7, -1.7);

    // --- stateroom (rear, opposite the airlock) ---
    // (the back rooms are written as if the airlock were on the right; S mirrors them)
    const bed = new THREE.Mesh(rbox(1.6, 0.5, 3.0, 0.2), toon('#ffffff'));
    bed.position.set(-3.1 * S, 0.35, 2.6);
    const blanket = new THREE.Mesh(rbox(1.65, 0.12, 2.0, 0.08), toon('#b8c6ff'));
    blanket.position.set(-3.1 * S, 0.62, 3.0);
    const pillow = new THREE.Mesh(rbox(1.0, 0.2, 0.55, 0.1), toon('#ffd6e8'));
    pillow.position.set(-3.1 * S, 0.7, 1.5);
    this.root.add(bed, blanket, pillow);
    this.solidBack(-W, -2.25, 1.0, 4.2);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), toon('#fff1a8', { emissive: '#ffe27a', emissiveIntensity: 1 }));
    lamp.position.set(-3.7 * S, 1.2, 0.5);
    this.root.add(lamp);
    this.buildTrophyCabinet();
    // one big photo on the stateroom's back wall (facing -Z), centred on the wall above the foot of the bed
    this.photoFrame = new THREE.Mesh(rbox(1, 1, 0.05, 0.02), toon('#ffffff'));
    this.photoFrame.position.set(-2.6 * S, 1.65, 4.88);
    this.photoPic = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#d8d0e8' }));
    this.photoPic.position.set(-2.6 * S, 1.65, 4.85);
    this.photoPic.rotation.y = Math.PI;
    this.photoPic.visible = false;
    this.root.add(this.photoFrame, this.photoPic);
    this.fitPhoto(1.6);

    // --- airlock (rear, on the airlock's side) ---
    this.buildHatch(navy, glassMat);
    this.solidBack(W - 0.3, W + 1, 1.4, 3.6, null); // (full height, like a wall)
    const stripe1 = new THREE.Mesh(rbox(0.05, 0.1, 1.9, 0.02), toon('#ffd84a', { emissive: '#ffd84a', emissiveIntensity: 0.6 }));
    stripe1.position.set((W - 0.2) * S, 0.05, 2.5);
    this.root.add(stripe1);
    const bench = new THREE.Mesh(rbox(1.4, 0.45, 0.5, 0.1), navy);
    bench.position.set(2.5 * S, 0.22, 4.6);
    this.root.add(bench);
    this.buildLocker(navy, teal);

    // --- cargo hold (rear) ---
    const crate = (x: number, z: number, s: number, c: string) => {
      const m = new THREE.Mesh(rbox(s, s, s, 0.08), toon(c));
      m.position.set(x, s / 2, z);
      this.root.add(m);
      this.solid(x - s / 2, x + s / 2, z - s / 2, z + s / 2);
      return m;
    };
    crate(-3.2, 8.2, 1.1, '#d9b38c');
    crate(-3.2, 7.0, 0.9, '#c9a37c');
    crate(-2.0, 8.3, 0.8, '#e8c8a0');
    crate(3.2, 8.2, 1.1, '#d9b38c');
    const shelf = new THREE.Mesh(rbox(3.0, 0.1, 0.6, 0.03), toon('#9a6b4f'));
    shelf.position.set(0.4, 1.4, 8.6);
    const shelf2 = shelf.clone();
    shelf2.position.y = 2.1;
    this.root.add(shelf, shelf2);
    this.solid(-1.1, 1.9, 8.3, 9);
    // gear displayed on the shelves when owned
    const gearShelf: [ItemId, THREE.Object3D, number, number][] = [
      ['zoomLens', this.prop(new THREE.CylinderGeometry(0.12, 0.15, 0.35, 12), '#3b3f6b', Math.PI / 2), -0.7, 1.55],
      ['uvFilter', this.prop(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 16), '#b06fff', Math.PI / 2, true), -0.1, 1.6],
      ['film24', this.prop(new THREE.CylinderGeometry(0.1, 0.1, 0.2, 10), '#ffd84a'), 0.5, 1.55],
      ['film48', this.prop(new THREE.CylinderGeometry(0.13, 0.13, 0.24, 10), '#ff9a3c'), 0.9, 1.57],
      ['jetpack2', this.prop(new THREE.CapsuleGeometry(0.12, 0.3, 4, 8), '#ff6f91'), 1.4, 1.65],
      ['engine2', this.prop(new THREE.TorusGeometry(0.16, 0.06, 8, 16), '#5fd0cf'), -0.6, 2.3],
      ['engine3', this.prop(new THREE.TorusKnotGeometry(0.12, 0.04, 40, 8), '#ff9fe0', 0, true), 1.6, 2.33],
      ['recall', this.prop(new THREE.ConeGeometry(0.12, 0.35, 10), '#ff6f91', 0, true), 0.2, 2.33],
      ['hydroKit', this.prop(new THREE.SphereGeometry(0.15, 10, 8), '#6cc46e'), 1.0, 2.3],
    ];
    for (const [id, obj, x, y] of gearShelf) {
      obj.position.set(x, y, 8.6);
      obj.visible = false;
      this.root.add(obj);
      this.gear.set(id, obj);
    }

    this.decorate();
    this.buildBioLab(navy);

    // warm room lights
    for (const [x, z, c] of [[0, -8.3, '#fff2dd'], [-2.6, -2.5, '#dff6ff'], [2.6, -2.5, '#ffe6d0'], [-2.6 * S, 2.5, '#ffe0f0'], [2.6 * S, 2.5, '#fff2dd'], [0, 7, '#fff2dd']] as const) {
      const l = new THREE.PointLight(c, 3.5, 7, 1.5);
      l.position.set(x, 2.8, z);
      this.root.add(l);
      this.roomLights.push(l);
    }

    // running lights: dim amber safety lights in the cockpit and the airlock, always on
    const fixture = new THREE.MeshBasicMaterial({ color: '#ffb07a' });
    for (const [x, z] of [[0, -6.6], [3.0 * S, 2.6]] as const) {
      const l = new THREE.PointLight('#ffb07a', 1.1, 6, 1.6);
      l.position.set(x, 2.7, z);
      const puck = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.05, 14), fixture);
      puck.position.set(x, INT.ceil - 0.03, z);
      this.root.add(l, puck);
    }

    // light switches: one in the cockpit (on the divider by the doorway), one beside the airlock door
    this.lightSwitch(-1.7, 1.3, -5.12, Math.PI);
    this.lightSwitch((W - 0.11) * S, 1.3, 4.1, -S * Math.PI / 2);
  }

  /** A wall plate with a little toggle; facing +Z before rotation. */
  private lightSwitch(x: number, y: number, z: number, ry: number) {
    const g = new THREE.Group();
    const plate = new THREE.Mesh(rbox(0.2, 0.3, 0.04, 0.015), toon('#fffaf2'));
    addOutline(plate, 0.01);
    const toggle = new THREE.Mesh(rbox(0.06, 0.12, 0.06, 0.02), toon('#ff8fa3'));
    toggle.position.z = 0.04;
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.018, 10), new THREE.MeshBasicMaterial({ color: '#ffb07a' }));
    dot.position.set(0, 0.11, 0.025);
    g.add(plate, toggle, dot);
    g.position.set(x, y, z);
    g.rotation.y = ry;
    this.root.add(g);
    this.toggles.push(toggle);
  }

  /** Main lights on or off. Off leaves only the amber running lights, the screens and a faint trim glow. */
  setLights(on: boolean) {
    this.lightsOn = on;
    this.amb.intensity = on ? 0.55 : 0.08;
    this.sun.intensity = on ? 0.5 : 0.03;
    for (const l of this.roomLights) l.intensity = on ? 3.5 : 0;
    this.stripMat.emissiveIntensity = on ? 0.8 : 0;
    for (const t of this.trimMats) t.m.opacity = on ? t.base : t.base * 0.25;
    for (const t of this.toggles) t.rotation.x = on ? -0.45 : 0.45;
  }

  /** Bio Reconstructor pod and aquarium (shown once bought). */
  private buildBioLab(navy: THREE.Material) {
    const lab = new THREE.Group();
    const glow = (c: string) => toon(c, { emissive: c, emissiveIntensity: 0.6 }).clone();
    const glass = (c: string, o: number) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide });
    // pod
    const P = INT.pod;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, 0.18, 24), navy);
    base.position.set(P.x, 0.09, P.z);
    addOutline(base, 0.02);
    const pad = new THREE.Mesh(new THREE.CircleGeometry(0.4, 24), glow('#7ff6ff'));
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(P.x, 0.19, P.z);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.6, 24, 1, true), glass('#9fefff', 0.16));
    tube.position.set(P.x, 1.0, P.z);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.52, 0.22, 24), navy);
    cap.position.set(P.x, 1.9, P.z);
    addOutline(cap, 0.02);
    lab.add(base, pad, tube, cap);
    for (const y of [0.55, 1.35]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.035, 8, 32), glow('#7ff6ff'));
      ring.rotation.x = Math.PI / 2;
      ring.position.set(P.x, y, P.z);
      lab.add(ring);
      this.podGlow.push(ring.material as THREE.MeshToonMaterial);
    }
    this.podGlow.push(pad.material as THREE.MeshToonMaterial);
    // a little DNA helix on top
    for (let i = 0; i < 10; i++) {
      for (const side of [0, Math.PI]) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), toon(side ? '#ff8fa3' : '#5fd0cf'));
        b.position.set(P.x + Math.cos(i * 0.7 + side) * 0.12, 2.05 + i * 0.07, P.z + Math.sin(i * 0.7 + side) * 0.12);
        lab.add(b);
      }
    }
    // aquarium
    const T = INT.tank;
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.4, 24), toon('#c99a6b'));
    stand.position.set(T.x, 0.2, T.z);
    addOutline(stand, 0.02);
    const sand = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.06, 24), toon('#f6e6ab'));
    sand.position.set(T.x, 0.43, T.z);
    const water = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.56, 24), glass('#5fc8f0', 0.35));
    water.position.set(T.x, 0.72, T.z);
    const tankGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.72, 24, 1, true), glass('#dff6ff', 0.14));
    tankGlass.position.set(T.x, 0.76, T.z);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.03, 8, 32), navy);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(T.x, 1.12, T.z);
    lab.add(stand, sand, water, tankGlass, rim);
    for (const [dx, h] of [[-0.18, 0.3], [-0.1, 0.22], [0.15, 0.18]] as const) {
      const weed = new THREE.Mesh(new THREE.ConeGeometry(0.04, h, 5), toon('#5fbf5a'));
      weed.position.set(T.x + dx, 0.46 + h / 2, T.z - 0.15);
      lab.add(weed);
    }
    lab.visible = false;
    this.root.add(lab);
    this.gear.set('reconstructor', lab);
    this.labSolids.push(
      { minX: P.x - 0.55, maxX: P.x + 0.55, minZ: P.z - 0.55, maxZ: P.z + 0.55, h: 2.2, off: true },
      { minX: T.x - 0.45, maxX: T.x + 0.45, minZ: T.z - 0.45, maxZ: T.z + 0.45, h: 1.2, off: true },
    );
    this.walls.push(...this.labSolids);
  }

  /** Make the reconstructor pod flare up while it rebuilds a pet. */
  pulsePod(seconds = 2.5) {
    this.podPulseUntil = performance.now() / 1000 + seconds;
  }

  /** Suit locker against the front wall of the airlock room: one mannequin per suit. */
  private buildLocker(navy: THREE.Material, teal: THREE.Material) {
    const frame = toon('#e9e2f2');
    const back = new THREE.Mesh(rbox(2.7, 2.7, 0.1, 0.04), toon('#cfc6e0'));
    back.position.set(2.6 * S, 1.4, 0.16);
    const top = new THREE.Mesh(rbox(2.8, 0.14, 0.8, 0.05), frame);
    top.position.set(2.6 * S, 2.8, 0.5);
    const base = new THREE.Mesh(rbox(2.8, 0.16, 0.8, 0.05), navy);
    base.position.set(2.6 * S, 0.08, 0.5);
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.6, 8), teal);
    rail.rotation.z = Math.PI / 2;
    rail.position.set(2.6 * S, 2.55, 0.45);
    this.root.add(back, top, base, rail);
    for (const x of [1.25, 3.95]) {
      const side = new THREE.Mesh(rbox(0.1, 2.8, 0.8, 0.04), frame);
      side.position.set(x * S, 1.4, 0.5);
      addOutline(side, 0.02);
      this.root.add(side);
    }
    const strip = new THREE.Mesh(rbox(2.6, 0.04, 0.04, 0.01), this.trim(new THREE.MeshBasicMaterial({ color: LIGHT, transparent: true, opacity: LIGHT_OPACITY })));
    strip.position.set(2.6 * S, 2.72, 0.9);
    this.root.add(strip);
    this.solidBack(1.2, INT.W, 0, 0.9, 2.9);
    (['default', ...SUITS] as SuitId[]).forEach((id, i) => {
      const m = new PlayerModel();
      m.setSuit(id);
      m.update(0.016, { speed: 0, grounded: true, crouched: false, jetting: false, swimming: false });
      m.root.scale.setScalar(0.56);
      m.root.position.set((1.62 + i * 0.49) * S, 0.18, 0.5);
      m.root.rotation.y = Math.PI;
      // hanger hook above each slot
      const hook = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 12, Math.PI), navy);
      hook.position.set(m.root.position.x, 2.47, 0.45);
      this.root.add(m.root, hook);
      this.mannequins.set(id, m);
    });
  }

  /** Show the suits you own on the locker's hangers (the one you're wearing is missing, of course). */
  setLocker(owned: Set<ItemId>, worn: SuitId) {
    for (const [id, m] of this.mannequins) m.root.visible = id !== worn && (id === 'default' || owned.has(id));
  }

  /** Sci-fi detailing: panel seams, ceiling ribs, pipes, vents, greebles and soft glowing trim. */
  private decorate() {
    const solid: THREE.BufferGeometry[] = [];
    const glow: THREE.BufferGeometry[] = [];
    const box = new THREE.BoxGeometry(1, 1, 1);
    const cylX = new THREE.CylinderGeometry(1, 1, 1, 10).rotateX(Math.PI / 2); // along Z
    const P = (c: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, geo: THREE.BufferGeometry = box) => solid.push(colored(geo, c, mat(x, y, z, sx, sy, sz)));
    const G = (c: string, x: number, y: number, z: number, sx: number, sy: number, sz: number) => glow.push(colored(box, c, mat(x, y, z, sx, sy, sz)));
    const W = INT.W;

    // floor panel seams
    for (let z = -7.5; z <= 7.5; z += 1.5) P('#b3a394', 0, 0.004, z, W * 2, 0.012, 0.035);
    for (const x of [-2.6, 2.6]) P('#b3a394', x, 0.004, 0, 0.035, 0.012, 18);

    // corridor walls: baseboards, glowing waist line and peach trim, on both faces
    const segs = [[-5, -3.6], [-1.4, 1.4], [3.6, 5]];
    for (const sx of [-1, 1]) {
      for (const [a, b] of segs) {
        const len = b - a, mid = (a + b) / 2;
        for (const face of [-1, 1]) {
          const x = sx * 1.2 + face * 0.11;
          P('#3b3f6b', x, 0.12, mid, 0.03, 0.22, len);
          G(LIGHT, x, 1.0, mid, 0.02, 0.035, len);
          P('#ffb36b', x, 2.55, mid, 0.03, 0.08, len);
        }
      }
      // thin glowing lines tracing the doorway edges on both faces
      for (const [a, b] of [[-3.6, -1.4], [1.4, 3.6]]) {
        const c = LIGHT;
        for (const face of [-1, 1]) {
          const x = sx * 1.2 + face * 0.105;
          G(c, x, 1.25, a + 0.02, 0.025, 2.5, 0.025);
          G(c, x, 1.25, b - 0.02, 0.025, 2.5, 0.025);
          G(c, x, 2.49, (a + b) / 2, 0.025, 0.025, b - a);
        }
      }
      // floor vents
      const vx = sx * 1.085;
      P('#3b3f6b', vx, 0.42, 0, 0.03, 0.42, 0.9);
      for (let k = 0; k < 5; k++) P('#9aa3c7', vx - sx * 0.01, 0.27 + k * 0.075, 0, 0.03, 0.035, 0.8);
      // little status panels by the corridor ends
      for (const z of [-4.3, 4.3]) P('#3b3f6b', vx, 1.5, z, 0.03, 0.55, 0.36);
    }

    // ceiling ribs with lights at the ends
    for (const z of [-7, -2.5, 2.5, 7]) {
      P('#e6ddd2', 0, INT.ceil - 0.07, z, W * 2, 0.14, 0.28);
      for (const x of [-W + 0.15, W - 0.15]) G(LIGHT, x, INT.ceil - 0.15, z, 0.06, 0.04, 0.2);
    }
    // pipes along the ceiling corners, with clamps
    for (const sx of [-1, 1]) {
      // (they stop where the nose curves in)
      const len = INT.back - INT.noseZ - 0.2, mid = (INT.back + INT.noseZ) / 2;
      P('#9aa3c7', sx * 3.72, 2.97, mid, 0.07, 0.07, len, cylX);
      P('#ffb36b', sx * 3.52, 3.06, mid, 0.045, 0.045, len, cylX);
      for (let z = -7; z <= 8; z += 1.8) P('#3b3f6b', sx * 3.68, 3.02, z, 0.13, 0.17, 0.08);
    }
    // overhead switch panel in the cockpit
    P('#3b3f6b', 0, INT.ceil - 0.05, -8.6, 2.4, 0.08, 1.0);
    const rng = new Rng('interior');
    for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) {
      G(LIGHT, -0.95 + i * 0.38, INT.ceil - 0.1, -8.9 + j * 0.3, 0.12, 0.02, 0.08);
    }

    // greebles on the cargo hold's back wall
    for (const [x0, x1, y0, y1] of [[-3.8, -1.4, 1.5, 2.9], [2.0, 3.8, 1.4, 2.9]]) {
      for (let i = 0; i < 14; i++) {
        const w = rng.range(0.15, 0.6), h = rng.range(0.1, 0.45), d = rng.range(0.04, 0.16);
        P(rng.pick(['#c9c0d8', '#3b3f6b', '#9aa3c7', '#ffb36b', '#e6ddd2']), rng.range(x0 + w / 2, x1 - w / 2), rng.range(y0 + h / 2, y1 - h / 2), 8.9 - d / 2, w, h, d);
      }
      for (let i = 0; i < 4; i++) G(LIGHT, rng.range(x0, x1), rng.range(y0, y1), 8.82, 0.08, 0.05, 0.02);
    }

    // airlock: hazard stripes on the floor
    for (let k = 0; k < 9; k++) P(k % 2 ? '#2a2140' : '#ffd84a', 3.55 * S, 0.006, 1.7 + k * 0.2, 0.6, 0.012, 0.2);

    const sm = new THREE.Mesh(merge(solid), toon('#ffffff', { vertexColors: true }));
    // glow is kept soft: semi-transparent, so it blends with the walls rather than blazing
    const gm = new THREE.Mesh(merge(glow), this.trim(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: LIGHT_OPACITY })));
    this.root.add(sm, gm);

    // blinking status lights
    const led = new THREE.SphereGeometry(0.03, 8, 6);
    const ledMat = this.trim(new THREE.MeshBasicMaterial({ color: LIGHT, transparent: true, opacity: 0.75 }));
    for (const sx of [-1, 1]) for (const z of [-4.3, 4.3]) for (let k = 0; k < 3; k++) {
      const m = new THREE.Mesh(led, ledMat);
      m.position.set(sx * 1.065, 1.62 - k * 0.12, z + (k - 1) * 0.06);
      this.root.add(m);
      this.blinkers.push({ m, rate: rng.range(0.6, 2.4), phase: rng.range(0, 6) });
    }

    // static floor light lines along the corridor and into the cockpit
    const lineMat = this.trim(new THREE.MeshBasicMaterial({ color: LIGHT, transparent: true, opacity: 0.4 }));
    const floorLine = (x: number, z0: number, z1: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.05, Math.abs(z1 - z0)).rotateX(-Math.PI / 2), lineMat);
      m.position.set(x, 0.045, (z0 + z1) / 2);
      this.root.add(m);
    };
    for (const x of [-1.04, 1.04]) floorLine(x, 4.9, -4.9);
    for (const x of [-1.7, 1.7]) floorLine(x, -5.1, -9.4);
  }

  /** Register a trim-glow material so it dims when the lights go off. */
  private trim<T extends THREE.Material>(m: T): T {
    this.trimMats.push({ m, base: m.opacity });
    return m;
  }

  private prop(geo: THREE.BufferGeometry, color: string, rx = 0, glow = false): THREE.Mesh {
    const m = new THREE.Mesh(geo, toon(color, glow ? { emissive: color, emissiveIntensity: 0.5 } : {}));
    m.rotation.x = rx;
    addOutline(m, 0.02);
    return m;
  }

  private solid(minX: number, maxX: number, minZ: number, maxZ: number, h = 1.2) {
    this.walls.push({ minX, maxX, minZ, maxZ, h });
  }

  /** A box in one of the back rooms, given as if the airlock were on the right (mirrored to wherever it really is). Null `h`: a wall. */
  private solidBack(x0: number, x1: number, minZ: number, maxZ: number, h: number | null = 1.2) {
    const minX = Math.min(x0 * S, x1 * S), maxX = Math.max(x0 * S, x1 * S);
    this.walls.push(h === null ? { minX, maxX, minZ, maxZ } : { minX, maxX, minZ, maxZ, h });
  }

  /** Build a wall along an axis, leaving rectangular openings. Openings that reach the floor are walkable. */
  private wall(axis: 'x' | 'z', fixed: number, from: number, to: number, openings: { a: number; b: number; y0: number; y1: number; door?: boolean }[], mat: THREE.Material) {
    const T = 0.2;
    const H = INT.ceil;
    const add = (a: number, b: number, y0: number, y1: number) => {
      if (b - a < 0.01 || y1 - y0 < 0.01) return;
      const len = b - a;
      const geo = axis === 'x' ? rbox(T, y1 - y0, len, 0.05) : rbox(len, y1 - y0, T, 0.05);
      const m = new THREE.Mesh(geo, mat);
      const mid = (a + b) / 2;
      if (axis === 'x') m.position.set(fixed, (y0 + y1) / 2, mid);
      else m.position.set(mid, (y0 + y1) / 2, fixed);
      this.root.add(m);
    };
    const collide = (a: number, b: number) => {
      if (axis === 'x') this.walls.push({ minX: fixed - T, maxX: fixed + T, minZ: a, maxZ: b });
      else this.walls.push({ minX: a, maxX: b, minZ: fixed - T, maxZ: fixed + T });
    };
    let cur = from;
    const sorted = [...openings].sort((p, q) => p.a - q.a);
    for (const o of sorted) {
      add(cur, o.a, 0, H);
      collide(cur, o.a);
      if (!o.door) {
        add(o.a, o.b, 0, o.y0);
        add(o.a, o.b, o.y1, H);
      } else add(o.a, o.b, o.y1, H);
      if (o.y0 > 0.1) collide(o.a, o.b);
      cur = o.b;
    }
    add(cur, to, 0, H);
    collide(cur, to);
  }

  /** The cockpit's nose: curved walls with a wraparound window band, half-round floor and ceiling, and the curved console. */
  private buildNose(wallM: THREE.Material, floorM: THREE.Material, trim: THREE.Material, glassMat: THREE.Material) {
    const W = INT.W, Z = INT.noseZ, B = INT.noseB, H = INT.ceil;
    const SILL = 0.85, TOP = 3.0;
    // a slice of the half-ellipse (front half of a cylinder, squashed to the nose's shape)
    const shell = (h: number, y: number, m: THREE.Material, open = true, k = 1) => {
      const g = new THREE.CylinderGeometry(1, 1, h, 64, 1, open, Math.PI / 2, Math.PI);
      g.scale(W * k, 1, B * k);
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(0, y + h / 2, Z);
      this.root.add(mesh);
      return mesh;
    };
    const wallDS = toon('#f7f1ea', { side: THREE.DoubleSide });
    shell(SILL, 0, wallDS);
    shell(H - TOP, TOP, wallDS);
    this.windowGlass.push(shell(TOP - SILL, SILL, glassMat, true, 0.995));
    shell(0.2, -0.2, floorM, false);
    shell(0.2, H, wallM, false);
    // trim along the sill and the top of the window, and a few slim struts
    const along = (y: number, k: number) => new THREE.CatmullRomCurve3(Array.from({ length: 33 }, (_, i) => {
      const f = (i / 32) * Math.PI;
      return new THREE.Vector3(W * k * Math.cos(f), y, Z - B * k * Math.sin(f));
    }));
    for (const y of [SILL, TOP]) this.root.add(new THREE.Mesh(new THREE.TubeGeometry(along(y, 0.985), 64, 0.06, 6), trim));
    for (const f of [Math.PI / 4, (3 * Math.PI) / 4]) {
      const strut = new THREE.Mesh(rbox(0.1, TOP - SILL, 0.1, 0.03), trim);
      strut.position.set(W * 0.985 * Math.cos(f), (SILL + TOP) / 2, Z - B * 0.985 * Math.sin(f));
      this.root.add(strut);
    }
    // the console: a U hugging the window and running back along both side walls to the cockpit's back wall
    // (shape space: x across the ship, y forward from the start of the nose)
    const back = INT.noseZ + 5; // the cockpit's back wall (z = -5), ends tucked into it
    const sh = new THREE.Shape();
    const N = 48;
    sh.moveTo(W - 0.1, back);
    for (let i = 0; i <= N; i++) {
      const f = (i / N) * Math.PI;
      sh.lineTo((W - 0.1) * Math.cos(f), (B - 0.1) * Math.sin(f));
    }
    sh.lineTo(-(W - 0.1), back);
    sh.lineTo(-(W - DASH), back);
    for (let i = N; i >= 0; i--) {
      const f = (i / N) * Math.PI;
      sh.lineTo((W - DASH) * Math.cos(f), (B - DASH) * Math.sin(f));
    }
    sh.lineTo(W - DASH, back);
    const dg = new THREE.ExtrudeGeometry(sh, { depth: 0.8, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2, curveSegments: 4 });
    dg.rotateX(-Math.PI / 2);
    const dash = new THREE.Mesh(dg, wallM);
    dash.position.set(0, 0.05, Z);
    this.root.add(dash);
    // its straight runs along the side walls
    this.solid(W - DASH - 0.05, W, Z, -5);
    this.solid(-W, -W + DASH + 0.05, Z, -5);
  }

  /** The pilot's chair: a low bucket seat on a pedestal, with little control panels on its arms. Low enough to see right over. */
  private buildPilotChair(navy: THREE.Material) {
    const g = new THREE.Group();
    const shell = toon('#cfc6e0', { side: THREE.DoubleSide });
    const pad = toon('#e8788e', { side: THREE.DoubleSide });
    const metal = toon('#9aa3c7');
    const led = (c: string) => new THREE.MeshBasicMaterial({ color: c });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      g.add(mesh);
      return mesh;
    };
    // pedestal
    add(new THREE.CylinderGeometry(0.3, 0.4, 0.06, 20), navy, 0, 0.03, 0);
    add(new THREE.CylinderGeometry(0.08, 0.12, 0.34, 12), metal, 0, 0.22, 0);
    add(new THREE.CylinderGeometry(0.22, 0.15, 0.07, 16), navy, 0, 0.41, 0);
    // the seat pan and its cushion
    add(rbox(0.84, 0.1, 0.78, 0.05), shell, 0, 0.48, 0);
    add(rbox(0.66, 0.08, 0.62, 0.04), pad, 0, 0.56, -0.03);
    // the low, curved back wraps round from behind (+Z): an outer shell with padding inside, and a trim along its top edge
    const arc = (r: number, h: number) => new THREE.CylinderGeometry(r, r, h, 20, 1, true, -1.15, 2.3);
    add(arc(0.46, 0.5), shell, 0, 0.72, -0.02);
    add(arc(0.41, 0.4), pad, 0, 0.74, -0.02);
    const top = new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => {
      const a = -1.15 + (i / 8) * 2.3;
      return new THREE.Vector3(Math.sin(a) * 0.46, 0.97, Math.cos(a) * 0.46 - 0.02);
    }));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(top, 20, 0.025, 6), navy));
    // arms, each ending in a little control panel
    for (const side of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.025, 0.03, 0.16, 8), metal, side * 0.47, 0.62, 0.02);
      add(rbox(0.13, 0.05, 0.52, 0.02), metal, side * 0.47, 0.72, -0.06);
      add(rbox(0.1, 0.012, 0.25, 0.004), navy, side * 0.47, 0.75, -0.17);
      for (let i = 0; i < 3; i++) {
        const c = ['#7ff6ff', '#ffd27a', '#ff8fa3'][(i + (side > 0 ? 1 : 0)) % 3];
        add(new THREE.BoxGeometry(0.018, 0.008, 0.018), led(c), side * 0.47 - 0.028, 0.76, -0.25 + i * 0.05);
      }
    }
    // a stubby flight stick on the right, a throttle slider on the left
    add(new THREE.CylinderGeometry(0.009, 0.012, 0.07, 8), metal, 0.485, 0.79, -0.13);
    add(new THREE.SphereGeometry(0.02, 10, 8), led('#ff8fa3'), 0.485, 0.83, -0.13);
    add(new THREE.BoxGeometry(0.012, 0.006, 0.14), metal, -0.45, 0.758, -0.17);
    add(new THREE.BoxGeometry(0.035, 0.018, 0.025), led('#7ff6ff'), -0.45, 0.765, -0.14);
    g.position.copy(INT.seat);
    this.root.add(g);
  }

  /** Flat control panels set into the console's top, so nothing stands up in the way of the view. */
  private buildConsolePanels() {
    const W = INT.W, Z = INT.noseZ, B = INT.noseB;
    const solid: THREE.BufferGeometry[] = [];
    const lights: THREE.BufferGeometry[] = [];
    const displays: THREE.BufferGeometry[] = [];
    const box = new THREE.BoxGeometry(1, 1, 1);
    const disc = new THREE.CylinderGeometry(1, 1, 1, 28);
    const LEDS = ['#7ff6ff', '#ffd27a', '#ff8fa3', '#9fffa8'];
    const rng = new Rng('console');
    const TOP = 0.9;
    type Put = (to: THREE.BufferGeometry[], c: string, lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, geo?: THREE.BufferGeometry) => void;
    /** One panel: local x runs across it, +z towards the pilot, y up from the console's top. */
    const panel = (x: number, z: number, ry: number, w: number, d: number, fill: (put: Put) => void) => {
      const M = mat(x, TOP, z, 1, 1, 1, 0, ry, 0);
      const put: Put = (to, c, lx, ly, lz, sx, sy, sz, geo = box) => {
        to.push(colored(geo, c, M.clone().multiply(mat(lx, ly, lz, sx, sy, sz))));
      };
      put(solid, '#9aa3c7', 0, 0.006, 0, w + 0.05, 0.012, d + 0.05);
      put(solid, '#3b3f6b', 0, 0.014, 0, w, 0.012, d);
      fill(put);
    };
    /** Rows of little keys, some of them lit. */
    const keys = (put: Put, cx: number, cz: number, cols: number, rows: number) => {
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        const x = cx + (i - (cols - 1) / 2) * 0.085, z = cz + (j - (rows - 1) / 2) * 0.085;
        if (rng.chance(0.4)) put(lights, rng.pick(LEDS), x, 0.026, z, 0.05, 0.012, 0.05);
        else put(solid, rng.pick(['#5a5f8f', '#e6ddd2', '#7a7fa8']), x, 0.028, z, 0.058, 0.016, 0.058);
      }
    };
    /** A row of sliders in their grooves. */
    const sliders = (put: Put, cx: number, cz: number, n: number) => {
      for (let i = 0; i < n; i++) {
        const x = cx + (i - (n - 1) / 2) * 0.09;
        put(solid, '#23264d', x, 0.022, cz, 0.022, 0.004, 0.28);
        put(solid, '#e6ddd2', x, 0.032, cz + rng.range(-0.1, 0.1), 0.06, 0.018, 0.035);
      }
    };
    /** A flat little readout, with a few lines of "data". */
    const readout = (put: Put, cx: number, cz: number, w: number, d: number) => {
      put(displays, '#2f8f96', cx, 0.022, cz, w, 0.004, d);
      for (let i = 0; i < 3; i++) put(lights, '#bff8ff', cx - w * 0.1 + rng.range(-0.02, 0.02), 0.026, cz + (i - 1) * d * 0.26, w * rng.range(0.4, 0.75), 0.002, 0.012);
    };
    // round the curve (angle f along the band; the panels face straight in from it)
    const onArc = (f: number): [number, number, number] => {
      const a = W - 0.5, b = B - 0.5;
      return [a * Math.cos(f), Z - b * Math.sin(f), Math.atan2(-Math.cos(f) / a, Math.sin(f) / b)];
    };
    const mid = Math.PI / 2;
    // the middle panel holds the star chart: a round display with little orbits
    panel(...onArc(mid), 1.7, 0.6, (put) => {
      put(displays, '#245a78', 0, 0.022, 0, 0.26, 0.004, 0.26, disc);
      const ring = (r: number) => new THREE.RingGeometry(r - 0.006, r + 0.006, 36).rotateX(-Math.PI / 2);
      for (const r of [0.08, 0.15, 0.22]) put(lights, '#7ff6ff', 0, 0.026, 0, 1, 1, 1, ring(r));
      put(lights, '#ffd27a', 0, 0.028, 0, 0.022, 0.004, 0.022, disc);
      for (const [r, a] of [[0.08, 0.7], [0.15, 2.6], [0.22, 4.4]] as const) put(lights, '#ff8fa3', Math.cos(a) * r, 0.028, Math.sin(a) * r, 0.014, 0.004, 0.014, disc);
      keys(put, -0.56, 0, 4, 4);
      sliders(put, 0.54, 0, 5);
    });
    panel(...onArc(mid + 0.62), 1.35, 0.6, (put) => { readout(put, -0.32, 0, 0.5, 0.36); keys(put, 0.32, 0, 6, 4); });
    panel(...onArc(mid - 0.62), 1.35, 0.6, (put) => { keys(put, -0.32, 0, 6, 4); readout(put, 0.32, 0, 0.5, 0.36); });
    panel(...onArc(mid + 1.2), 1.1, 0.56, (put) => { sliders(put, -0.24, 0, 4); keys(put, 0.26, 0, 4, 4); });
    panel(...onArc(mid - 1.2), 1.1, 0.56, (put) => { keys(put, -0.26, 0, 4, 4); sliders(put, 0.24, 0, 4); });
    // and along the side runs
    for (const side of [-1, 1]) {
      panel(side * (W - 0.5), -6.25, -side * Math.PI / 2, 2.0, 0.56, (put) => {
        readout(put, -0.62, 0, 0.5, 0.34);
        keys(put, 0.02, 0, 7, 4);
        sliders(put, 0.68, 0, 4);
      });
    }
    this.root.add(new THREE.Mesh(merge(solid), toon('#ffffff', { vertexColors: true })));
    // the lights stay on in the dark, like the cockpit's running lights
    this.root.add(new THREE.Mesh(merge(lights), new THREE.MeshBasicMaterial({ vertexColors: true })));
    const screen = toon('#ffffff', { vertexColors: true, emissive: '#3fb8c0', emissiveIntensity: 0.7 });
    this.screens.push(screen);
    this.root.add(new THREE.Mesh(merge(displays), screen));
    // little dashboard buddy (a bobble-head!)
    const buddy = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), toon('#ffd59e'));
    const [bx, bz] = onArc(0.66);
    buddy.position.set(bx, 1.04, bz);
    this.root.add(buddy);
  }

  /** A round airlock hatch on the outer wall: clamps round the rim, a handle, and a porthole you can see out of. */
  private buildHatch(navy: THREE.Material, glassMat: THREE.Material) {
    const g = new THREE.Group();
    // the hatch faces into the room: local x runs along the wall, local z points in (towards the middle of the ship)
    g.position.set((INT.W - 0.1) * S, 1.25, 2.5);
    g.rotation.y = -S * Math.PI / 2;
    const orange = toon('#ffb36b');
    const R = 1.0, PORT = 0.35, PR = 0.2;
    const disc = new THREE.Shape();
    disc.absarc(0, 0, R, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, PORT, PR, 0, Math.PI * 2, true);
    disc.holes.push(hole);
    const door = new THREE.Mesh(new THREE.ExtrudeGeometry(disc, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2, curveSegments: 48 }), orange);
    door.position.z = 0.02;
    addOutline(door, 0.015);
    // a darker collar round the opening, and the clamps that hold the hatch shut
    const collar = new THREE.Mesh(new THREE.TorusGeometry(R + 0.07, 0.08, 8, 48), navy);
    collar.position.z = 0.05;
    g.add(door, collar);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const clamp = new THREE.Mesh(rbox(0.16, 0.28, 0.12, 0.04), toon('#9aa3c7'));
      clamp.position.set(Math.cos(a) * (R + 0.02), Math.sin(a) * (R + 0.02), 0.17);
      clamp.rotation.z = a - Math.PI / 2;
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.04, 8).rotateX(Math.PI / 2), navy);
      bolt.position.set(0, -0.06, 0.07);
      clamp.add(bolt);
      g.add(clamp);
    }
    // the handle: a chunky bar on two posts, just below the middle
    const bar = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.5, 4, 8).rotateZ(Math.PI / 2), navy);
    bar.position.set(0, -0.2, 0.3);
    g.add(bar);
    for (const x of [-0.24, 0.24]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.18, 8).rotateX(Math.PI / 2), navy);
      post.position.set(x, -0.2, 0.22);
      g.add(post);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.06, 20).rotateX(Math.PI / 2), toon('#ffd84a'));
    hub.position.set(0, -0.2, 0.17);
    g.add(hub);
    // the porthole: a rim and a pane of glass, with the real outside beyond
    const rim = new THREE.Mesh(new THREE.TorusGeometry(PR + 0.02, 0.045, 8, 32), navy);
    rim.position.set(0, PORT, 0.16);
    const pane = new THREE.Mesh(new THREE.CircleGeometry(PR, 32), glassMat);
    pane.position.set(0, PORT, 0.08);
    this.windowGlass.push(pane);
    g.add(rim, pane);
    // a soft glow round the hatch (dims with the lights)
    const glow = new THREE.Mesh(new THREE.TorusGeometry(R + 0.19, 0.025, 6, 64), this.trim(new THREE.MeshBasicMaterial({ color: LIGHT, transparent: true, opacity: LIGHT_OPACITY })));
    glow.position.z = 0.03;
    g.add(glow);
    this.root.add(g);
  }

  /** Three cards hanging above the science window, showing whatever hints you've pinned in the catalog. */
  private buildPinCards(trim: THREE.Material) {
    const rodMat = toon('#9aa3c7');
    // first pin on the left as you face the window
    for (const z of [-1.55, -2.5, -3.45]) {
      const g = new THREE.Group();
      g.position.set(-3.42, 2.74, z);
      g.rotation.set(0.18, Math.PI / 2, 0, 'YXZ');
      const back = new THREE.Mesh(rbox(0.86, 0.56, 0.04, 0.03), trim);
      back.position.z = -0.025;
      addOutline(back, 0.01);
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 320;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.5), new THREE.MeshBasicMaterial({ map: tex }));
      g.add(back, face);
      for (const x of [-0.3, 0.3]) {
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 6), rodMat);
        rod.position.set(x, 0.5, -0.03);
        g.add(rod);
      }
      this.root.add(g);
      this.pinCards.push({ ctx: canvas.getContext('2d')!, tex });
    }
    this.setPins([]);
    // the cards use the game's font: draw them again once it has loaded
    document.fonts?.ready.then(() => this.setPins(this.lastPins));
  }

  /** Show the pinned hints (up to three) on the science room's cards; empty cards invite you to pin some. */
  setPins(pins: PinCard[]) {
    this.lastPins = pins;
    this.pinCards.forEach((card, i) => {
      drawPinCard(card.ctx, pins[i] ?? null);
      card.tex.needsUpdate = true;
    });
  }

  /** The science station's photo hologram: a flickering picture over the projector, with a beam of light under it. */
  private buildPhotoHolo() {
    this.holoMat = new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, time: { value: 0 }, fade: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform sampler2D map; uniform float time; uniform float fade; varying vec2 vUv;
        float box(float a, float b) {
          return smoothstep(a, b, vUv.x) * smoothstep(a, b, 1.0 - vUv.x) * smoothstep(a, b, vUv.y) * smoothstep(a, b, 1.0 - vUv.y);
        }
        void main() {
          vec3 c = texture2D(map, vUv).rgb;
          float l = dot(c, vec3(0.299, 0.587, 0.114));
          // the photo, washed a little towards hologram-blue, with scanlines and a flicker
          vec3 holo = mix(c, vec3(0.3, 0.85, 1.0) * (0.3 + l), 0.35);
          holo *= 0.82 + 0.18 * sin(vUv.y * 240.0 - time * 7.0);
          holo *= 0.92 + 0.08 * sin(time * 41.0) * sin(time * 7.3);
          // a bright rim round the picture
          float inner = box(0.025, 0.06), outer = box(0.0, 0.012);
          float rim = clamp(outer - inner, 0.0, 1.0);
          holo = mix(holo, vec3(0.6, 0.97, 1.0), rim);
          gl_FragColor = vec4(holo, fade * (inner * 0.82 + rim * 0.9));
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.holoMat.opacity = 0.3; // see-through, as far as line-of-sight checks go
    this.holoCard = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.holoMat);
    this.holoCard.position.set(-3.3, 1.58, -2.5);
    this.holoCard.visible = false;
    const beamMat = new THREE.MeshBasicMaterial({ color: '#7ff6ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.holoBeam = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.3, 24, 1, true).rotateX(Math.PI), beamMat);
    this.holoBeam.position.set(-3.3, 1.12, -2.5);
    this.holoBeam.visible = false;
    this.root.add(this.holoCard, this.holoBeam);
  }

  /** Tell the hologram whether you're standing at the science station (and where your eyes are, ship-local). Every frame aboard. */
  holoFocus(near: boolean, eyeLocal: THREE.Vector3) {
    this.holoNear = near;
    this.holoEye.copy(eyeLocal);
  }

  /** Pick another photo for the hologram (not the one showing, if there's a choice). */
  private nextHoloPhoto() {
    const urls = this.holoSource?.() ?? [];
    if (!urls.length) { this.holoUrl = null; return; }
    const pool = urls.length > 1 ? urls.filter((u) => u !== this.holoUrl) : urls;
    const url = pool[Math.floor(Math.random() * pool.length)];
    const show = (tex: THREE.Texture) => {
      this.holoUrl = url;
      this.holoMat.uniforms.map.value = tex;
      const img = tex.image as { width: number; height: number };
      const aspect = img.width / img.height;
      const h = Math.min(0.62, 1.0 / aspect);
      this.holoCard.userData.w = h * aspect;
      this.holoCard.scale.set(h * aspect, h, 1);
      this.holoSwapT = this.holoT;
    };
    const cached = this.holoTex.get(url);
    if (cached) { show(cached); return; }
    new THREE.TextureLoader().load(url, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      if (this.holoTex.size > 40) { const [k, old] = this.holoTex.entries().next().value!; old.dispose(); this.holoTex.delete(k); }
      this.holoTex.set(url, tex);
      if (this.holoNear) show(tex);
    });
  }

  private updatePhotoHolo(t: number) {
    const dt = Math.min(0.1, Math.max(0, t - this.holoT));
    this.holoT = t;
    if (this.holoNear && t >= this.holoNext) { this.holoNext = t + 2.5; this.nextHoloPhoto(); }
    if (!this.holoNear) this.holoNext = 0;
    const want = this.holoNear && this.holoUrl ? 1 : 0;
    this.holoMix += (want - this.holoMix) * Math.min(1, dt * 5);
    const m = this.holoMix;
    // the globe shrinks away as the photos come in
    this.holo.scale.setScalar(Math.max(0.001, 1 - m));
    this.holo.visible = m < 0.99;
    this.holoCard.visible = this.holoBeam.visible = m > 0.01;
    if (!this.holoCard.visible) return;
    // each new photo flickers in, stretched thin for a moment
    const since = t - this.holoSwapT;
    const pop = Math.min(1, since / 0.3);
    this.holoMat.uniforms.time.value = t;
    this.holoMat.uniforms.fade.value = m * pop * (since < 0.3 && Math.sin(since * 90) > 0.3 ? 0.4 : 1);
    this.holoCard.position.y = 1.58 + Math.sin(t * 1.5) * 0.03;
    this.holoCard.rotation.y = Math.atan2(this.holoEye.x - this.holoCard.position.x, this.holoEye.z - this.holoCard.position.z);
    this.holoCard.scale.x = (this.holoCard.userData.w ?? 0.8) * (0.3 + 0.7 * pop);
    (this.holoBeam.material as THREE.MeshBasicMaterial).opacity = m * 0.14;
  }

  register(i: Interactable) {
    this.interactables.push(i);
  }

  setGear(owned: Set<ItemId>) {
    for (const [id, obj] of this.gear) obj.visible = owned.has(id);
    for (const b of this.labSolids) b.off = !owned.has('reconstructor');
    if (owned.has('film48')) this.gear.get('film24')!.visible = true;
  }

  /** stages: 0 = empty, 0..1 growing, 1 = ripe (berries showing). */
  setHydro(enabled: boolean, stages: number[]) {
    this.plants.forEach((p, i) => {
      p.visible = enabled;
      const s = stages[i] ?? 0;
      p.scale.setScalar(0.3 + Math.min(1, s) * 0.7);
      p.children.forEach((c) => { if (c.name === 'berry') c.visible = s >= 1; });
    });
  }

  /**
   * The trophy cabinet: a wall case at the head of the bed, opposite the photo, with a little projector for each finished system.
   * (It hangs above the bed and the lamp, facing into the room.)
   */
  private buildTrophyCabinet() {
    // one shelf, with a place for each of three systems (the wall round it is left bare for now)
    // (low enough that the holograms float at about eye level)
    const cx = -2.37 * S, cy = 1.53, back = 0.22, W_ = 1.4, H_ = 0.56, D = 0.3; // (between the lamp and the door wall; this wall's face is at z = 0.2)
    const wood = toon('#f7f1ea');
    const trim = toon('#ffb36b');
    const inside = new THREE.Mesh(new THREE.BoxGeometry(W_, H_, 0.03), toon('#2f3060'));
    inside.position.set(cx, cy, back);
    this.root.add(inside);
    const board = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material = wood) => {
      const b = new THREE.Mesh(rbox(w, h, d, 0.012), m);
      b.position.set(x, y, z);
      this.root.add(b);
    };
    const z = back + D / 2;
    board(W_ + 0.08, 0.05, D, cx, cy + H_ / 2, z);
    board(W_ + 0.08, 0.05, D, cx, cy - H_ / 2, z);
    board(0.05, H_, D, cx - W_ / 2, cy, z);
    board(0.05, H_, D, cx + W_ / 2, cy, z);
    board(W_ + 0.16, 0.035, D + 0.06, cx, cy + H_ / 2 + 0.04, z + 0.01, trim);
    const padGeo = new THREE.CylinderGeometry(0.07, 0.085, 0.02, 20);
    const padMat = toon('#55598f');
    for (let c = 0; c < 3; c++) {
      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.set(cx + (c - 1) * (W_ / 3), cy - H_ / 2 + 0.048, z);
      this.root.add(pad);
      this.trophyPads.push(pad);
    }
    // (no walking into it)
    this.solid(cx - W_ / 2, cx + W_ / 2, 0, back + D + 0.05, 3);
  }

  /** Put your trophies on show: the newest on the right, the older ones along to its left (the very oldest drop off the end). */
  setTrophies(trophies: Trophy[]) {
    for (const m of this.trophyModels) m.removeFromParent();
    this.trophyModels = [];
    this.trophyOrbiters = [];
    const lit = new THREE.MeshBasicMaterial({ color: '#7ff6ff' });
    const showing = trophies.slice(-this.trophyPads.length);
    showing.forEach((t, i) => {
      const pad = this.trophyPads[this.trophyPads.length - showing.length + i];
      const { root, orbiters } = buildTrophy(t);
      root.position.copy(pad.position);
      this.root.add(root);
      this.trophyModels.push(root);
      this.trophyOrbiters.push(...orbiters);
      pad.material = lit;
    });
  }

  /**
   * Is the cabin's photo a good part of this view, and facing it? Gives a point just in front of it, to check nothing's in the way.
   */
  photoInView(camera: THREE.PerspectiveCamera, camPos: THREE.Vector3): THREE.Vector3 | null {
    const pic = this.photoPic;
    if (!pic.visible) return null;
    pic.updateWorldMatrix(true, false);
    const at = pic.getWorldPosition(new THREE.Vector3());
    const facing = new THREE.Vector3(0, 0, -1).transformDirection(this.root.matrixWorld);
    if (camPos.clone().sub(at).dot(facing) <= 0) return null;
    const onScreen = at.clone().project(camera);
    if (onScreen.z > 1 || Math.abs(onScreen.x) > 0.7 || Math.abs(onScreen.y) > 0.7) return null;
    const size = pic.scale.y / 2 / (at.distanceTo(camPos) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    return size >= 0.18 ? at.addScaledVector(facing, 0.3) : null;
  }

  /** Size the frame to a photo's shape: as wide as fits comfortably on the wall, or as tall. */
  private fitPhoto(aspect: number) {
    const w = Math.min(1.9, 1.45 * aspect);
    this.photoPic.scale.set(w, w / aspect, 1);
    this.photoFrame.scale.set(w + 0.16, w / aspect + 0.16, 1);
  }

  /** Hang a photo (a data or blob URL), or none. */
  setPhoto(url: string | null) {
    this.photoUrl = url;
    if (!url) { this.photoPic.visible = false; return; }
    new THREE.TextureLoader().load(url, (tex) => {
      if (url.startsWith('blob:')) URL.revokeObjectURL(url);
      if (this.photoUrl !== url) { tex.dispose(); return; }
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = this.photoPic.material as THREE.MeshBasicMaterial;
      mat.map?.dispose();
      mat.map = tex;
      mat.color.set('#ffffff');
      mat.needsUpdate = true;
      const img = tex.image as { width: number; height: number };
      this.fitPhoto(img.width / img.height);
      this.photoPic.visible = true;
    });
  }

  update(t: number, shipMatrix: THREE.Matrix4) {
    this.follow(shipMatrix);
    this.holo.rotation.y = t * 0.6;
    this.holo.position.y = 1.5 + Math.sin(t * 1.5) * 0.05;
    this.updatePhotoHolo(t);
    for (const o of this.trophyOrbiters) o.pivot.rotation.y += o.rate * 0.016;
    this.screens.forEach((s, i) => (s.emissiveIntensity = 0.6 + Math.sin(t * 2 + i) * 0.15));
    const pulse = Math.max(0, this.podPulseUntil - performance.now() / 1000);
    for (const m of this.podGlow) m.emissiveIntensity = 0.5 + Math.sin(t * 2) * 0.15 + (pulse > 0 ? 1.5 + Math.sin(t * 25) * 0.8 : 0);
    for (const b of this.blinkers) b.m.visible = Math.sin(t * b.rate * 3 + b.phase) > -0.2;
  }

  /** How far a ray (ship-local) can travel before getting within `pad` of a wall, the floor or the ceiling. For the third-person camera. */
  rayClear(o: THREE.Vector3, d: THREE.Vector3, max: number, pad = 0.25): number {
    let t = max;
    if (d.y > 1e-4) t = Math.min(t, (INT.ceil - pad - o.y) / d.y);
    if (d.y < -1e-4) t = Math.min(t, (0.3 - o.y) / d.y);
    const exit = (p: number, v: number, lo: number, hi: number) => (v > 1e-6 ? (hi - p) / v : v < -1e-6 ? (lo - p) / v : Infinity);
    t = Math.min(t, exit(o.x, d.x, -INT.W + pad, INT.W - pad), exit(o.z, d.z, INT.front + pad, INT.back - pad));
    // the rounded nose: where the ray leaves the half-ellipse, if it leaves through the curved part
    const A = INT.W - pad, B = INT.noseB - pad;
    const ox = o.x / A, oz = (o.z - INT.noseZ) / B, dx = d.x / A, dz = d.z / B;
    const qa = dx * dx + dz * dz;
    if (qa > 1e-9) {
      const qb = ox * dx + oz * dz, disc = qb * qb - qa * (ox * ox + oz * oz - 1);
      if (disc >= 0) {
        const te = (-qb + Math.sqrt(disc)) / qa;
        if (te > 0 && o.z + d.z * te < INT.noseZ) t = Math.min(t, te);
      }
    }
    for (const b of this.walls) {
      if (b.off) continue;
      let t0 = -Infinity, t1 = Infinity;
      for (const [p, v, lo, hi] of [[o.x, d.x, b.minX - pad, b.maxX + pad], [o.z, d.z, b.minZ - pad, b.maxZ + pad]] as const) {
        if (Math.abs(v) < 1e-6) { if (p < lo || p > hi) { t0 = Infinity; break; } continue; }
        const a = (lo - p) / v, c = (hi - p) / v;
        t0 = Math.max(t0, Math.min(a, c));
        t1 = Math.min(t1, Math.max(a, c));
      }
      if (t0 > t1 || t0 < 0 || t0 >= t) continue;
      // furniture only blocks if the ray is still low enough when it gets there
      if (b.h !== undefined && o.y + d.y * t0 > b.h + pad) continue;
      t = t0;
    }
    return Math.max(0, t);
  }

  /**
   * Is there a wall between two points (ship-local)? Furniture doesn't count, and neither does a wall reaching no closer than
   * `slack` to `b`, since some things sit in or on a wall (the photo, the hatch, the light switches).
   */
  wallBetween(a: THREE.Vector3, b: THREE.Vector3, slack = 0.25): boolean {
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) return false;
    for (const w of this.walls) {
      if (w.off || w.h !== undefined) continue;
      // where the line from a to b (0 to 1 along it) is inside this wall's box, if anywhere
      let t0 = 0, t1 = 1, miss = false;
      for (const [p, v, lo, hi] of [[a.x, dx, w.minX, w.maxX], [a.z, dz, w.minZ, w.maxZ]] as const) {
        if (Math.abs(v) < 1e-9) { if (p < lo || p > hi) { miss = true; break; } continue; }
        const u = (lo - p) / v, c = (hi - p) / v;
        t0 = Math.max(t0, Math.min(u, c));
        t1 = Math.min(t1, Math.max(u, c));
      }
      if (!miss && t0 <= t1 && t0 * len < len - slack) return true;
    }
    return false;
  }

  /** Glue the cabin to the ship's current pose (each frame, and before any ray tests made earlier in the frame). */
  follow(shipMatrix: THREE.Matrix4) {
    this.root.matrix.copy(shipMatrix);
    this.root.matrixWorldNeedsUpdate = true;
    this.root.updateMatrixWorld(true);
  }

  /**
   * Line-of-sight tests against the cabin as it stands right now (walls, furniture…; glass and other see-through things
   * don't count, nor do the pets). The tester gives the distance along a world-space ray to the first solid surface, or
   * Infinity if the ray gets out of the ship (through a window).
   */
  viewRays(): (o: THREE.Vector3, d: THREE.Vector3, far: number) => number {
    const solid: THREE.Object3D[] = [];
    for (const child of this.root.children) {
      if (child === this.petLayer) continue;
      child.traverseVisible((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        if (mats.every((m) => m.transparent && m.opacity < 0.6)) return;
        solid.push(o);
      });
    }
    // broad phase: each mesh's box in cabin space (cheap to test); exact triangles only for the few boxes a ray passes through
    const inv = this.root.matrixWorld.clone().invert();
    const rel = new THREE.Matrix4();
    const boxes = solid.map((o) => {
      const g = (o as THREE.Mesh).geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      return g.boundingBox!.clone().applyMatrix4(rel.multiplyMatrices(inv, o.matrixWorld));
    });
    const local = new THREE.Ray();
    const at = new THREE.Vector3();
    const caster = new THREE.Raycaster();
    const near: { o: THREE.Object3D; t: number }[] = [];
    return (o, d, far) => {
      local.origin.copy(o).applyMatrix4(inv);
      local.direction.copy(d).transformDirection(inv);
      near.length = 0;
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        const t = b.containsPoint(local.origin) ? 0 : local.intersectBox(b, at) ? at.distanceTo(local.origin) : Infinity;
        if (t <= far) near.push({ o: solid[i], t });
      }
      near.sort((x, y) => x.t - y.t);
      caster.set(o, d);
      caster.far = far;
      let best = Infinity;
      for (const n of near) {
        if (n.t >= best) break;
        const hit = caster.intersectObject(n.o, false)[0];
        if (hit && hit.distance < best) best = hit.distance;
      }
      return best;
    };
  }

  /** Push a circle (player) out of walls/furniture. */
  collide(p: THREE.Vector3, r: number) {
    for (let iter = 0; iter < 2; iter++) {
      for (const b of this.walls) {
        if (b.off) continue;
        const cx = Math.max(b.minX, Math.min(p.x, b.maxX));
        const cz = Math.max(b.minZ, Math.min(p.z, b.maxZ));
        const dx = p.x - cx, dz = p.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 < r * r) {
          if (d2 > 1e-8) {
            const d = Math.sqrt(d2);
            p.x += (dx / d) * (r - d);
            p.z += (dz / d) * (r - d);
          } else {
            // inside the box: push out along the shallowest axis
            const pushes = [b.maxX - p.x + r, p.x - b.minX + r, b.maxZ - p.z + r, p.z - b.minZ + r];
            const m = Math.min(...pushes);
            if (m === pushes[0]) p.x = b.maxX + r; else if (m === pushes[1]) p.x = b.minX - r; else if (m === pushes[2]) p.z = b.maxZ + r; else p.z = b.minZ - r;
          }
        }
      }
    }
    p.x = Math.max(-INT.W + r, Math.min(INT.W - r, p.x));
    p.z = Math.max(INT.front + r, Math.min(INT.back - r, p.z));
    // in the nose, stay behind the curved console
    if (p.z < INT.noseZ) {
      const A = INT.W - DASH - r, B = INT.noseB - DASH - r;
      const k = Math.hypot(p.x / A, (p.z - INT.noseZ) / B);
      if (k > 1) { p.x /= k; p.z = INT.noseZ + (p.z - INT.noseZ) / k; }
    }
  }
}

/** Draw one pinned-hint card (or an empty one inviting you to pin a hint). */
function drawPinCard(g: CanvasRenderingContext2D, pin: PinCard | null) {
  const W = g.canvas.width, H = g.canvas.height;
  g.clearRect(0, 0, W, H);
  const round = (x: number, y: number, w: number, h: number, r: number) => {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
  };
  const font = (px: number, weight = 500) => `${weight} ${px}px Fredoka, "Trebuchet MS", sans-serif`;
  if (!pin) {
    g.fillStyle = '#efe9f5';
    g.fillRect(0, 0, W, H);
    round(18, 18, W - 36, H - 36, 22);
    g.setLineDash([16, 12]);
    g.lineWidth = 5;
    g.strokeStyle = '#c9bedb';
    g.stroke();
    g.setLineDash([]);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = font(64);
    g.fillText('📌', W / 2, H / 2 - 52);
    g.fillStyle = '#8a80a3';
    g.font = font(36, 600);
    g.fillText('Pin a hint', W / 2, H / 2 + 22);
    g.font = font(28);
    g.fillText('from the Catalog', W / 2, H / 2 + 64);
    return;
  }
  g.fillStyle = '#fffaf2';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#ffe2c4';
  g.fillRect(0, 0, W, 78);
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.font = font(46);
  g.fillText(pin.icon, 22, 41);
  g.fillStyle = '#3b3f6b';
  g.font = font(32, 600);
  g.fillText(clip(g, pin.title.split(' · ')[0] === 'Request' ? pin.title : pin.title.split(' · ')[0], W - 160), 88, 41);
  g.font = font(40);
  g.textAlign = 'right';
  g.fillText('📌', W - 18, 41);
  // the clue, wrapped
  g.textAlign = 'left';
  g.textBaseline = 'top';
  g.fillStyle = '#5a5470';
  g.font = font(32);
  const lines: string[] = [];
  let line = '';
  for (const word of pin.clue.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width > W - 44 && line) { lines.push(line); line = word; }
    else line = next;
  }
  if (line) lines.push(line);
  const MAX = 5;
  if (lines.length > MAX) { lines.length = MAX; lines[MAX - 1] = clip(g, lines[MAX - 1] + '…', W - 44, true); }
  lines.forEach((l, i) => g.fillText(l, 22, 96 + i * 42));
}

/** Shorten text to fit a width, ending in an ellipsis. */
function clip(g: CanvasRenderingContext2D, text: string, width: number, force = false): string {
  if (g.measureText(text).width <= width && !force) return text;
  let t = text.replace(/…$/, '');
  while (t.length > 1 && g.measureText(t + '…').width > width) t = t.slice(0, -1);
  return t + '…';
}
