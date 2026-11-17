import * as THREE from 'three';
import { toon, addOutline, glowTexture, rbox } from '../core/gfx';

export interface ShipModel {
  root: THREE.Group;
  /** Visual-only child that banks and wobbles. */
  hull: THREE.Group;
  legs: THREE.Group[];
  flames: THREE.Sprite[];
  beacon: THREE.Mesh;
  /** Height of the ship origin above the ground when landed. */
  legHeight: number;
}

/** The main hull: an ellipsoid (radii) centred HULL_Y above the ship's origin (the cabin floor). */
const HULL = new THREE.Vector3(6, 4.2, 15);
const HULL_Y = 1.2;
/** Where the landing legs hang from, let down (ship-local height). */
export const LEG_DOWN = -1.4;

/**
 * A patch of the hull's own surface, lifted a touch (`lift` as a fraction): for windows and trim that hug its curve.
 * Spans ship-local heights y0..y1, and either z0..z1 down one side (side -1 left, +1 right) or, with side 0, the whole
 * front of the nose ahead of z1.
 */
function hullPatch(side: -1 | 0 | 1, y0: number, y1: number, z0: number, z1: number, lift: number, mat: THREE.Material): THREE.Mesh {
  const t0 = Math.acos(THREE.MathUtils.clamp((y1 - HULL_Y) / HULL.y, -1, 1));
  const t1 = Math.acos(THREE.MathUtils.clamp((y0 - HULL_Y) / HULL.y, -1, 1));
  const st = Math.sin((t0 + t1) / 2);
  let phiStart: number, phiLen: number;
  if (side === 0) {
    // round the front, from one side to the other (z ahead of z1)
    const a = Math.asin(THREE.MathUtils.clamp(-z1 / HULL.z / st, -1, 1));
    phiStart = Math.PI + a;
    phiLen = Math.PI - 2 * a;
  } else {
    // sphere param: x = -cos(phi)·sinθ, z = sin(phi)·sinθ, so the left side is phi near 0 and the right near π
    const a0 = Math.asin(z0 / HULL.z / st), a1 = Math.asin(z1 / HULL.z / st);
    phiStart = side < 0 ? a0 : Math.PI - a1;
    phiLen = a1 - a0;
  }
  const g = new THREE.SphereGeometry(1, 48, 8, phiStart, phiLen, t0, t1 - t0);
  g.scale(HULL.x * (1 + lift), HULL.y * (1 + lift), HULL.z * (1 + lift));
  const m = new THREE.Mesh(g, mat);
  m.position.y = HULL_Y;
  return m;
}

/**
 * Which side of the ship the airlock is on: -1 port (left, facing forward) or 1 starboard (right). The stateroom is on the
 * other side. The cabin inside, the hull, docking at the station, stepping outside and the pets' paths all follow this.
 */
export const AIRLOCK_SIDE: -1 | 1 = -1;

/** Where the airlock hatch sits on the hull (on the airlock's side, in line with the airlock inside), and which way it faces. */
export const AIRLOCK = (() => {
  const at = new THREE.Vector3(0, 1.25, 2.5);
  at.x = AIRLOCK_SIDE * HULL.x * Math.sqrt(1 - ((at.y - HULL_Y) / HULL.y) ** 2 - (at.z / HULL.z) ** 2);
  const normal = new THREE.Vector3(at.x / HULL.x ** 2, (at.y - HULL_Y) / HULL.y ** 2, at.z / HULL.z ** 2).normalize();
  return { at, normal };
})();

/** How far the hatch's front (its handle and clamps) stands out from where it's mounted, at full size. */
export const HATCH_DEPTH = 0.3;

/** A round airlock hatch, 1 m in radius and facing +Z: clamps, a handle, and a lit porthole. (The station's port has them too.) */
export function airlockHatch(): THREE.Group {
  const orange = toon('#ff9f5a');
  const dark = toon('#3b3f6b');
  const hatch = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.36, 40).rotateX(Math.PI / 2), orange);
  disc.position.z = 0.04;
  addOutline(disc, 0.06);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(1.07, 0.09, 8, 40), dark);
  collar.position.z = 0.12;
  const port = new THREE.Mesh(new THREE.CircleGeometry(0.2, 24), toon('#ffe9a8', { emissive: '#ffd47a', emissiveIntensity: 0.8 }));
  port.position.set(0, 0.35, 0.23);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.05, 8, 24), dark);
  rim.position.set(0, 0.35, 0.24);
  hatch.add(disc, collar, port, rim);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const clamp = new THREE.Mesh(rbox(0.18, 0.3, 0.14, 0.04), toon('#9aa3c7'));
    clamp.position.set(Math.cos(a) * 1.02, Math.sin(a) * 1.02, 0.24);
    clamp.rotation.z = a - Math.PI / 2;
    hatch.add(clamp);
  }
  const handle = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.5, 4, 8).rotateZ(Math.PI / 2), dark);
  handle.position.set(0, -0.2, 0.32);
  hatch.add(handle);
  return hatch;
}

/** A chunky, friendly ship: pearl-white hull, a wraparound cockpit window, two engine pods. Forward = -Z. */
export function buildShip(): ShipModel {
  const root = new THREE.Group();
  const hull = new THREE.Group();
  root.add(hull);
  const white = toon('#f7f8fc');
  const orange = toon('#ff9f5a');
  const teal = toon('#5fd0cf');
  const dark = toon('#3b3f6b');

  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), white);
  body.scale.copy(HULL);
  body.position.y = HULL_Y;
  addOutline(body, 0.25);
  hull.add(body);
  // belly stripe + nose cap
  const stripe = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 8, 48), orange);
  stripe.scale.set(6.05, 4.25, 1);
  stripe.position.set(0, 1.2, 0.6); // the stripes frame the airlock hatch (and the stateroom window opposite it)
  hull.add(stripe);
  const stripe2 = stripe.clone();
  stripe2.position.z = 4.5;
  stripe2.scale.set(5.78, 4.06, 1); // the hull is a little narrower back here
  stripe2.material = teal;
  hull.add(stripe2);

  // everything below lines up with the cabin inside (see interior.ts): the same heights, the same places
  // cockpit: a curved strip of glass wrapping round the nose, at the height of the window band inside
  const glass = new THREE.MeshToonMaterial({ color: '#8fe0ff', emissive: '#3a9fd0', emissiveIntensity: 0.35, transparent: true, opacity: 0.88, gradientMap: white.gradientMap });
  hull.add(hullPatch(0, 0.62, 3.23, 0, -7.2, 0.006, orange));
  hull.add(hullPatch(0, 0.85, 3.0, 0, -7.5, 0.012, glass));
  const shine = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55 });
  hull.add(hullPatch(0, 2.55, 2.7, 0, -12.4, 0.016, shine));
  // the cabin windows: rectangles, warm with the light inside, in orange frames
  const lit = toon('#ffe9a8', { emissive: '#ffd47a', emissiveIntensity: 0.8 });
  // (science on the left and galley on the right, up front; the stateroom behind, on the side away from the airlock)
  for (const [side, z0, z1] of [[-1, -4.2, -0.8], [-AIRLOCK_SIDE as -1 | 1, 1.0, 4.2], [1, -4.2, -0.8]] as const) {
    hull.add(hullPatch(side, 0.82, 2.68, z0 - 0.18, z1 + 0.18, 0.006, orange));
    hull.add(hullPatch(side, 1.0, 2.5, z0, z1, 0.012, lit));
  }
  // the airlock hatch: round, with clamps and a porthole, just like inside
  const hatch = airlockHatch();
  hatch.position.copy(AIRLOCK.at);
  hatch.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), AIRLOCK.normal);
  hull.add(hatch);

  // wings + engine pods
  const flames: THREE.Sprite[] = [];
  for (const side of [-1, 1]) {
    // (the root runs well into the hull, which narrows towards the back)
    const wing = new THREE.Mesh(rbox(6, 0.5, 4, 0.25), white);
    wing.position.set(side * 7, 0.26, 7); // (wings and pods sit aft of the airlock, clear of the station's gangway)
    wing.rotation.z = side * -0.12;
    addOutline(wing, 0.15);
    hull.add(wing);
    const pod = new THREE.Mesh(new THREE.CapsuleGeometry(1.5, 5, 8, 16), white);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(side * 10, 0.6, 8);
    addOutline(pod, 0.15);
    hull.add(pod);
    const band = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.18, 8, 24), orange);
    band.position.set(side * 10, 0.6, 6.5);
    hull.add(band);
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.4, 0.8, 20), dark);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(side * 10, 0.6, 12.2);
    hull.add(nozzle);
    const glow = new THREE.Mesh(new THREE.CircleGeometry(1.0, 20), toon('#8ff6ff', { emissive: '#5fe6ff', emissiveIntensity: 1.2 }));
    glow.position.set(side * 10, 0.6, 12.62);
    hull.add(glow);
    const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#7ff0ff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    flame.position.set(side * 10, 0.6, 14);
    flame.scale.set(3, 3, 1);
    hull.add(flame);
    flames.push(flame);
  }
  // tail fin + antenna with a blinking light
  const fin = new THREE.Mesh(rbox(0.6, 3.2, 3.8, 0.3), white);
  fin.position.set(0, 5.6, 9.2);
  fin.rotation.x = -0.35;
  addOutline(fin, 0.12);
  hull.add(fin);
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2, 6), dark);
  ant.position.set(0, 6.0, -1);
  hull.add(ant);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 10), toon('#ff6f91', { emissive: '#ff3f6f', emissiveIntensity: 1 }));
  beacon.position.set(0, 7.1, -1);
  hull.add(beacon);

  // landing legs
  const legs: THREE.Group[] = [];
  for (const [x, z] of [[-4, -7], [4, -7], [-4.5, 7], [4.5, 7]] as const) {
    const leg = new THREE.Group();
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 2.2, 8), dark);
    strut.position.y = -1.1;
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), orange);
    foot.position.y = -2.2;
    leg.add(strut, foot);
    // tucked away, the leg rises until its foot is just inside the hull above it
    const up = HULL_Y - HULL.y * Math.sqrt(1 - (x / HULL.x) ** 2 - (z / HULL.z) ** 2) + 0.15 + 2.2;
    leg.userData = { strut, foot, up }; // the ship stretches the strut to reach uneven ground
    leg.position.set(x, LEG_DOWN, z);
    hull.add(leg);
    legs.push(leg);
  }

  return { root, hull, legs, flames, beacon, legHeight: 3.6 };
}
