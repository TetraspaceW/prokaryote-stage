// Share the winning genomes before solving the ocean. The swimming thread
// can populate the opening window without repeating hundreds of assays.
import { Game } from './game.js';

self.onmessage = ({ data: { seed, start, save } }) => {
  let game;
  if (save) game = Game.load(save);
  else {
    const founders = new Map();
    game = new Game({ seed, start, founders, name: '' });
    self.postMessage({ webSeed: game.web.seed, founders });
  }
  self.postMessage({ opening: game.world.planet.solveOpening() });
};

// Loading the molecule and geology tables awaits fetch during module initialization.
// Request the seed only once the handler above is installed.
self.postMessage({ ready: true });
