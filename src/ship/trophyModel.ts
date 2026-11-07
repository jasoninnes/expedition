import * as THREE from 'three';
import { glowTexture } from '../core/gfx';
import type { Trophy } from '../game/progress';

/** Pale teal, to give everything in a hologram the same projected look. */
const HOLO = new THREE.Color('#9ff6ff');

/** Solid little globes, so each system keeps its colours (added light would turn them all white). */
const holoMat = (color: string, opacity = 0.9) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).lerp(HOLO, 0.2), transparent: true, opacity });

/**
 * A finished system in miniature, about 40 cm across: its star and every world on its orbit, floating above a little projector, with
 * the star's name below. `orbiters` turn as the game runs.
 */
export function buildTrophy(t: Trophy): { root: THREE.Group; orbiters: { pivot: THREE.Object3D; rate: number }[] } {
  const root = new THREE.Group();
  const orbiters: { pivot: THREE.Object3D; rate: number }[] = [];
  // the shaft of light it's projected on
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.07, 0.15, 24, 1, true), new THREE.MeshBasicMaterial({ color: HOLO, transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  beam.position.y = 0.09;
  root.add(beam);

  const sys = new THREE.Group();
  sys.position.y = 0.2;
  sys.rotation.x = 0.42;
  root.add(sys);
  const glow = (color: string, size: number, x = 0) => {
    const g = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
    g.scale.setScalar(size);
    g.position.x = x;
    return g;
  };
  const star = (color: string, r: number, x = 0) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), holoMat(color, 1));
    m.position.x = x;
    return m;
  };
  // the same kind of star as the real thing
  if (t.kind === 'binary') {
    const pair = new THREE.Group();
    pair.add(star('#ffe9a8', 0.026, -0.024), glow('#ffd27a', 0.11, -0.024), star('#bfe0ff', 0.018, 0.034), glow('#8fc4ff', 0.09, 0.034));
    sys.add(pair);
    orbiters.push({ pivot: pair, rate: 1.4 });
  } else if (t.kind === 'blackHole') {
    const disc = new THREE.Mesh(new THREE.RingGeometry(0.028, 0.058, 32), new THREE.MeshBasicMaterial({ color: '#ffb08a', transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
    disc.rotation.x = Math.PI / 2;
    sys.add(new THREE.Mesh(new THREE.SphereGeometry(0.028, 16, 12), new THREE.MeshBasicMaterial({ color: '#0a0614' })), disc, glow('#b48aff', 0.15));
  } else if (t.kind === 'redDwarf') {
    sys.add(star('#ff7a4a', 0.042), glow('#ff5a3a', 0.2));
  } else {
    sys.add(star(t.sun, 0.036), glow(t.sun, 0.17));
    if (t.kind === 'nebula') sys.add(glow('#d86fff', 0.42), glow('#5f8fff', 0.3, 0.06));
  }

  t.worlds.forEach((w, i) => {
    const radius = THREE.MathUtils.lerp(0.075, 0.195, t.worlds.length > 1 ? i / (t.worlds.length - 1) : 0.5);
    const path = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(Array.from({ length: 48 }, (_, k) => {
        const a = (k / 48) * Math.PI * 2;
        return new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius);
      })),
      new THREE.LineBasicMaterial({ color: HOLO, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    sys.add(path);
    const pivot = new THREE.Group();
    pivot.rotation.y = i * 2.4;
    const world = new THREE.Mesh(new THREE.SphereGeometry(0.015, 12, 10), holoMat(w.color, 1));
    world.position.x = radius;
    pivot.add(world);
    if (w.rings) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.021, 0.029, 24), new THREE.MeshBasicMaterial({ color: HOLO, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
      ring.rotation.x = Math.PI / 2 - 0.3;
      world.add(ring);
    }
    if (w.moon) {
      const moon = new THREE.Mesh(new THREE.SphereGeometry(0.005, 8, 6), holoMat('#ffffff', 1));
      moon.position.set(0.026, 0.006, 0);
      world.add(moon);
    }
    sys.add(pivot);
    orbiters.push({ pivot, rate: 0.9 / Math.pow(radius / 0.075, 1.5) });
  });

  // its name on the shelf
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 48;
  const g = c.getContext('2d')!;
  g.font = 'bold 34px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // a dark outline round the letters, so the name stands out from the hologram's glow behind it
  g.lineJoin = 'round';
  g.lineWidth = 8;
  g.strokeStyle = '#1a1438';
  g.strokeText(t.star, 128, 25);
  g.fillStyle = '#ffffff';
  g.fillText(t.star, 128, 25);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.0675), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  label.position.set(0, 0.036, 0.135);
  root.add(label);
  return { root, orbiters };
}
