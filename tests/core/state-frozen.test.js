/**
 * State is shallow: a write inside a held value notifies nobody. In development the
 * store freezes what it holds, so that write throws on the line that made it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { state } from '@state';

test('a write inside a held value throws, at any depth', () => {
  state.set('stocks', [{ symbol: 'A', quote: { price: 1 } }]);
  assert.throws(() => { state.data.stocks[0] = {}; }, TypeError);
  assert.throws(() => { state.data.stocks[0].quote.price = 2; }, TypeError);
  assert.throws(() => state.data.stocks.push({}), TypeError);
  assert.throws(() => { delete state.get('stocks')[0].symbol; }, TypeError);
  assert.equal(state.data.stocks[0].quote.price, 1);
});

test('the supported way still works, and notifies', () => {
  state.set('list', [1, 2]);
  const heard = [];
  const off = state.subscribe(({ key, value }) => key === 'list' && heard.push(value));
  state.update('list', (l) => l.with(0, 9));
  off();
  assert.deepEqual(heard, [[9, 2]]);
});

test('every way in is covered: define, query, mutate, and the framework defaults', async () => {
  state.define('prefs', { initial: { a: { b: 1 } } });
  assert.throws(() => { state.data.prefs.a.b = 2; }, TypeError);
  await state.query('page', async () => ({ rows: [1] }));
  assert.throws(() => state.data.page.data.rows.push(2), TypeError);
  await state.mutate('page', { extra: { n: 1 } }, async () => {});
  assert.throws(() => { state.data.page.data.extra.n = 2; }, TypeError);
  assert.throws(() => { state.data.query.x = 1; }, TypeError);
});

test('an already frozen outer object does not hide a writable inner one', () => {
  state.set('shell', Object.freeze({ inner: { n: 1 } }));
  assert.throws(() => { state.data.shell.inner.n = 2; }, TypeError);
});

test('a cycle does not hang it', () => {
  const a = { n: 1 };
  a.self = a;
  state.set('cycle', a);
  assert.throws(() => { state.data.cycle.self.n = 2; }, TypeError);
});

test('only plain objects and arrays are frozen: instances keep working', () => {
  class Session { count = 0; }
  class Stack extends Array { total = 0; }
  const stack = new Stack();
  const session = new Session();
  const bytes = new Uint8Array(2);
  const map = new Map();
  state.set('held', { session, stack, bytes, map });
  state.data.held.session.count = 1;
  state.data.held.bytes[0] = 7;
  state.data.held.map.set('k', 1);
  state.data.held.stack.push('x');
  assert.equal(stack.length, 1);
  assert.equal(session.count, 1);
  assert.equal(bytes[0], 7);
  assert.equal(map.get('k'), 1);
});

test('storing a value never runs its getters', () => {
  let ran = 0;
  state.set('lazy', { get rows() { ran += 1; return []; }, inner: { n: 1 } });
  assert.equal(ran, 0);
  assert.throws(() => { state.data.lazy.inner.n = 2; }, TypeError);
});

test('production freezes nothing, takes a function payload as before, and a nested write notifies nobody', () => {
  const setup = new URL('../helpers/setup.js', import.meta.url).href;
  const out = execFileSync(process.execPath, ['--import', setup, '--input-type=module', '-e', `
    window.AXIOM_CONFIG = { ENV: 'production' };
    const { state } = await import('@state');
    const value = { inner: {} };
    state.set('v', value);
    let heard = 0;
    state.subscribe(() => { heard += 1; });
    state.data.v.inner.n = 1;
    const heardOnWrite = heard;
    await state.mutate('f', (p) => p, async () => {});
    console.log(typeof state.data.f.data, heardOnWrite, Object.isFrozen(value), Object.isFrozen(value.inner), Object.isFrozen(state.data.query));
  `], { encoding: 'utf8', cwd: fileURLToPath(new URL('../..', import.meta.url)) });
  assert.equal(out.trim().split('\n').at(-1), 'function 0 false false false');
});

test('mutate refuses a function payload before it touches anything', async () => {
  state.set('person', { data: { name: 'A' }, status: 'success' });
  let sent = false;
  await assert.rejects(state.mutate('person', (p) => ({ ...p, name: 'B' }), async () => { sent = true; }), /payload is a function/);
  assert.equal(sent, false);
  assert.deepEqual(state.data.person, { data: { name: 'A' }, status: 'success' });
});
