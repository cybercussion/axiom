/**
 * MANIFEST.toml names the files a downstream project copies. The list has to be closed
 * under imports: a file it misses is a broken core in every copy (focus-order.js and
 * auth-redirect.js were missing until 2026-12).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { staticImports } from './minify.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const claim = fs.readFileSync(path.join(ROOT, 'MANIFEST.toml'), 'utf8').match(/The borrowable core is ([\s\S]*?)"\nmaturity/)[1];
const borrowable = [...claim.match(/src\/core\/\{([^}]+)\}\.js/)[1].split(',').map((n) => `src/core/${n}.js`), 'src/shared/base-component.js'];
const appOwned = ['src/core/config.js', 'src/core/auth.js', 'src/core/auth-helpers.js'];

test('every import of the borrowable core is on the list, or named as app-owned', () => {
  assert.ok(claim.includes('src/core/config.js') && claim.includes('src/core/auth.js'), 'the app-owned files are no longer named');
  const known = new Set([...borrowable, ...appOwned]);
  const missing = [];
  for (const file of borrowable) {
    for (const spec of staticImports(fs.readFileSync(path.join(ROOT, file), 'utf8'))) {
      const target = spec === '@state' ? 'src/core/state.js'
        : spec.startsWith('.') ? path.posix.join(path.posix.dirname(file), spec)
        : spec.replace(/^@(core|shared)\//, 'src/$1/');
      if (!known.has(target)) missing.push(`${file} imports ${target}`);
    }
  }
  assert.deepEqual(missing, []);
});
