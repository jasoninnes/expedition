import type { SolarSystem } from '../world/system';
import type { Planet } from '../world/planet';
import { sceneryCatalog, spaceCatalog } from './photo';
import { BALANCE } from './balance';

export interface CatalogItem { id: string; name: string; kind: string; hint: string }

/** One block of the catalog: everything on a planet, or the "Views & portraits" collection. */
export interface CatalogSection {
  key: string;
  title: string;
  planet: Planet | null;
  entries: CatalogItem[];
  /** For sections that aren't a planet: an icon and a one-line description. */
  icon?: string;
  blurb?: string;
}

export function catalogSections(sys: SolarSystem): CatalogSection[] {
  const scenery = sceneryCatalog(sys.planets);
  const out: CatalogSection[] = sys.contents.map((c) => ({
    key: `planet-${c.planet.index}`,
    title: c.planet.name,
    planet: c.planet,
    entries: [...c.catalogEntries(), ...scenery.get(c.planet.index)!.map((e) => ({ ...e, kind: 'scenery' }))],
  }));
  out.push({ key: 'views', title: 'Views & portraits', planet: null, icon: '🌅', blurb: 'Planets in the sky, your ship', entries: scenery.get('global')!.map((e) => ({ ...e, kind: 'scenery' })) });
  out.push({ key: 'space', title: 'Space sights', planet: null, icon: '🌌', blurb: 'Worlds, moons, the sun and the station, from space', entries: spaceCatalog(sys.planets).map((e) => ({ ...e, kind: 'space' })) });
  return out;
}

/** Rare events aren't catalog sections (nobody knows how many there are): photos of them are bonus "sightings". */
export const isSighting = (id: string) => id.startsWith('E-');

/** Credits for completing a section: bigger and harder-to-reach sections pay more. */
export function sectionReward(s: CatalogSection): number {
  const hard = s.planet?.type.requirement ? 1.5 : 1;
  return Math.round((Math.max(300, Math.round((s.entries.length * 45 * hard) / 50) * 50) * BALANCE.catalogReward) / 10) * 10;
}

export const FULL_CATALOG_REWARD = 3000;
