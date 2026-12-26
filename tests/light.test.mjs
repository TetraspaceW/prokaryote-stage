import test from 'node:test';
import assert from 'node:assert/strict';
import { IX, NF } from '../js/chem.js';
import { express, exchange, cyclicATP, CellBudget, share } from '../js/cell.js';
import { SUN } from '../js/biomes.js';

const enzyme = { type: 'enzyme', size: 2, T: 25, Tw: 19, pH: 8, pHw: 1.15, rate: 2, source: 'light', cx: 2.92 };
const genome = rx => ({ items: [{ p: { ...enzyme, rx }, s: 0.5 }], wall: { type: 'peptidoglycan', nm: 4 }, extra: 0 });

test('carbon fixation and cyclic flow cannot both spend the same light', () => {
  for (const rx of ['co2+h2o>glc+o2', 'co2+h2o+h2s>glc+so4', 'co2+fe2+h2o>fe3+glc']) {
    const g = genome(rx), ph = express(g), [e] = ph.enz;
    assert.equal(cyclicATP(e, 2, 2), 0);
    assert.equal(cyclicATP(e, 2, 1), e.price);
    for (const light of [0, SUN / 2, SUN]) {
      const at = { T: 25, pH: 8, light, food: 1, c: new Float64Array(NF) };
      const q = exchange(g, at), b = new CellBudget(q);
      b.evaluate(at.c, at.c);
      const power = share(ph, light, at) * e.rate * e.price / e.rx.norm;
      assert.ok(Math.abs(b.atp - power) < 1e-10);
      assert.equal(b.rate, 0);
      assert.equal(b.water, 0);
      assert.ok(b.net.every(v => !v));
      at.c.fill(1);
      const fed = new CellBudget(exchange(g, at));
      fed.evaluate(at.c, at.c);
      const fixed = -fed.chemistry[IX.co2] / e.rx.reL.find(([i]) => i === IX.co2)[1];
      assert.ok(fed.atp + fixed * e.price <= power + 1e-10);
    }
  }
  assert.equal(cyclicATP(express(genome('h2o>h2+o2')).enz[0], 1, 0), 0);
});
