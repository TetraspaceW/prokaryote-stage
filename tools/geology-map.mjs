// Export from a clean process so GEOLOGY_MOD selects the same ordered
// patches as the game. No world, graphics dependency or server required.
import { readFile, writeFile } from 'node:fs/promises';
import { modName } from '../js/data.js';
import { analyse } from '../js/geology-graph.js';

const output = process.argv[2];
const graph = analyse();
if (!output) console.log(JSON.stringify(graph));
else if (output.endsWith('.json')) await writeFile(output, JSON.stringify(graph,null,2)+'\n');
else if (output.endsWith('.html')) {
  const read = file => readFile(new URL('../'+file,import.meta.url),'utf8');
  const [page,css,js] = await Promise.all(['geology.html','css/geology.css','js/geology-map.js'].map(read));
  const data = JSON.stringify({ graph,modName }).replaceAll('<','\\u003c');
  await writeFile(output,page
    .replace('<link rel="stylesheet" href="css/geology.css">', () => '<style>'+css+'</style>')
    .replace('<script type="module" src="js/geology-map.js"></script>', () =>
      '<script type="application/json" id="data">'+data+'</script>\n<script type="module">'+js+'</script>'));
} else throw Error('Expected an .html or .json output file');
