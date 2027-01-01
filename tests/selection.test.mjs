import test from 'node:test';
import assert from 'node:assert/strict';
import { Selection, TRAITS } from '../js/selection.js';

const traits = rate => TRAITS.map(t => t === 'formula' ? rate : Number(t === 'base'));
const mortality = new Selection().die.prior[TRAITS.indexOf('base')];

test('selection subtracts mortality from signed growth directly', () => {
  const judge = new Selection().judge();
  assert.ok(mortality > 0);
  for (const rate of [0.5, 0.005, 0, -0.1, -0.2]) {
    assert.equal(judge(traits(rate)), rate - mortality);
  }
});

test('older saves retain learned weights and discard division delays', () => {
  const selection = new Selection();
  selection.learn([{ x: traits(0.5), did: { t: 10, up: 8, dead: 1 } }]);
  const saved = selection.save();
  assert.ok(!('w' in saved));
  const restored = new Selection({ ...saved, w: [100, 1] });
  assert.deepEqual(restored.save(), saved);
  assert.equal(restored.judge()(traits(0.5)), new Selection(saved).judge()(traits(0.5)));
});

const x = [1, 0.303121, 1.23, 0.78, 0.13, 1, 1, 0.2, 0.1, 0.75, 0, 1.99, 2.978];
const t = 1e15;
const observation = { x, did: { t, up: t, dead: 0.1 * t } };
const norm2 = x.reduce((s, a) => s + a * a, 0);
const close = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) < tol, a + ' vs ' + b);

test('rank-deficient biological observations preserve the ridge posterior after fading', () => {
  const s = new Selection();
  let total = 0;
  for (let n = 0; n < 100; n++) {
    s.learn([observation]);
    total = 0.85 * total + 1;
  }
  // Rank-one data only update the direction spanned by x.
  for (const [g, w, residual] of [[s.die, t / 0.1, 0.1 - mortality], [s.grow, 1 / (0.04 * (1 + 4 / t)), 1 - x[1]]]) {
    const expected = residual / (norm2 + 1 / (w * total * g.sd ** 2));
    g.mean().forEach((v, i) => close(v, g.prior[i] + x[i] * expected));
  }
});

test('saving and continuing selection preserves planetary precision', () => {
  const s = new Selection();
  s.learn([observation]);
  const restored = new Selection(JSON.parse(JSON.stringify(s.save())));
  const next = { x: traits(0.12), did: { t: 15, up: 2, dead: 1 } };
  for (const model of [s, restored]) {
    assert.ok(Number.isFinite(model.judge()(x)));
    model.learn([next]);
    assert.ok(Number.isFinite(model.judge()(next.x)));
  }
  assert.deepEqual(restored.save(), s.save());
});

test('five-digit legacy normal equations retain resolved information after migration', () => {
  const round = a => +a.toPrecision(5);
  const legacy = (weight, residual) => [
    x.flatMap(a => x.map(b => round(weight * a * b))),
    x.map(a => round(weight * a * residual)),
  ];
  const s = new Selection({ m: [...legacy(25, 1 - x[1]), ...legacy(t / 0.1, 0.1 - 0.07)] });
  const expected = new Selection();
  // The saved right-hand sides used the old prior, even if today's one changes.
  expected.grow.see(x, 1, 25);
  expected.die.see(x, mortality + (0.1 - 0.07), t / 0.1);
  for (const probe of [x, traits(0), traits(1)]) close(s.judge()(probe), expected.judge()(probe), 1e-4);
  assert.deepEqual(new Selection(s.save()).save(), s.save());
});

test('different outcomes for identical traits cannot create a spurious gradient', () => {
  const split = new Selection(), averaged = new Selection();
  split.learn([observation, { x, did: { t: t / 2, up: t / 2, dead: 0.4 * t } }]);
  averaged.learn([{ x, did: { t: 1.5 * t, up: 1.5 * t, dead: 0.5 * t } }]);
  const expected = averaged.die.mean();
  split.die.mean().forEach((v, i) => close(v, expected[i]));
});
