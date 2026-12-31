import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CORE_FILES, against, check, write } from './core.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const tree = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiom-core-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const f of CORE_FILES) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), `// ${f}\n`);
  }
  return dir;
};
const edit = (dir, f, text = '// edited\n') => fs.writeFileSync(path.join(dir, f), text);

test('core.json records this tree: a core change needs a new version', () => {
  const result = check(ROOT);
  assert.ok(result.ok, JSON.stringify(result));
});

test('the core list is the one MANIFEST.toml tells projects to copy', () => {
  const claim = fs.readFileSync(path.join(ROOT, 'MANIFEST.toml'), 'utf8').match(/src\/core\/\{([^}]+)\}\.js \+ src\/shared\/base-component\.js/);
  assert.deepEqual([...claim[1].split(',').map((n) => `src/core/${n}.js`), 'src/shared/base-component.js'].sort(), [...CORE_FILES].sort());
});

test('a changed core cannot be recorded under the same or an older version', (t) => {
  const dir = tree(t);
  write(dir, '1.9.0');
  edit(dir, CORE_FILES[0]);
  assert.deepEqual(check(dir).changed, [CORE_FILES[0]]);
  assert.throws(() => write(dir, '1.9.0'), /not a newer version/);
  assert.throws(() => write(dir, '1.2.0'), /not a newer version/);
  assert.throws(() => write(dir, 'next'), /x\.y\.z/);
  write(dir, '1.10.0');
  assert.equal(check(dir).ok, true);
});

test('a copy says which files are current, behind, modified and missing', (t) => {
  const [core, copy] = [tree(t), tree(t)];
  write(core, '1.0.0');
  write(copy, '1.0.0');
  const [moved, touched, gone] = CORE_FILES;
  edit(core, moved, '// new upstream\n');
  write(core, '1.1.0');
  edit(copy, touched);
  fs.rmSync(path.join(copy, gone));
  const result = against(core, copy);
  assert.equal(result.ok, false);
  assert.deepEqual([result.version, result.copyVersion], ['1.1.0', '1.0.0']);
  assert.deepEqual([moved, touched, gone, CORE_FILES[3]].map((f) => result.files[f]), ['behind', 'modified', 'missing', 'current']);
  fs.rmSync(path.join(copy, 'core.json'));
  assert.equal(against(core, copy).files[moved], 'differs');
});

test('a CRLF checkout is the same core', (t) => {
  const [core, copy] = [tree(t), tree(t)];
  edit(copy, CORE_FILES[0], `// ${CORE_FILES[0]}\r\n`);
  assert.equal(against(core, copy).ok, true);
});
