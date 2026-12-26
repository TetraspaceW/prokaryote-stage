// Let the player start as soon as the web is chosen. Only the background
// ocean needs the result of the much slower first chemistry calculation.
import { Game } from './game.js';
import { makeWeb } from './web.js';
import { STARTS } from './parts.js';

self.onmessage = ({ data: { seed, start, save } }) => {
  let game;
  if (save) game = Game.load(save);
  else {
    const lineage = STARTS.find(s => s.id === start);
    const webSeed = makeWeb(seed + start, lineage).seed;
    self.postMessage({ webSeed });
    game = new Game({ seed, start, webSeed, name: '' });
  }
  self.postMessage({ opening: game.world.planet.solveOpening() });
};

// Loading the molecule and geology tables awaits fetch during module initialization.
// Request the seed only once the handler above is installed.
self.postMessage({ ready: true });
