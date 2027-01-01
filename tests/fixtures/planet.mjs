import { Land } from '../../js/biomes.js';
import { Planet } from '../../js/planet.js';
import { World, GX, GY, W, H } from '../../js/world.js';

// Reuse only immutable map coordinates. Every assay gets new water, climate,
// reaction ledgers and inventories, without constructing the swimming grid.
const sites = new Map();
export function headlessPlanet(era = 'hadean', seed = 'hadean-01') {
  const land = new Land(seed, 'shallows');
  if (sites.has(seed)) land.sites = new Map(sites.get(seed));
  const world = {
    land, seed, life: new Map(), species: [], F: [{ length: GX * GY }],
    window: () => [0, 0, W, H],
    climate: World.prototype.climate,
    record: World.prototype.record,
  };
  const p = new Planet(world);
  if (!sites.has(seed)) {
    for (const site of land.sites.values()) Object.freeze(site);
    sites.set(seed, new Map(land.sites));
  }
  p.begin(era);
  return p;
}
