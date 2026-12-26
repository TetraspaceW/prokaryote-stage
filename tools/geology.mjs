// Reject mixed experiment inputs even when the patch filename is unchanged.
import { geology, modName } from '../js/geology.js';
import { hashStr } from '../js/util.js';

export { modName };
export const geologyId = hashStr(JSON.stringify(geology)).toString(16);
