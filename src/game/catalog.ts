import type { SolarSystem } from '../world/system';
import type { Planet } from '../world/planet';
import { sceneryCatalog } from './photo';

export interface CatalogItem { id: string; name: string; kind: string; hint: string }

/** One block of the catalog: everything on a planet, or the "Views & portraits" collection. */
export interface CatalogSection {
  key: string;
  title: string;
  planet: Planet | null;
  entries: CatalogItem[];
}

export function catalogSections(sys: SolarSystem): CatalogSection[] {
  const scenery = sceneryCatalog(sys.planets);
  const out: CatalogSection[] = sys.contents.map((c) => ({
    key: `planet-${c.planet.index}`,
    title: c.planet.name,
    planet: c.planet,
    entries: [...c.catalogEntries(), ...scenery.get(c.planet.index)!.map((e) => ({ ...e, kind: 'scenery' }))],
  }));
  out.push({ key: 'views', title: 'Views & portraits', planet: null, entries: scenery.get('global')!.map((e) => ({ ...e, kind: 'scenery' })) });
  return out;
}

/** Credits for completing a section: bigger and harder-to-reach sections pay more. */
export function sectionReward(s: CatalogSection): number {
  const hard = s.planet?.type.requirement ? 1.5 : 1;
  return Math.max(300, Math.round((s.entries.length * 45 * hard) / 50) * 50);
}

export const FULL_CATALOG_REWARD = 3000;
