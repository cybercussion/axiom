/**
 * The opt-in service worker, run against in-memory caches. Cache Storage belongs to the
 * ORIGIN, not the app: every app on it shares one namespace with this worker.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SOURCE = fs.readFileSync(new URL('./templates/sw.js', import.meta.url), 'utf8');
const ORIGIN = 'https://host.test';

const worker = ({ build = 'b2', scope = `${ORIGIN}/`, stores = new Map(), network = {} } = {}) => {
  const keyOf = (r) => new URL(typeof r === 'string' ? r : r.url, ORIGIN).href;
  const cacheOf = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return { put: async (r, res) => { m.set(keyOf(r), res); }, match: async (r) => m.get(keyOf(r))?.clone(), addAll: async () => {} };
  };
  const on = {};
  const self = {
    location: new URL(ORIGIN), registration: { scope }, clients: { claim: async () => {} }, skipWaiting: async () => {},
    addEventListener: (type, fn) => { on[type] = fn; },
  };
  const caches = {
    open: async (n) => cacheOf(n), keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n),
    match: async (r) => { for (const n of stores.keys()) { const hit = await cacheOf(n).match(r); if (hit) return hit; } return undefined; },
  };
  const fetch = async (r) => {
    const hit = network[new URL(r.url).pathname];
    if (!hit) throw new TypeError('offline');
    return hit();
  };
  vm.runInNewContext(SOURCE.replaceAll('__BUILD_ID__', build), { self, caches, fetch, URL, Response, Promise });
  const fire = async (type, extra = {}) => {
    const waits = [];
    let answer;
    on[type]({ ...extra, waitUntil: (p) => waits.push(p), respondWith: (p) => { answer = p; } });
    const res = await answer;
    await Promise.all(waits);
    await new Promise((r) => setImmediate(r));
    return res;
  };
  return { stores, fire, get: (p, { mode = 'no-cors', headers = {} } = {}) => fire('fetch', { request: { method: 'GET', url: ORIGIN + p, mode, headers: new Headers(headers) } }) };
};
const text = (body, headers = {}) => () => new Response(body, { headers });

test("activation deletes this app's old caches and nobody else's", async () => {
  const stores = new Map();
  for (const build of ['b1', 'b2']) {
    const w = worker({ build, stores });
    await w.fire('install');
    if (build === 'b1') for (const other of ['maps-offline', 'drafts']) stores.set(other, new Map());
    if (build === 'b1') await worker({ build: 'b9', scope: `${ORIGIN}/other/`, stores }).fire('install');
    await w.fire('activate');
  }
  const left = [...stores.keys()];
  assert.ok(left.includes('maps-offline') && left.includes('drafts'), `deleted a foreign cache: ${left}`);
  assert.ok(left.some((k) => k.includes('/other/')), `deleted another Axiom app's cache: ${left}`);
  assert.equal(left.length, 4, `this app keeps one cache: ${left}`);
});

test("a response in another app's cache is never served", async () => {
  const stores = new Map([['other', new Map([[`${ORIGIN}/core/x.js`, new Response('theirs')]])]]);
  const w = worker({ stores, network: { '/core/x.js': text('ours') } });
  assert.equal(await (await w.get('/core/x.js')).text(), 'ours');
});

test('runtime config comes from the network, and from the cache only offline', async () => {
  const network = { '/axiom-config.js': text('v1') };
  const w = worker({ network });
  assert.equal(await (await w.get('/axiom-config.js')).text(), 'v1');
  network['/axiom-config.js'] = text('v2');
  assert.equal(await (await w.get('/axiom-config.js')).text(), 'v2');
  delete network['/axiom-config.js'];
  assert.equal(await (await w.get('/axiom-config.js')).text(), 'v2');
});

test('an asset served no-store is still there offline: _headers sends that for everything', async () => {
  const network = { '/core/x.js': text('code', { 'cache-control': 'no-store, must-revalidate' }) };
  const w = worker({ network });
  await w.get('/core/x.js');
  delete network['/core/x.js'];
  assert.equal(await (await w.get('/core/x.js')).text(), 'code');
});

for (const [what, path, control] of [['fetched data marked no-store', '/data/me.json', 'no-store'], ['an extensionless endpoint marked no-store', '/me', 'no-store'], ['a private response, static or not', '/me.js', 'private']]) {
  test(`${what} is never cached`, async () => {
    const network = { [path]: text('mine', { 'cache-control': control }) };
    const w = worker({ network });
    assert.equal(await (await w.get(path)).text(), 'mine');
    delete network[path];
    assert.equal((await w.get(path)).status, 504);
  });
}

test('a request that carries credentials is left to the browser', async () => {
  const w = worker({ network: { '/me.json': text('mine') } });
  assert.equal(await w.get('/me.json', { headers: { authorization: 'Bearer t' } }), undefined);
});

test('assets stay stale-while-revalidate', async () => {
  const network = { '/core/x.js': text('one') };
  const w = worker({ network });
  await w.get('/core/x.js');
  network['/core/x.js'] = text('two');
  assert.equal(await (await w.get('/core/x.js')).text(), 'one');
  assert.equal(await (await w.get('/core/x.js')).text(), 'two');
});
