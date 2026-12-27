import { World } from './world.js';

// All changing quantities come from the live game at full precision.
// There is no second population evolving in this copy.
const planet = new World('chemistry', 'shallows').planet;
self.onmessage = ({ data }) => self.postMessage(planet.solveStep(data));
self.postMessage({ ready: true });
