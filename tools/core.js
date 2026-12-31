#!/usr/bin/env node
/**
 * tools/core.js — the runtime core as a versioned unit: core.json names its version and the
 * sha256 of every file a project copies, so a copy can be told apart from a fork.
 *
 *   node tools/core.js --check               core.json matches the tree
 *   node tools/core.js --write <x.y.z>       record the tree as version x.y.z (must go up if a file changed)
 *   node tools/core.js --against <dir>       compare a project's copy with this one
 *
 * Output is JSON on stdout. Per file, --against says:
 *   current   the same bytes as here
 *   behind    untouched since it was copied, but this core has moved on: safe to replace
 *   modified  edited since it was copied: read the diff before replacing
 *   differs   not the same, and the copy has no core.json to say which of the two it is
 *   missing   not in the copy
 * Copy core.json along with the files; it is what separates `behind` from `modified`.
 *
 * Exit codes: 0 matches · 1 does not match · 2 usage, or nothing to compare.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const CORE_FILES = [
  ...['announce', 'auth-redirect', 'focus-order', 'focus-walker', 'gateway', 'logger', 'observe', 'router', 'state'].map((n) => `src/core/${n}.js`),
  'src/shared/base-component.js',
];
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

/** CRLF is folded so a Windows checkout is not reported as an edit. */
const hash = (file) => (fs.existsSync(file)
  ? crypto.createHash('sha256').update(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')).digest('hex')
  : null);
export const hashes = (root) => Object.fromEntries(CORE_FILES.map((f) => [f, hash(path.join(root, f))]));
export const readRecord = (root) => {
  const file = path.join(root, 'core.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
};
const changed = (a, b) => CORE_FILES.filter((f) => a?.[f] !== b?.[f]);
const newer = (next, prev) => {
  const [a, b] = [next, prev].map((v) => v.match(SEMVER).slice(1).map(Number));
  const i = a.findIndex((n, k) => n !== b[k]);
  return i >= 0 && a[i] > b[i];
};

export const check = (root) => {
  const record = readRecord(root);
  const files = changed(record?.files, hashes(root));
  return { ok: !!record && !files.length, version: record?.version ?? null, changed: files,
    ...(files.length && { fix: 'node tools/core.js --write <next version>, and say what changed in CHANGELOG.md' }) };
};

export const write = (root, version) => {
  if (!SEMVER.test(version ?? '')) throw new Error('--write needs a version, x.y.z');
  const record = readRecord(root);
  const files = hashes(root);
  const gone = CORE_FILES.filter((f) => !files[f]);
  if (gone.length) throw new Error(`missing core files: ${gone.join(', ')}`);
  if (record && changed(record.files, files).length && !newer(version, record.version)) {
    throw new Error(`the core changed since ${record.version}; ${version} is not a newer version`);
  }
  fs.writeFileSync(path.join(root, 'core.json'), `${JSON.stringify({ name: 'axiom-core', version, files }, null, 2)}\n`);
  return { ok: true, version };
};

export const against = (root, copy) => {
  const [ours, theirs, record] = [hashes(root), hashes(copy), readRecord(copy)];
  const files = Object.fromEntries(CORE_FILES.map((f) => [f,
    !theirs[f] ? 'missing'
      : theirs[f] === ours[f] ? 'current'
      : !record?.files?.[f] ? 'differs'
      : theirs[f] === record.files[f] ? 'behind' : 'modified']));
  return { ok: Object.values(files).every((s) => s === 'current'), version: readRecord(root)?.version ?? null, copyVersion: record?.version ?? null, files };
};

const main = ([mode, arg]) => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  try {
    let result;
    if (mode === '--check') result = check(root);
    else if (mode === '--write') result = write(root, arg);
    else if (mode === '--against' && arg && fs.existsSync(path.join(arg, 'src'))) result = against(root, path.resolve(arg));
    else throw new Error('usage: node tools/core.js --check | --write <x.y.z> | --against <project dir, holding src/>');
    console.log(JSON.stringify(result, null, 2));
    return result.ok ? 0 : 1;
  } catch (e) {
    console.error(`core: ${e.message}`);
    return 2;
  }
};
if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
