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
  smoker: 'Black smokers', // 78 °C, pH 4.6, dark. Sulfide; hot enough to drive heat enzymes
  spring: 'Hot spring', // 56 °C, pH 7.6, bright
  acid: 'Acidic pool', // 38 °C, pH 2.9, half lit. Sulfate, some sulfide
  soda: 'Soda lake', // 30 °C, pH 10.2, bright. Carbon dioxide, ammonia
};

// Starting organisms whose old text (kept here as it was) no longer matches the world
export const START_TEXT = {
  // Starts among alkaline vents, making acetate from H₂ and CO₂ with one enzyme (Wood–Ljungdahl complex). It no longer ferments.
  // No flagellum. Has a 6 nm wall, so not quite a bare membrane. It no longer brings any mutation points
  protobiont: { title: 'Your protobiont', blurb: 'A bare membrane that ferments sugar and barely moves. It brings 120 banked mutation points, so you decide what it becomes.' },
  // Starts in sunlit shallows, which are bright all over: there is no surface to stay near
  phototroph: { title: 'Photosynthesizer', blurb: 'Fixes CO₂ into glucose using sunlight and water, then performs respiration.' },
  // Starts among alkaline vents. The whole region is hot and has hydrogen; there is more of both by a chimney
  methanogen: { title: 'Vent methanogen', blurb: 'Lives on the hydrogen seeping from alkaline vents, using it to reduce CO₂ to methane.' },
  // Starts in a sulfur mat, where sulfide and nitrate are both present, each richest in its own patches about 100 um apart. No diving
  // Tagged "Like Thioploca", which glides between nitrate above and sulfide below, carrying nitrate in a vacuole.
  // This one has a flagellum and one nitrate microcompartment
  sulfur: { title: 'Sulfur diver', blurb: "Glides between nitrate-rich seawater and sulfide-rich mud, oxidizing the sulfide with the nitrate." },
};

export const HINTS = {
  // New, about 45 s in: a region is about 1 mm across, which takes a whole generation of straight swimming with one flagellum. The map is in the editor
  region: 'If the current environment doesn\'t suit you, swimming in one direction for long enough will take you to a different region.',
  hot: 'Too hot here; your enzymes are denaturing. Find somewhere cooler.',
  cold: 'Too cold here; your enzymes are inactive. Find somewhere warmer.',
};

// Under "Staying alive" in the guide
export const GUIDE_PLACES = 'Each macromolecular complex has a temperature and pH it works best at; the ideal conditions for your cell are displayed in the green bands on the gauges. Shallows, hot springs, soda lakes and sea ice are close to the surface, and are bright; acidic pools are illuminated but less bright. Alkaline vents, black smokers and hot springs are hot; cold seeps and sea ice are cold. Acidic pools are highly acidic; black smokers are acidic; alkaline vents are basic; soda lakes are highly basic. Sulfur mats and warm mud are warm and slightly acidic. Open seawater is moderate in all three factors.';
