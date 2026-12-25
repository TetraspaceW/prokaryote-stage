// Builds index.html: the chart page with every dataset written into it, so it opens anywhere as one file.
//   node build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const read = f => readFileSync(join(here, f), 'utf8');
const csv = f => {
  const [head, ...rows] = read(f).trim().split('\n');
  const cols = head.split(',');
  return rows.map(r => Object.fromEntries(r.split(',').map((v, i) => [cols[i], +v])));
};
const C = k => +(k - 273.15).toFixed(2);
const FROM = 4.4, TO = 1.5;

// Krissansen-Totton et al. (2018), rerun here (scripts/run_kt2018.py): surface temperature percentiles through time
const kt = f => csv(f).filter(r => r.age_Ga <= 4.0 + 1e-9 && r.age_Ga >= TO - 0.05)
  .map(r => ({ age: +r.age_Ga.toFixed(4), lo: C(r['T_K_p2.5']), med: C(r.T_K_p50), hi: C(r['T_K_p97.5']) }))
  .sort((a, b) => b.age - a.age);
// Kadoya et al. (2020) Fig. 3b, read from the paper's vector paths (scripts/extract_kadoya2020.py); 4.40 Ga is the model's start-up transient
const kadoya = csv('kadoya2020_fig3b.csv').filter(r => r.age_Ga <= 4.35 + 1e-9)
  .map(r => ({ age: r.age_Ga, lo: C(r.T_K_lo95), med: C(r.T_K_median), hi: C(r.T_K_hi95) }))
  .sort((a, b) => b.age - a.age);

const est = JSON.parse(read('estimates.json'));
// The all-evidence estimate (scripts/synthesize.py, judgments in synthesis.json)
// the chart's bands: narrowest 50% and 90% ranges ("lo..hi|lo..hi" where a range splits) and the median inside each 50% band
const pieces = t => t.split('|').map(p => p.split('..').map(Number));
const [bhead, ...brows] = read('synthesis_bands.csv').trim().split('\n');
const bands = Object.fromEntries(brows.map(l => { const [a, b50, b90, med] = l.split(',');
  return [(+a).toFixed(3), { b50: pieces(b50), b90: pieces(b90), meds: med.split('|').map(Number) }]; }));
const syn = {
  rows: csv('synthesis.csv').map(r => ({ age: r.age_Ga, p50: r.p50, prior: r.prior_p50, pBelow0: r.P_below_0C,
    ...bands[r.age_Ga.toFixed(3)] })).sort((a, b) => b.age - a.age),
  variants: csv('synthesis_variants.csv').filter(r => r.age_Ga >= 3.5 - 1e-9).sort((a, b) => b.age_Ga - a.age_Ga),
  summary: JSON.parse(read('synthesis_summary.json')),
  cfg: JSON.parse(read('synthesis.json')),
};
// The Sun's brightness, of today's, as the models take it (Gough 1981), 4.57 Gyr after it formed
const sun = ago => 1 / (1 + 0.4 * (1 - (4.57 - ago) / 4.57));
const methodHtml = read('method.html');

const OTL = { ...est, kt: { nominal: kt('kt2018_nominal.csv'), methane: kt('kt2018_methane.csv') }, kadoya,
  syn, sun: { at4_4: sun(FROM), at1_5: sun(TO) }, methodHtml };
const page = read('template.html').replace('/*DATA*/', () => 'window.OTL = ' + JSON.stringify(OTL) + ';');
writeFileSync(join(here, 'index.html'), page);
console.log('index.html:', page.length, 'bytes;', OTL.kt.nominal.length, 'KT rows,', kadoya.length, 'Kadoya rows,', est.estimates.length, 'estimates,', syn.rows.length, 'estimate rows');
