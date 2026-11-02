import type { Species } from '../world/creatures';
import type { CatalogEntry } from './progress';
import { getValue, putValue } from './photoStore';

/**
 * What's kept of the systems you've left: their catalog photos (still yours to hang on the wall) and the animals in them (still
 * yours to rebuild as pets). Ids are tagged with the system they came from (`s1/3-0`), as every system has its own creature `3-0`.
 * It grows with every warp, so it lives in IndexedDB with the full-size photos rather than in the small localStorage save.
 */
export interface Archive {
  photos: Record<string, CatalogEntry>;
  species: Record<string, Omit<Species, 'planet'> & { planetName: string }>;
}

const key = (seed: string) => `archive:${seed}`;

/** Null if it couldn't be read (which isn't the same as there being nothing there yet). */
export async function loadArchive(seed: string): Promise<Archive | null> {
  try {
    return (await getValue<Archive>(key(seed))) ?? { photos: {}, species: {} };
  } catch {
    return null;
  }
}

/** False if it couldn't be stored (and so it isn't safe to leave the system). */
export function saveArchive(seed: string, archive: Archive): Promise<boolean> {
  return putValue(key(seed), archive);
}
