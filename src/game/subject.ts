import type * as THREE from 'three';
import type { Planet } from '../world/planet';

/** Anything the camera can photograph for a reward. */
export interface Subject {
  readonly kind: 'creature' | 'flora' | 'landmark';
  readonly id: string;
  readonly name: string;
  readonly base: number;
  readonly radius: number;
  readonly planet: Planet;
  photographable(uvOn: boolean): boolean;
  behaviorTag(): { label: string; mult: number } | null;
  facing?(worldPoint: THREE.Vector3): number;
  worldCenter(out: THREE.Vector3): THREE.Vector3;
}
