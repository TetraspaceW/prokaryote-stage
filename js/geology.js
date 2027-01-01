// The live game reuses cell equations where possible. Static consumers
// import geology-model directly and never need to construct the enzyme web.
import { RX, abioticReaction } from './chem.js';
import { model as geology } from './data.js';
import { compileModel } from './geology-model.js';
export { geology };
export { modName, patch } from './data.js';

export function compile(model) {
  return compileModel(model,(key,chem) => Object.hasOwn(RX,key) ? RX[key] : abioticReaction(key,chem));
}
export const { climateModel, skyLaws, ecology, definitions, plan, chem, reactions, land, luminosity, incidentUV, uvReach } = compile(geology);
