// Words for the player, to be written by hand. Comments are facts to write from, not suggested wording.
// An empty string is simply not shown.

// Names are placeholders. note: shown on the map when the place is picked.
export const PLACES = {
  shallows: { name: 'Sunlit shallows', note: '' }, // 26 °C, pH 7.7, bright. Rich in nitrate and oxygen
  open: { name: 'Twilight water', note: '' }, // 25 °C, pH 7.4, dim. Nothing stands out
  mud: { name: 'Warm mud', note: '' }, // 33 °C, pH 6.9, dark. Most sugar and amino acids; acetate, methane
  mat: { name: 'Sulfur mat', note: '' }, // 35 °C, pH 6.6, nearly dark. Sulfide and nitrate together
  seep: { name: 'Cold seep', note: '' }, // 8 °C, pH 7.8, dark. Methane and sulfate
  ice: { name: 'Ice edge', note: '' }, // 4 °C, pH 8, bright. Oxygen and nitrate
  alkaline: { name: 'White chimneys', note: '' }, // 58 °C, pH 8.8, dark. Hydrogen, methane, acetate, ammonia
  smoker: { name: 'Black smokers', note: '' }, // 78 °C, pH 4.6, dark. Sulfide; hot enough to drive heat enzymes
  spring: { name: 'Hot spring', note: '' }, // 56 °C, pH 7.6, bright
  acid: { name: 'Acid pool', note: '' }, // 38 °C, pH 2.9, half lit. Sulfate, some sulfide
  soda: { name: 'Soda lake', note: '' }, // 30 °C, pH 10.2, bright. Carbon dioxide, ammonia
};

// Starting organisms whose old text (kept here as it was) no longer matches the world
export const START_TEXT = {
  // Starts in sunlit shallows, which are bright all over: there is no surface to stay near
  phototroph: { title: 'Sun-eater', blurb: 'Builds its own sugar from light, water and CO₂, then respires it. Needs ammonia and stays near the surface.' },
  // Starts among white chimneys. The whole region is hot and has hydrogen; there is more of both by a chimney
  methanogen: { title: 'Vent methanogen', blurb: 'Lives on CO₂, ammonia and the hydrogen seeping from the chimney, making methane. Independent, if it stays in the plume.' },
  // Starts in a sulfur mat, where sulfide and nitrate are both present, each in its own patches. No diving or commuting
  // Thiomargarita itself hardly moves: it hoards nitrate in a huge vacuole and waits in sulfidic mud for the next supply.
  // Thioploca is the relative that commutes. This one has a flagellum and one nitrate microcompartment
  sulfur: { title: 'Sulfur diver', blurb: 'Stores nitrate from above, then dives to burn vent sulfide with it. High energy, but it must commute and hunt for food.' },
};

export const HINTS = {
  // New, about 45 s in: a region is about 1 mm across, which takes a whole generation of straight swimming with one flagellum. The map is in the editor
  region: '',
  // These are as they were, and now wrong or misleading: there is no surface, and the next region is most of a generation's swim away
  photo: 'You eat light. Stay near the surface, and look for ammonia (blue).',
  vent: 'The green bands show the heat and pH you can stand. Keep to the part of the plume that suits you.',
  dive: 'Nitrate is near the surface, sulfide near the black smokers. Fill up on one, then swim to the other.',
  hot: 'Too hot here: your complexes are unfolding. Swim somewhere cooler.',
  cold: 'Too cold here for your complexes. Find warmer water.',
};

// Under "Staying alive" in the guide. As it was; "Sunlight fades with depth" is no longer true
export const GUIDE_PLACES = 'Each complex has a temperature and pH it likes. The green bands on the gauges show where yours work. Sunlight fades with depth. White chimneys are hot, alkaline and rich in hydrogen. Black smokers are hotter, acidic and rich in sulfide.';

// Along the top of the map. As it was; the map now drags, zooms, and picks a place to judge the cell for
export const MAP_TIP = 'Homes of the wild species, and where you are.';
