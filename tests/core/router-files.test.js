/**
 * Which paths the router leaves to the browser as files (router._fileURL). A last segment
 * with an extension is a file unless a declared route claims it; a leading slash is under
 * the base, as navigate() reads it. The click path is covered in tests/e2e/links.spec.js.
 */
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { router } from '@core/router.js';

const ORIGIN = location.origin;

describe('router._fileURL', () => {
  beforeEach(() => {
    router.routes = { home: {}, 'user/:id': {}, 'notes.md': {} };
  });

  test('a path with an extension is a file; a route is not', () => {
    router.base = '/';
    assert.equal(router._fileURL('/package.json'), `${ORIGIN}/package.json`);
    assert.equal(router._fileURL('/downloads/app.dmg'), `${ORIGIN}/downloads/app.dmg`);
    assert.equal(router._fileURL('/home'), null);
    assert.equal(router._fileURL('/release/v2/'), null);
  });

  test('a declared route wins over the extension rule', () => {
    router.base = '/';
    assert.equal(router._fileURL('/user/jane.doe'), null);   // :param value with a dot
    assert.equal(router._fileURL('/notes.md'), null);        // literal route key
  });

  test('under a base path, a leading slash means under the base', () => {
    router.base = '/axiom/';
    assert.equal(router._fileURL('/llms.txt'), `${ORIGIN}/axiom/llms.txt`);
    assert.equal(router._fileURL('/axiom/llms.txt'), `${ORIGIN}/axiom/llms.txt`);
    assert.equal(router._fileURL('/axiom/user/jane.doe'), null);
  });

  test('another origin is never ours to load', () => {
    router.base = '/';
    assert.equal(router._fileURL('https://elsewhere.example/app.dmg'), null);
  });
});
