/**
 * The feature generator runs in a tree holding the developer's work. It must never write
 * over any of it, and what it writes must at least parse.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOL = fileURLToPath(new URL('./create-feature.js', import.meta.url));
const inTemp = (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'axiom-feature-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  fs.writeFileSync(path.join(cwd, 'package.json'), '{"type":"module"}'); // --check parses as a module
  return { cwd, run: (...args) => spawnSync(process.execPath, [TOOL, ...args], { cwd, encoding: 'utf8' }) };
};

test('a second run refuses, and leaves the edited feature as it was', (t) => {
  const { cwd, run } = inTemp(t);
  assert.equal(run('profile').status, 0);
  const file = path.join(cwd, 'src/features/profile/profile.js');
  fs.appendFileSync(file, '// my work\n');
  const before = fs.readFileSync(file, 'utf8');
  const again = run('profile');
  assert.equal(again.status, 2);
  assert.match(again.stderr, /already exists/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

for (const name of ['profile', 'order-history', 'step2']) {
  test(`"${name}" generates modules that parse`, (t) => {
    const { cwd, run } = inTemp(t);
    assert.equal(run(name).status, 0);
    for (const f of [`${name}.js`, `${name}-api.js`]) {
      const check = spawnSync(process.execPath, ['--check', path.join(cwd, 'src/features', name, f)], { encoding: 'utf8' });
      assert.equal(check.status, 0, check.stderr);
    }
    assert.match(fs.readFileSync(path.join(cwd, 'src/features', name, `${name}.js`), 'utf8'), new RegExp(`define\\('${name}-ui'`));
  });
}

for (const name of ['../escape', 'Profile', 'a b', '2fast', 'x-', '']) {
  test(`"${name}" is refused before anything is written`, (t) => {
    const { cwd, run } = inTemp(t);
    assert.equal(run(name).status, 1);
    assert.equal(fs.existsSync(path.join(cwd, 'src')), false);
  });
}
