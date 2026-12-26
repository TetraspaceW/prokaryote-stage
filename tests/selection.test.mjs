import test from 'node:test';
import assert from 'node:assert/strict';
import { Selection, TRAITS } from '../js/selection.js';

test('selection preserves negative growth scores and delays only positive growth', () => {
  const selection = new Selection();
  // The prior predicts the formula rate for births and 0.07 deaths per minute.
  const traits = rate => TRAITS.map(t => t === 'formula' ? rate : Number(t === 'base'));
  for (const wait of [0, 5]) {
    selection.waited = wait;
    const judge = selection.judge();
    assert.equal(judge(traits(0.005)), 0.005 / (1 + 0.005 * wait) - 0.07);
    assert.equal(judge(traits(0)), -0.07);
    for (const rate of [-0.1, -0.2, -0.3]) {
      assert.equal(judge(traits(rate)), rate - 0.07);
    }
  }
});
