/**
 * The choices focus-walker.js makes on a Tab press, without the DOM (src/core/focus-order.js).
 * The walker itself is covered in a real browser: tests/e2e/focus.spec.js.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { nextIndex, pickModal, wraps } from '@core/focus-order.js';

// A position is { at, onStop }: `at` tab stops come before it, and `onStop` says whether
// it is itself the stop order[at].
const tab = (length, at, onStop) => nextIndex(length, { at, onStop }, false);
const shiftTab = (length, at, onStop) => nextIndex(length, { at, onStop }, true);

describe('nextIndex: from a tab stop', () => {
  it('goes one forward and one back', () => {
    assert.equal(tab(4, 1, true), 2);
    assert.equal(shiftTab(4, 1, true), 0);
  });
  it('wraps at both ends', () => {
    assert.equal(tab(4, 3, true), 0);
    assert.equal(shiftTab(4, 0, true), 3);
  });
  it('stays on the only stop', () => {
    assert.equal(tab(1, 0, true), 0);
    assert.equal(shiftTab(1, 0, true), 0);
  });
});

describe('nextIndex: from an element that is not a tab stop', () => {
  it('Tab takes the first stop after it, Shift+Tab the last stop before it', () => {
    assert.equal(tab(4, 2, false), 2);
    assert.equal(shiftTab(4, 2, false), 1);
  });
  it('before every stop: Tab takes the first, Shift+Tab wraps to the last', () => {
    assert.equal(tab(4, 0, false), 0);
    assert.equal(shiftTab(4, 0, false), 3);
  });
  it('after every stop: Tab wraps to the first, Shift+Tab takes the last', () => {
    assert.equal(tab(4, 4, false), 0);
    assert.equal(shiftTab(4, 4, false), 3);
  });
});

describe('nextIndex: the round', () => {
  it('visits every stop once in `length` steps, both ways', () => {
    for (const back of [false, true]) {
      let i = nextIndex(5, { at: 2, onStop: false }, back);
      const seen = [i];
      while (seen.length < 5) seen.push(i = nextIndex(5, { at: i, onStop: true }, back));
      assert.deepEqual([...seen].sort(), [0, 1, 2, 3, 4]);
    }
  });
  it('is -1 when there is no stop at all', () => {
    assert.equal(tab(0, 0, false), -1);
    assert.equal(shiftTab(0, 0, false), -1);
  });
});

describe('wraps: does the next step go past an end', () => {
  const past = (length, at, onStop, back) => wraps(length, { at, onStop }, back);
  it('from the last stop forward and the first stop back, and from no stop between', () => {
    assert.deepEqual([0, 1, 2, 3].map((at) => past(4, at, true, false)), [false, false, false, true]);
    assert.deepEqual([0, 1, 2, 3].map((at) => past(4, at, true, true)), [true, false, false, false]);
  });
  it('a non-stop before every stop wraps only back, after every stop only forward', () => {
    assert.deepEqual([past(4, 0, false, false), past(4, 0, false, true)], [false, true]);
    assert.deepEqual([past(4, 4, false, false), past(4, 4, false, true)], [true, false]);
    assert.deepEqual([past(4, 2, false, false), past(4, 2, false, true)], [false, false]);
  });
  it('the only stop, and no stop at all, wrap both ways', () => {
    assert.deepEqual([past(1, 0, true, false), past(1, 0, true, true)], [true, true]);
    assert.deepEqual([past(0, 0, false, false), past(0, 0, false, true)], [true, true]);
  });
});

describe('pickModal', () => {
  it('is -1 with no modal, and the only one whether or not it holds focus', () => {
    assert.equal(pickModal([]), -1);
    assert.equal(pickModal([false]), 0);
    assert.equal(pickModal([true]), 0);
  });
  it('takes the one holding the active element, wherever it is', () => {
    assert.equal(pickModal([true, false]), 0);
    assert.equal(pickModal([false, true, false]), 1);
  });
  it('takes the inner one when a modal sits in a modal and both hold it', () => {
    assert.equal(pickModal([true, true, false]), 1);
  });
  it('takes the last in composed order when none holds it', () => {
    assert.equal(pickModal([false, false, false]), 2);
  });
});
