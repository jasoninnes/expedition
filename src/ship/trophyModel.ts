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
  sys.add(new THREE.Mesh(new THREE.SphereGeometry(0.036, 16, 12), holoMat(t.sun, 1)));
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: t.sun, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.scale.setScalar(0.17);
  sys.add(glow);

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
  g.fillStyle = '#ffffff';
  g.font = 'bold 34px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(t.star, 128, 25);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.0675), new THREE.MeshBasicMaterial({ map: tex, color: HOLO, transparent: true, depthWrite: false }));
  label.position.set(0, 0.036, 0.135);
  root.add(label);
  return { root, orbiters };
}
