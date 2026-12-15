import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { minify, minify_sync } from 'terser';
import { minify as cssoMinify } from 'csso';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT_DIR, 'src');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

let stats = {
  originalSize: 0,
  minifiedSize: 0,
  filesProcessed: 0
};

const BUILD_ID = Date.now().toString(36);
const TEXT_SCAN_EXTENSIONS = new Set(['.html', '.js', '.css', '.json', '.txt', '.svg', '.xml', '.webmanifest']);
const TEXT_REWRITE_EXTENSIONS = new Set(['.html', '.json', '.txt', '.svg', '.xml', '.webmanifest']);

// Import-map namespace aliases → their absolute dist target ({ "@core/": "/core/", ... }).
// Aliased module URLs are otherwise STABLE across deploys, so they must be cache-busted or a
// returning visitor pairs fresh entry code with stale deps. We CANNOT just append ?v= to the
// alias and lean on the import map: prefix maps with RELATIVE address values do not resolve a
// specifier that already carries a ?query — "Failed to resolve module specifier" broke prod on
// a downstream project (see its handoff note). So the build resolves the alias to
// its absolute path AND versions it: "@core/router.js" → "/core/router.js?v=ID" — the same form
// as relative imports, which always worked, and zero runtime import-map dependency.
const NAMESPACE_MAP = readNamespaceMap(path.join(ROOT_DIR, 'index.html'));

// Exact (non-slash) import-map aliases → their absolute dist target ({ "@state": "/core/state.js" }).
// Unlike the prefix aliases above, these carry no ".js" suffix, so stampImports' path regexes never
// catch them. Left bare, an exact alias is the ONLY kind of specifier in the built bundle that still
// depends on the runtime import map — and that map intermittently fails to apply on a cold load,
// throwing "Failed to resolve module specifier @state". Resolving exact aliases to absolute versioned
// paths (same form as the prefix aliases) removes the last import-map dependency from production JS.
const EXACT_ALIAS_MAP = readExactAliasMap(path.join(ROOT_DIR, 'index.html'));

function rewriteDistPathPrefix(value) {
  return String(value || '').replace(/\/src\//g, '/');
}

function normalizeDistIndexHtml() {
  const indexPath = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(indexPath)) return;

  let html = fs.readFileSync(indexPath, 'utf8');

  html = html.replace(/(<script\s+type="importmap">\s*)([\s\S]*?)(\s*<\/script>)/i, (match, open, jsonText, close) => {
    try {
      const parsed = JSON.parse(jsonText);
      const imports = parsed?.imports || {};
      for (const [key, specifier] of Object.entries(imports)) {
        let v = rewriteDistPathPrefix(specifier);
        // Cache-bust exact-file APP aliases (e.g. "@state" → "/core/state.js"): the query rides
        // in the VALUE, which the import-map spec allows. The built JS no longer needs these
        // entries (stampImports resolves them), but the map stays correct as a fallback for any
        // unstamped consumer (inline scripts, console). Skip vendor (/lib/) + prefix entries —
        // trailing-slash values MUST keep their bare trailing slash per the import-map spec.
        if (/\.js$/.test(v) && !v.includes('/lib/')) v += `?v=${BUILD_ID}`;
        imports[key] = v;
      }
      return `${open}${JSON.stringify(parsed, null, 2)}${close}`;
    } catch {
      return match.replace(/"\/src\//g, '"/');
    }
  });

  html = html.replace(/((?:href|src)="?)\/?src\//gi, '$1/');

  // Cache-bust the ENTRY module scripts (`<script type="module" src="/app.js">`).
  // stampImports only versions ES-module *import specifiers*, not these tags, so without this
  // an entry is served stale from a long browser cache after a deploy → an old module graph.
  html = html.replace(/(<script\s+type="module"\s+src=")(\/[^"?]+\.js)(")/gi, `$1$2?v=${BUILD_ID}$3`);

  // Cache-bust stylesheets the same way — their URLs are also stable across deploys.
  html = html.replace(/(<link\s+rel="stylesheet"\s+href=")(\/[^"?]+)(")/gi, `$1$2?v=${BUILD_ID}$3`);

  fs.writeFileSync(indexPath, html, 'utf8');
}

// Read the trailing-slash namespace aliases from the source import map and map each to its
// absolute dist path (source "/src/core/" → "/core/"). Explicit aliases like "@state" are
// excluded — they exact-match in the import map and never carry a ".js" suffix.
export function readNamespaceMap(indexHtmlPath) {
  if (!fs.existsSync(indexHtmlPath)) return {};
  const html = fs.readFileSync(indexHtmlPath, 'utf8');
  const mapMatch = html.match(/<script\s+type="importmap">\s*([\s\S]*?)\s*<\/script>/i);
  if (!mapMatch) return {};
  try {
    const imports = JSON.parse(mapMatch[1]).imports || {};
    const map = {};
    for (const [key, value] of Object.entries(imports)) {
      if (key.endsWith('/') && !key.startsWith('.') && !key.startsWith('/')) {
        // "/src/core/" → "/core/" (absolute dist path)
        map[key] = rewriteDistPathPrefix(String(value)).replace(/^\.?\//, '/');
      }
    }
    return map;
  } catch {
    return {};
  }
}

// Read the EXACT (non-slash) import-map aliases like "@state" and map each to its absolute dist
// path (source "/src/core/state.js" → "/core/state.js"). Trailing-slash prefix aliases are
// excluded — those belong to readNamespaceMap. Any ?query in the source value is dropped; the
// build re-applies a fresh ?v= when it resolves the specifier.
export function readExactAliasMap(indexHtmlPath) {
  if (!fs.existsSync(indexHtmlPath)) return {};
  const html = fs.readFileSync(indexHtmlPath, 'utf8');
  const mapMatch = html.match(/<script\s+type="importmap">\s*([\s\S]*?)\s*<\/script>/i);
  if (!mapMatch) return {};
  try {
    const imports = JSON.parse(mapMatch[1]).imports || {};
    const map = {};
    for (const [key, value] of Object.entries(imports)) {
      if (!key.endsWith('/') && !key.startsWith('.') && !key.startsWith('/')) {
        map[key] = rewriteDistPathPrefix(String(value)).replace(/^\.?\//, '/').replace(/\?.*$/, '');
      }
    }
    return map;
  } catch {
    return {};
  }
}

export function withVersion(specifier, buildId = BUILD_ID, namespaceMap = NAMESPACE_MAP, exactAliasMap = EXACT_ALIAS_MAP) {
  const value = String(specifier || '').trim();
  if (!value) return value;

  // Avoid duplicating cache-buster when query already exists.
  if (value.includes('?')) return value;

  // Relative/absolute path imports: version in place — these resolve without the import map.
  if (value.startsWith('./') || value.startsWith('../') || value.startsWith('/')) {
    return `${value}?v=${buildId}`;
  }

  // Exact import-map alias (e.g. @state): resolve to its absolute dist path AND version it, so
  // the built JS never depends on the runtime import map. Checked before the prefix loop because
  // an exact key like "@state" must win over any (hypothetical) overlapping prefix.
  if (Object.prototype.hasOwnProperty.call(exactAliasMap, value)) {
    return `${exactAliasMap[value]}?v=${buildId}`;
  }

  // Import-map namespace alias (e.g. @core/router.js): resolve to its absolute dist path AND
  // version it. We can't keep the alias and append ?v= — prefix maps with relative address
  // values won't resolve a query-bearing specifier, so "@core/x.js?v=ID" can fail to resolve.
  for (const [prefix, target] of Object.entries(namespaceMap)) {
    if (value.startsWith(prefix)) {
      return `${target}${value.slice(prefix.length)}?v=${buildId}`;
    }
  }

  // True bare specifier (external package): leave as-is.
  return value;
}

// Every module specifier in a source file: static import/export, and the literal or template of a
// dynamic import(). Found in Terser's syntax tree, never by pattern: a pattern also matched help
// text and comments that quote an import, and rewrote them. Returns { start, end } of the text
// between the quotes; for a template, up to the end of its last literal part.
function moduleSpecifiers(code) {
  const { ast } = minify_sync(code, { module: true, compress: false, mangle: false, format: { ast: true, code: false } });
  const found = [];
  const literal = (node) => {
    if (node?.TYPE === 'String') {
      const start = node.start.pos + 1;
      let end = start;
      while (code[end] !== code[start - 1]) end += code[end] === '\\' ? 2 : 1;
      found.push({ start, end });
    } else if (node?.TYPE === 'TemplateString') {
      const last = node.segments.at(-1);
      found.push({ start: node.segments[0].start.pos + 1, end: last.start.pos + 1 + last.raw.length });
    }
  };
  const seen = new Set();
  const walk = (node) => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (!node.TYPE) return;
    if (node.TYPE === 'Import' || node.TYPE === 'Export') literal(node.module_name);
    // Older Tersers model import() as a call to a symbol named "import".
    if (node.TYPE === 'DynamicImport' || (node.TYPE === 'Call' && node.expression?.name === 'import')) literal(node.args[0]);
    for (const key of Object.keys(node)) if (key !== 'start' && key !== 'end') walk(node[key]);
  };
  walk(ast);
  return found.sort((x, y) => x.start - y.start);
}

// Cache-bust every ES module specifier in a chunk of JS — static `from "x.js"`, bare side-effect
// `import "x.js"`, dynamic `import("x.js")`, and exact aliases such as "@state", which carry no
// ".js" — resolving aliases to absolute versioned paths via withVersion, so no shipped specifier
// depends on the runtime import map.
export function stampImports(code, buildId = BUILD_ID, namespaceMap = NAMESPACE_MAP, exactAliasMap = EXACT_ALIAS_MAP) {
  let out = '';
  let at = 0;
  for (const { start, end } of moduleSpecifiers(code)) {
    const specifier = code.slice(start, end);
    const ours = specifier.endsWith('.js') || Object.prototype.hasOwnProperty.call(exactAliasMap, specifier);
    out += code.slice(at, start) + (ours ? withVersion(specifier, buildId, namespaceMap, exactAliasMap) : specifier);
    at = end;
  }
  return out + code.slice(at);
}

// Cache-bust the lazy-route module paths stored as data: `path: "@features/x/x.js"` in ROUTES
// (src/app-routes.js). The router dynamically import()s config.path, so these resolve through
// the same path as literal imports — resolve the alias to an absolute versioned URL. Targets
// the `path:` object key specifically, so it never touches import/from statements — and only a
// path that names a module this build ships: `{ path: "/reports/paid.js" }` is the app's data.
export function stampRoutePaths(code, buildId = BUILD_ID, namespaceMap = NAMESPACE_MAP, ships = () => true) {
  return code.replace(
    /(\bpath\s*:\s*)(['"])([^'"]+\.js)\2/g,
    (match, prefix, quote, specifier) => {
      const stamped = withVersion(specifier, buildId, namespaceMap);
      if (ships(stamped.replace(/\?.*$/, ''))) return `${prefix}${quote}${stamped}${quote}`;
      if (Object.keys(namespaceMap).some((alias) => specifier.startsWith(alias))) throw new Error(`route path "${specifier}" names no module of this build`);
      return match;
    }
  );
}

// Is this route path a module of the build? The router imports it, so a relative one is its.
const shipsModule = (pathname) => fs.existsSync(path.join(SRC_DIR, new URL(pathname, 'https://dist.invalid/core/router.js').pathname));

// Root files the page or the PWA manifest names without a directory: favicon, touch icon, PWA icons.
// Nothing copied them before, so a built site linked a favicon it did not have.
export function rootAssets(html, manifestJson = '') {
  const named = [...html.matchAll(/<(?:link|img|script|source)\b[^>]*?\s(?:href|src)="([^"]+)"/gi)].map((m) => m[1]);
  try { named.push(...(JSON.parse(manifestJson).icons ?? []).map((icon) => icon.src)); } catch { /* no manifest, or not ours to validate */ }
  return [...new Set(named.map((u) => String(u).replace(/^\.?\//, '').replace(/[?#].*$/, '')).filter((u) => /^[\w.-]+\.\w+$/.test(u)))];
}

// Static imports of one built (terser-normalised) module: `import"x"`, `import{a}from"x"`,
// `import*as a from"x"`, `export{a}from"x"`, `export*from"x"`. Dynamic `import("x")` is excluded —
// those load on demand and are not part of the page's startup graph.
export function staticImports(code) {
  const out = [];
  // Only at a statement start (file start, `;`, `}`, a newline or a `/*! */` comment, then
  // whitespace): unanchored, the string "ins-export" read as an import (relayed 2026-12-07).
  for (const m of code.matchAll(/(?<=(?:^|[;}\n]|\*\/)\s*)(?:import|export)\s*(?:[\w$*{},\s]*?\bfrom\s*)?(["'])([^"'\n]+)\1/g)) out.push(m[2]);
  return out;
}

// Breadth-first static closure from entry URLs. read(pathname) returns the module source; every
// specifier is resolved against its importer ("./x.js?v=1" from "/a/b.js" becomes "/a/x.js?v=1").
// A BARE specifier throws, mapped or not: Cloudflare re-emits modulepreload links as a `Link:`
// response header, so Chrome resolves a preloaded module's imports before the import map exists and
// caches the failure per URL (proven on a downstream deploy, 2026-08-27).
export function moduleClosure(entries, read) {
  const base = 'https://dist.invalid/';
  const seen = new Set(), queue = [...entries];
  while (queue.length) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    for (const spec of staticImports(read(new URL(url, base).pathname))) {
      if (/^[a-z][a-z\d+.-]*:/i.test(spec)) continue; // a full URL to another host: not ours to preload
      if (!/^(\.{1,2})?\//.test(spec)) {
        throw new Error(`modulepreload: bare specifier "${spec}" in ${url} — a preloaded module cannot depend on the import map. Resolve the alias at build time (withVersion), or keep the module out of the startup graph.`);
      }
      const r = new URL(spec, new URL(url, base));
      queue.push(r.pathname + r.search);
    }
  }
  return [...seen];
}

// Insert one <link rel=modulepreload> per URL before the first module <script>. Refuses when the
// import map does not come first — a cheap check for hosts that leave the HTML alone. It is not
// what makes preload safe on Cloudflare; moduleClosure's bare-specifier refusal is.
export function injectModulePreload(html, urls) {
  const at = html.search(/<script\s+type="module"/i);
  if (at < 0) throw new Error('modulepreload: index.html has no module <script> to preload for');
  const map = html.search(/<script\s+type="importmap"/i);
  if (map > at) throw new Error('modulepreload: the import map must precede the first module <script>');
  if (!urls.length) return html;
  const links = urls.map((u) => `<link rel="modulepreload" href="${u}">`).join('\n  ');
  return html.replace(/(\n\s*)(<script\s+type="module")/i, `$1${links}$1$2`);
}

// The browser discovers a module's imports only when that module arrives, so the startup graph
// loads as sequential round trips (6 for the template itself, 12 in a downstream project). Listing the whole
// startup closure — the entry scripts plus the default route's module — as <link rel=modulepreload>
// fetches it in one. Caching is untouched: modules stay versioned by ?v=, never immutable.
async function emitModulePreload() {
  const indexPath = path.join(DIST_DIR, 'index.html');
  const html = fs.readFileSync(indexPath, 'utf8');
  const scripts = [...html.matchAll(/<script\s+type="module"\s+src="([^"]+)"/gi)].map((m) => m[1]);
  const { ROUTES, DEFAULT_ROUTE } = await import(pathToFileURL(path.join(DIST_DIR, 'app-routes.js')).href);
  const entries = [...scripts, ROUTES?.[DEFAULT_ROUTE]?.path].filter(Boolean);
  const read = (pathname) => {
    const file = path.join(DIST_DIR, decodeURIComponent(pathname));
    if (!file.startsWith(DIST_DIR + path.sep) || !fs.existsSync(file)) throw new Error(`modulepreload: ${pathname} is imported but not in dist`);
    return fs.readFileSync(file, 'utf8');
  };
  const urls = moduleClosure(entries, read).filter((u) => !scripts.includes(u)); // the entry <script>s already fetch at parse time
  fs.writeFileSync(indexPath, injectModulePreload(html, urls), 'utf8');
  console.log(`Module preload: ${urls.length} modules listed in index.html`);
}

async function main() {
  console.log('\x1b[1m\x1b[36m⚡ Axiom Build System ⚡\x1b[0m\n');

  // 1. Clean Dist
  if (fs.existsSync(DIST_DIR)) {
    console.log('Cleaning dist...');
    fs.rmSync(DIST_DIR, { recursive: true, force: true });
  }
  fs.mkdirSync(DIST_DIR);

  // 2. Copy Index & Manifest
  copyFile('index.html');
  copyFile('manifest.json');
  copyFile('axiom-config.js'); // public runtime config — see SECURITY.md (skipped if absent)
  copySw(); // stamps __BUILD_ID__ into the cache name (see tools/templates/sw.js)
  copyFile('_headers'); // Cloudflare Pages/Workers Assets cache policy (no-op on GitHub Pages)
  const textOf = (name) => { try { return fs.readFileSync(path.join(ROOT_DIR, name), 'utf8'); } catch { return ''; } };
  for (const name of rootAssets(textOf('index.html'), textOf('manifest.json'))) {
    if (!fs.existsSync(path.join(DIST_DIR, name))) copyFile(name); // skipped if absent
  }
  copyDir('assets');
  copyDir('public');
  copyDir('data');
  copyDir('lib');
  normalizeDistIndexHtml();

  // 3. Process Src
  console.log('Processing src...');
  await processDir(SRC_DIR, DIST_DIR);
  assertNoSrcReferencesInDist();
  assertNoAliasConflicts();
  await emitModulePreload(); // before the id guard, so it checks the preload URLs too
  assertSingleCacheBustId();

  printNutritionFacts();
}

function collectFilesRecursive(dirPath, result = []) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectFilesRecursive(fullPath, result);
      continue;
    }
    result.push(fullPath);
  }
  return result;
}

function buildLineNumberIndex(text) {
  const index = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') index.push(i + 1);
  }
  return index;
}

function findLineNumber(lineStartIndex, position) {
  let low = 0;
  let high = lineStartIndex.length - 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    if (lineStartIndex[mid] <= position) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return Math.max(1, high + 1);
}

function assertNoSrcReferencesInDist() {
  const violations = [];
  const files = collectFilesRecursive(DIST_DIR);
  const libPrefix = path.join(DIST_DIR, 'lib') + path.sep;

  for (const filePath of files) {
    // Vendor libraries (three.js etc.) legitimately contain "/src/" in doc URLs — skip them.
    if (filePath.startsWith(libPrefix)) continue;

    const ext = path.extname(filePath).toLowerCase();
    if (!TEXT_SCAN_EXTENSIONS.has(ext)) continue;

    const content = fs.readFileSync(filePath, 'utf8');
    if (!content.includes('/src/')) continue;

    const lineStartIndex = buildLineNumberIndex(content);
    const pattern = /\/src\//g;
    let match;
    while ((match = pattern.exec(content)) !== null) {
      const line = findLineNumber(lineStartIndex, match.index);
      violations.push({
        file: path.relative(ROOT_DIR, filePath),
        line
      });
      if (violations.length >= 25) break;
    }

    if (violations.length >= 25) break;
  }

  if (violations.length === 0) return;

  console.error('\n❌ Build guard failed: unresolved /src/ references found in dist output.');
  violations.forEach((v) => {
    console.error(` - ${v.file}:${v.line}`);
  });
  if (violations.length >= 25) {
    console.error(' - (truncated to first 25 violations)');
  }
  throw new Error('Hard-fail guard blocked build. Resolve /src/ paths before deploy.');
}

/**
 * Build guard: detect imports that use a namespace prefix when an explicit
 * alias exists for the same file.  Namespace-resolved paths skip cache-busting,
 * creating a second module instance and a split-singleton bug.
 *
 * Example: "@state" → "/src/core/state.js"  (explicit, gets ?v=)
 *          "@core/state.js" via "@core/" namespace  (no ?v=)
 *          → two module instances in the browser.
 */
function assertNoAliasConflicts() {
  const indexPath = path.join(ROOT_DIR, 'index.html');
  if (!fs.existsSync(indexPath)) return;

  const html = fs.readFileSync(indexPath, 'utf8');
  const mapMatch = html.match(/<script\s+type="importmap">\s*([\s\S]*?)\s*<\/script>/i);
  if (!mapMatch) return;

  let imports;
  try {
    imports = JSON.parse(mapMatch[1]).imports || {};
  } catch { return; }

  // Collect namespace prefixes  (e.g. "@core/" → "/src/core/")
  const namespaces = {};
  for (const [key, value] of Object.entries(imports)) {
    if (key.endsWith('/')) namespaces[key] = value;
  }

  // For each explicit (non-namespace) alias, check if a namespace would also
  // resolve to the same file.  Build a map: "bad specifier" → "correct alias".
  const conflicts = {}; // e.g. { "@core/state.js": "@state" }
  for (const [alias, target] of Object.entries(imports)) {
    if (alias.endsWith('/')) continue; // skip namespaces
    for (const [nsKey, nsBase] of Object.entries(namespaces)) {
      if (!target.startsWith(nsBase)) continue;
      const remainder = target.slice(nsBase.length);
      const nsSpecifier = nsKey + remainder; // e.g. "@core/state.js"
      if (nsSpecifier !== alias) {
        conflicts[nsSpecifier] = alias;
      }
    }
  }

  if (Object.keys(conflicts).length === 0) return;

  // Scan source files for bad specifiers
  const violations = [];
  const srcFiles = collectFilesRecursive(SRC_DIR);
  const importPattern = /from\s+['"]([^'"]+)['"]/g;

  for (const filePath of srcFiles) {
    if (path.extname(filePath).toLowerCase() !== '.js') continue;
    const content = fs.readFileSync(filePath, 'utf8');
    let match;
    importPattern.lastIndex = 0;
    while ((match = importPattern.exec(content)) !== null) {
      const specifier = match[1];
      if (conflicts[specifier]) {
        const lineStartIndex = buildLineNumberIndex(content);
        const line = findLineNumber(lineStartIndex, match.index);
        violations.push({
          file: path.relative(ROOT_DIR, filePath),
          line,
          bad: specifier,
          fix: conflicts[specifier]
        });
      }
      if (violations.length >= 25) break;
    }
    if (violations.length >= 25) break;
  }

  if (violations.length === 0) return;

  console.error('\n❌ Build guard failed: import alias conflicts detected.');
  console.error('   These imports resolve via namespace (no cache-bust) instead of their explicit alias.');
  console.error('   This creates duplicate module instances and split-singleton bugs in production.\n');
  violations.forEach((v) => {
    console.error(` - ${v.file}:${v.line}  "${v.bad}" → use "${v.fix}"`);
  });
  throw new Error('Hard-fail guard blocked build. Fix aliased imports before deploy.');
}

/**
 * Build guard: cache-busting has ONE owner — this file's BUILD_ID. If a second
 * stamping pass exists anywhere (a deploy script, a post-build step), module
 * preloads/imports can carry MISMATCHED ids: the preload is wasted and the module
 * downloads twice, and prerendered pages ship unversioned heads. Scoped to .js/.css
 * URLs so intentional hand-bumped IMAGE busters (e.g. tile.jpg?v=4) are exempt.
 */
function assertSingleCacheBustId() {
  const ids = new Map(); // id → first "file:line" seen
  const files = collectFilesRecursive(DIST_DIR);
  const libPrefix = path.join(DIST_DIR, 'lib') + path.sep;
  const pattern = /\.(?:js|css)\?v=([A-Za-z0-9.-]+)/g;

  for (const filePath of files) {
    if (filePath.startsWith(libPrefix)) continue;
    const ext = path.extname(filePath).toLowerCase();
    if (!TEXT_SCAN_EXTENSIONS.has(ext)) continue;

    const content = fs.readFileSync(filePath, 'utf8');
    let match;
    pattern.lastIndex = 0;
    while ((match = pattern.exec(content)) !== null) {
      if (!ids.has(match[1])) {
        const line = findLineNumber(buildLineNumberIndex(content), match.index);
        ids.set(match[1], `${path.relative(ROOT_DIR, filePath)}:${line}`);
      }
    }
  }

  if (ids.size <= 1) return;

  console.error('\n❌ Build guard failed: multiple cache-bust ids found in dist output.');
  console.error('   Cache-busting has ONE owner (minify.js BUILD_ID). A second ?v= pass causes');
  console.error('   preload/import id mismatches → wasted preloads and double downloads.\n');
  for (const [id, where] of ids) {
    console.error(` - ?v=${id}  (first seen ${where})`);
  }
  throw new Error('Hard-fail guard blocked build. Remove the second cache-bust pass.');
}

function copyFile(name) {
  const srcPath = path.join(ROOT_DIR, name);
  if (fs.existsSync(srcPath)) {
    fs.copyFileSync(srcPath, path.join(DIST_DIR, name));
    console.log(`Copied ${name}`);
  }
}

// Service worker: the cache name carries the build id so every deploy gets an isolated,
// internally consistent cache and activate() can purge the previous build's. Verbatim
// copy when the file has no placeholder (hand-versioned workers keep working).
function copySw() {
  const srcPath = path.join(ROOT_DIR, 'sw.js');
  if (!fs.existsSync(srcPath)) return;
  const stamped = fs.readFileSync(srcPath, 'utf8').replace(/__BUILD_ID__/g, BUILD_ID);
  fs.writeFileSync(path.join(DIST_DIR, 'sw.js'), stamped);
  console.log(`Copied sw.js (build ${BUILD_ID})`);
}

function copyDir(name) {
  const srcPath = path.join(ROOT_DIR, name);
  const destPath = path.join(DIST_DIR, name);
  if (fs.existsSync(srcPath)) {
    fs.cpSync(srcPath, destPath, { recursive: true });
    console.log(`Copied ${name}/`);
  }
}

async function processDir(currentSrc, currentDist) {
  if (!fs.existsSync(currentDist)) {
    fs.mkdirSync(currentDist);
  }

  const entries = fs.readdirSync(currentSrc, { withFileTypes: true });

  for (const entry of entries) {
    const srcPath = path.join(currentSrc, entry.name);
    const distPath = path.join(currentDist, entry.name);

    if (entry.isDirectory()) {
      await processDir(srcPath, distPath);
    } else {
      await processFile(srcPath, distPath);
    }
  }
}

/** Build one source file into dist. Any failure fails the build: copying the original instead
 *  shipped modules no browser could parse, under a "Build Complete". */
export async function processFile(srcPath, distPath) {
  const ext = path.extname(srcPath).toLowerCase();

  try {
    let original = 0;
    let minified = 0;

    if (ext === '.js') {
      let code = fs.readFileSync(srcPath, 'utf8');
      original = Buffer.byteLength(code, 'utf8');

      // BUILD FIX: Rewrite absolute /src/ paths to root paths for distribution
      code = rewriteDistPathPrefix(code);

      // CACHE BUSTING: version relative/absolute imports in place, and resolve import-map
      // aliases (@state, @core/*, @shared/*, @features/*) to absolute versioned paths.
      code = stampImports(code);
      // Also bust the lazy-route data paths (ROUTES `path:` values) that the router import()s.
      code = stampRoutePaths(code, BUILD_ID, NAMESPACE_MAP, shipsModule);

      const result = await minify(code, { module: true });
      // '' is a real result: a module that is only comments minifies to nothing.
      if (typeof result.code === 'string') {
        fs.writeFileSync(distPath, result.code, 'utf8');
        minified = Buffer.byteLength(result.code, 'utf8');
      } else {
        throw new Error(`Terser failed for ${srcPath}`);
      }
    } else if (ext === '.css') {
      let code = fs.readFileSync(srcPath, 'utf8');
      original = Buffer.byteLength(code, 'utf8');

      // BUILD FIX: Rewrite absolute /src/ paths to root paths for distribution
      code = rewriteDistPathPrefix(code);

      const result = cssoMinify(code);
      fs.writeFileSync(distPath, result.css, 'utf8');
      minified = Buffer.byteLength(result.css, 'utf8');
    } else {
      // Rewrite text-based non-code assets to keep dist path-safe for new content.
      if (TEXT_REWRITE_EXTENSIONS.has(ext)) {
        const content = fs.readFileSync(srcPath, 'utf8');
        const rewritten = rewriteDistPathPrefix(content);
        fs.writeFileSync(distPath, rewritten, 'utf8');
        original = Buffer.byteLength(content, 'utf8');
        minified = Buffer.byteLength(rewritten, 'utf8');
      } else {
        // Direct copy for binary/non-text assets.
        fs.copyFileSync(srcPath, distPath);
        const stat = fs.statSync(srcPath);
        original = stat.size;
        minified = stat.size;
      }
    }

    stats.originalSize += original;
    stats.minifiedSize += minified;
    stats.filesProcessed++;

  } catch (err) {
    throw new Error(`${path.relative(ROOT_DIR, srcPath)}: ${err.message}`, { cause: err });
  }
}

function printNutritionFacts() {
  const savings = stats.originalSize - stats.minifiedSize;
  const percent = ((savings / stats.originalSize) * 100).toFixed(1);

  const formatSize = (bytes) => (bytes / 1024).toFixed(2) + ' KB';

  console.log('\n\x1b[1m\x1b[47m\x1b[30m  Build Nutrition Facts  \x1b[0m');
  console.log('───────────────────────');
  console.log(`Files Processed:  ${stats.filesProcessed}`);
  console.log('───────────────────────');
  console.log(`Original Size:    ${formatSize(stats.originalSize)}`);
  console.log(`Minified Size:    \x1b[32m${formatSize(stats.minifiedSize)}\x1b[0m`);
  console.log('───────────────────────');
  console.log(`Total Savings:    ${percent}% (${formatSize(savings)})`);
  console.log('───────────────────────\n');
  console.log('\x1b[32m✅ Build Complete.\x1b[0m Dist is ready.');
}

// Run the build only when invoked directly (node tools/minify.js), not when imported
// by tests — importing must not trigger a full dist rebuild.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
