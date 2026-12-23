// Words for the player, to be written by hand. Comments are facts to write from, not suggested wording.
// An empty string is simply not shown.

// Biome names. These are placeholders.
export const PLACES = {
  shallows: 'Sunlit shallows', // 26 °C, pH 7.7, bright. Rich in nitrate and oxygen
  open: 'Twilight water', // 25 °C, pH 7.4, dim. Nothing stands out
  mud: 'Warm mud', // 33 °C, pH 6.9, dark. Most sugar and amino acids; acetate, methane
  mat: 'Sulfur mat', // 35 °C, pH 6.6, nearly dark. Sulfide and nitrate together
  seep: 'Cold seep', // 8 °C, pH 7.8, dark. Methane and sulfate
  ice: 'Ice edge', // 4 °C, pH 8, bright. Oxygen and nitrate
  alkaline: 'Alkaline vents', // 58 °C, pH 8.8, dark. Hydrogen, methane, acetate, ammonia
  smoker: 'Black smokers', // 78 °C, pH 4.6, dark. Sulfide; hot enough to drive heat enzymes
  spring: 'Hot spring', // 56 °C, pH 7.6, bright
  acid: 'Acid pool', // 38 °C, pH 2.9, half lit. Sulfate, some sulfide
  soda: 'Soda lake', // 30 °C, pH 10.2, bright. Carbon dioxide, ammonia
};

// Starting organisms whose old text (kept here as it was) no longer matches the world
export const START_TEXT = {
  // Starts in sunlit shallows, which are bright all over: there is no surface to stay near
  phototroph: { title: 'Photosynthesizer', blurb: 'Fixes CO₂ into glucose using sunlight and water, then performs respiration.' },
  // Starts among white chimneys. The whole region is hot and has hydrogen; there is more of both by a chimney
  methanogen: { title: 'Vent methanogen', blurb: 'Lives on the hydrogen seeping from alkaline vents, using it to reduce CO₂ to methane.' },
  // Starts in a sulfur mat, where sulfide and nitrate are both present, each richest in its own patches about 100 um apart. No diving
  // Tagged "Like Thioploca", which glides between nitrate above and sulfide below, carrying nitrate in a vacuole.
  // This one has a flagellum and one nitrate microcompartment
  sulfur: { title: 'Sulfur diver', blurb: "Glides between nitrate-rich seawater and sulfide-rich mud, oxidizing the sulfide with the nitrate." },
};

export const HINTS = {
  // New, about 45 s in: a region is about 1 mm across, which takes a whole generation of straight swimming with one flagellum. The map is in the editor
  region: '',
  // These are as they were, and now wrong or misleading: there is no surface, and the next region is most of a generation's swim away
  photo: 'You need light to photosynthesize. Look for ammonia (blue) to reproduce.',
  vent: 'The green bands show the heat and pH you can stand.',
  dive: 'Nitrate is near the surface, sulfide near the black smokers. Fill up on one, then swim to the other.',
  hot: 'Too hot here; your enzymes are denaturing. Find somewhere cooler.',
  cold: 'Too cold here; your enzymes are inactive. Find somewhere warmer.',
};

// Under "Staying alive" in the guide. As it was; "Sunlight fades with depth" is no longer true
export const GUIDE_PLACES = 'Each complex has a temperature and pH it likes. The green bands on the gauges show where yours work. Sunlight fades with depth. White chimneys are hot, alkaline and rich in hydrogen. Black smokers are hotter, acidic and rich in sulfide.';

// Along the top of the map. As it was; the map now drags, zooms, and picks a place to judge the cell for
export const MAP_TIP = 'Homes of the wild species, and where you are.';
