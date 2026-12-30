// Words for the player, to be written by hand. Comments are facts to write from, not suggested wording.
// An empty string is simply not shown.

// Starting organisms. Where a blurb and the comment above it disagree, the comment is right
export const START_TEXT = {
  // Starts among alkaline vents, making acetate from H₂ and CO₂ with one enzyme (Wood–Ljungdahl complex). It does not ferment.
  // No flagellum and no wall: a bare membrane. A peptidoglycan wall can be grown for 40 mutation points from the first generation. It brings no mutation points
  acetogen: { title: 'Protocell', blurb: 'A bare membrane that reduces carbon dioxide to acetate and barely moves.' },
  fermenter: { title: 'Fermenter', blurb: 'Ferments glucose into acetate. Swim up to a blue sugar flake and press Space to release glucose.' },
  // Starts in sunlit shallows, which are bright all over: there is no surface to stay near
  phototroph: { title: 'Photosynthesizer', blurb: 'Makes glucose in sunlight and uses it for respiration, amino acids and membrane fats.' },
  // PLACEHOLDER: the title is a guess and the blurb is only the reaction. Starts in open seawater (25 °C, pH 7.4), with few rocks.
  // One enzyme: respires glucose with oxygen. Can't make amino acids, so it has to find those too. One flagellum, thin 10 nm wall.
  // Alteromonas is a common open-ocean swimmer that eats sugars and other dissolved leftovers, and turns up fast where there is a lot of it
  heterotroph: { title: 'Heterotroph', blurb: 'Swims in open seawater, using respiration to get energy from dissolved glucose.' },
  // Like Thioploca, it can store nitrate and use it in sulfidic sediment.
  sulfur: { title: 'Sulfur diver', blurb: 'Store nitrate in the green bands of the sulfur mat. Dive into the gold for sulfide to make ATP.' },
};

export const HINTS = {
  // About 45 s in: a region is about 1.2 mm across, which takes a little over a generation of straight swimming with one flagellum. The map is in the editor
  region: 'If the current environment doesn\'t suit you, swimming in one direction for long enough will take you to a different region.',
  // Heat past what complexes like unfolds them and harms the cell. Shown as that starts, when heat does more of it than pH
  hot: 'Too hot here; your enzymes are denaturing. Find somewhere cooler.',
  // Cold never unfolds complexes or harms the cell, it only slows them. Shown once that leaves the cell too short of ATP to grow;
  // a cell with complexes that work in the cold, and keep it fed, never sees this
  cold: 'Too cold here; your enzymes are inactive. Find somewhere warmer.',
};

// What happens to the whole planet, told among the news between generations (planet.js)
export const PLANET_NEWS = {
  rusted: 'Dissolved ferrous iron is scarce in the deep sea. Some iron settles as minerals even in water without oxygen',
  oxic: 'There is oxygen in the air now, and in all open water, and rain on oxygenated rock is washing sulfate into the sea. The Great Oxygenation has come',
  ice: 'An ice age: ice has spread from the poles, and the seas beyond 60 degrees of latitude have frozen over. Under the ice it is dark and still',
  snowball: 'Ice has closed over the whole sea, even at the equator: no sunlit water is left. Volcanoes go on breathing out CO₂, and with no bare rock for rain to weather, it will gather in the air until the ice melts',
  thaw: 'The ice has melted. All the CO₂ that gathered while the planet was frozen now makes it hot, until rain on bare rock draws it down again',
};
// Under "Staying alive" in the guide. Water hotter than complexes like, or too acidic or alkaline for them, unfolds them and harms the
// cell, by how much of its complexes (by size) it unfolds. Cold only slows them, so a cell lives in cold water if what still works keeps it fed
export const GUIDE_PLACES = 'The green bands on the gauges show the temperature and pH your cell prefers. Shallows and open water get plenty of sunlight. Light fades below the surface and disappears in the twilight and midnight zones. Alkaline vents and black smokers are hot and dark.';
export const GUIDE_HABITATS = [
  ['Sea ice', 'When the water freezes, look for dark channels through the ice. Dissolved nutrients collect there and drain away as it melts.'],
  ['Sulfur mats', 'Swim up into green bands for oxygen and nitrate, then down into gold bands for sulfide. A nitrate store lets you carry it between them.'],
  ['Springs and pools', 'Look for wisps over cracks. Hot springs release hydrogen, iron and carbon dioxide. Acidic pools release sulfide and carbon dioxide. The water is hotter near the cracks.'],
  ['Soda lakes', 'Minerals wash in and concentrate as the water evaporates. Watch the pH gauge.'],
  ['Cold seeps', 'Cracks in the dark seafloor release methane and sulfide.'],
  ['Mud', 'Debris settles in warm mud near the shallows. Hydrothermal mud is hotter and dark. Heating buried organic material releases acetate there.'],
];
