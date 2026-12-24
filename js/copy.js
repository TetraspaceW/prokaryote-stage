// Words for the player, to be written by hand. Comments are facts to write from, not suggested wording.
// An empty string is simply not shown.

// Biome names. These are placeholders.
export const PLACES = {
  shallows: 'Shallows', // 26 °C, pH 7.7, bright. Rich in nitrate and oxygen
  open: 'Open seawater', // 25 °C, pH 7.4, dim. Nothing stands out
  mud: 'Warm mud', // 33 °C, pH 6.9, dark. Most sugar and amino acids; acetate, methane
  mat: 'Sulfur mat', // 35 °C, pH 6.6, nearly dark. Sulfide and nitrate together
  seep: 'Cold seep', // 8 °C, pH 7.8, dark. Methane and sulfate
  ice: 'Sea ice', // 4 °C, pH 8, bright. Oxygen and nitrate
  alkaline: 'Alkaline vents', // 58 °C, pH 8.8, dark. Hydrogen, methane, acetate, ammonia
  smoker: 'Black smokers', // 78 °C, pH 4.6, dark. Sulfide
  spring: 'Hot spring', // 56 °C, pH 7.6, bright
  acid: 'Acidic pool', // 38 °C, pH 2.9, half lit. Sulfate, some sulfide
  soda: 'Soda lake', // 30 °C, pH 10.2, bright. Carbon dioxide, ammonia
};

// Starting organisms whose old text (kept here as it was) no longer matches the world
export const START_TEXT = {
  // Starts among alkaline vents, making acetate from H₂ and CO₂ with one enzyme (Wood–Ljungdahl complex). It no longer ferments.
  // No flagellum and no wall: a bare membrane. A peptidoglycan wall can be grown for 40 mutation points from the first generation. It no longer brings any mutation points
  protobiont: { title: 'Protocell', blurb: 'A bare membrane that reduces carbon dioxide to acetate and barely moves.' },
  // Starts in sunlit shallows, which are bright all over: there is no surface to stay near
  phototroph: { title: 'Photosynthesizer', blurb: 'Fixes CO₂ into glucose using sunlight and water, then performs respiration.' },
  // PLACEHOLDER: the title is a guess and the blurb is only the reaction. Starts in open seawater (25 °C, pH 7.4), with few rocks.
  // One enzyme: respires glucose with oxygen. Can't make amino acids, so it has to find those too. One flagellum, thin 10 nm wall.
  // Alteromonas is a common open-ocean swimmer that eats sugars and other dissolved leftovers, and turns up fast where there is a lot of it
  heterotroph: { title: 'Heterotroph', blurb: 'Swims in open seawater, using respiration to get energy from dissolved glucose. Begins after the Great Oxygenation, once there is oxygen to breathe.' },
  // Starts in a sulfur mat, where sulfide and nitrate are both present, each richest in its own patches about 100 um apart. No diving
  // Tagged "Like Thioploca", which glides between nitrate above and sulfide below, carrying nitrate in a vacuole.
  // This one has a flagellum and one nitrate microcompartment
  sulfur: { title: 'Sulfur diver', blurb: "Glides between nitrate-rich seawater and sulfide-rich mud, oxidizing the sulfide with the nitrate. Begins after the Great Oxygenation, once there is nitrate to breathe." },
};

export const HINTS = {
  // New, about 45 s in: a region is about 1.2 mm across, which takes a little over a generation of straight swimming with one flagellum. The map is in the editor
  region: 'If the current environment doesn\'t suit you, swimming in one direction for long enough will take you to a different region.',
  // Heat past what complexes like unfolds them and harms the cell. Shown as that starts, when heat does more of it than pH
  hot: 'Too hot here; your enzymes are denaturing. Find somewhere cooler.',
  // Cold never unfolds complexes or harms the cell, it only slows them. Shown once that leaves the cell too short of ATP to grow;
  // a cell with complexes that work in the cold, and keep it fed, never sees this
  cold: 'Too cold here; your enzymes are inactive. Find somewhere warmer.',
};

// What happens to the whole planet, told among the news between generations (planet.js)
export const PLANET_NEWS = {
  rusted: 'The sea has rusted the last of its iron, so the oxygen made in sunlit water no longer burns away. It is building up, in the water and in the air',
  oxic: 'There is oxygen in the air now, and in all open water, and rain on oxygenated rock is washing sulfate into the sea. The Great Oxygenation has come',
  ice: 'An ice age: ice has spread from the poles, and the seas beyond 60 degrees of latitude have frozen over. Under the ice it is dark and still',
  snowball: 'Ice has closed over the whole sea, even at the equator: no sunlit water is left. Volcanoes go on breathing out CO₂, and with no bare rock for rain to weather, it will gather in the air until the ice melts',
  thaw: 'The ice has melted. All the CO₂ that gathered while the planet was frozen now makes it hot, until rain on bare rock draws it down again',
};
// Under "Staying alive" in the guide. Water hotter than complexes like, or too acidic or alkaline for them, unfolds them and harms the
// cell, by how much of its complexes (by size) it unfolds. Cold only slows them, so a cell lives in cold water if what still works keeps it fed
export const GUIDE_PLACES = 'Each macromolecular complex has a temperature and pH it works best at; the ideal conditions for your cell are displayed in the green bands on the gauges. Shallows, hot springs, soda lakes and sea ice are close to the surface, and are bright; acidic pools are illuminated but less bright. Alkaline vents, black smokers and hot springs are hot; cold seeps and sea ice are cold. Acidic pools are highly acidic; black smokers are acidic; alkaline vents are basic; soda lakes are highly basic. Sulfur mats and warm mud are warm and slightly acidic. Open seawater is moderate in all three factors.';
