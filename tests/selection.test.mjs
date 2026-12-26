import test from 'node:test';
import assert from 'node:assert/strict';
import { Selection, TRAITS } from '../js/selection.js';

const traits = rate => TRAITS.map(t => t === 'formula' ? rate : Number(t === 'base'));

test('selection subtracts mortality from signed growth directly', () => {
  const judge = new Selection().judge();
  for (const rate of [0.5, 0.005, 0, -0.1, -0.2]) {
    assert.equal(judge(traits(rate)), rate - 0.07);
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
