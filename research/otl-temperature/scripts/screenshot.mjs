// Renders index.html to chart.png (the chart card) with the browser Playwright drives.
//   node scripts/screenshot.mjs [out.png] [width] [light|dark] [--page] [--view=both|estimate|evidence]
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const here = join(dirname(fileURLToPath(import.meta.url)), '..');
const [out = join(here, 'chart.png'), width = '1280', scheme = 'light'] = process.argv.slice(2).filter(a => !a.startsWith('--'));
const whole = process.argv.includes('--page');
const view = (process.argv.find(a => a.startsWith('--view=')) || '').slice(7);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: +width, height: 900 }, deviceScaleFactor: 2, colorScheme: scheme });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('file://' + join(here, 'index.html') + (view ? '?view=' + view : ''));
await page.waitForSelector('#chart svg');
if (whole) await page.screenshot({ path: resolve(out), fullPage: true });
else await page.locator('#chart-card').screenshot({ path: resolve(out) });
await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('wrote', resolve(out));
