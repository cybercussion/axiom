# Changelog — Axiom core

What changed in the runtime the fleet copies: `src/core/`, `src/shared/base-component.js`, and the `tools/` that ship with them. Versioning policy: [docs/contracts.md](docs/contracts.md#versioning). The version is in `core.json`; `node tools/core.js --against <project>` compares a copy.

## 1.1.1 — 2026-12-31

`BaseComponent` only. Both found by a downstream project.

- **Fixed:** a failure in `onRendered()` replaced everything `render()` had drawn, so one late error could end a running iframe or video. The content now stays, with the notice above it.
- **Fixed:** a failure from a visit that was over drew its notice over the current one: a `setup()` that rejected after its element had moved, or a listener that remounted the component. It is now logged, with no event and no notice.

## 1.1.0 — 2026-12-31

Development only; production behaves as before.

**Take with it, if you keep them:** `tests/core/state.test.js` (the old one writes inside held state, so it now throws), the new `tests/core/state-frozen.test.js`, and `types/core/state.d.ts` (or run `npm run types`).

- **Added:** a write inside a held state value throws. `state.data.list[0] = x` used to do nothing, quietly; the store now freezes the plain objects and arrays it holds when `ENV` is not `production`. **When you take this, run your app locally:** code that changes an object after storing it, or sorts a held array in place, throws where it used to go unnoticed. Copy first (`toSorted()`, `{ ...value }`).
- **Added:** `state.mutate()` rejects a function payload. It takes the changed fields; a function was stored as the data. The REST and GraphQL guides taught the function form and are corrected.

## 1.0.0 — 2026-12-31

The first numbered version: the core as it stood, with no code change. It includes everything listed below, which accumulated before the core had numbers.

- **Added:** `core.json` and `tools/core.js`. **Projects that copy the core: take `core.json` with the files.** Without it a copy can only be called different, not behind or edited.
- **Fixed since the reviews below:** a component removed and re-added while loading reported itself rendered too early, and a module of only comments failed the build.

## Before 1.0.0 — the fourth and fifth reviews (2026-12-14)

Two independent reviews scored what the first three had not — [the scores and the ledger](docs/superpowers/specs/2026-12-14-review-4-ledger.md). Every finding was reproduced before it was fixed, most of them in a real browser, and each fix has a test that failed first.

**Core and `BaseComponent`** — take these together:
- **Fixed:** blocked session storage turned every valid route into the 404, and a full quota stopped navigation. Storage is now best-effort in the router.
- **Fixed:** `gateway` sent an empty request for `false` and `0`.
- **Fixed:** a deploy under an open tab gave the next lazy route a second state store. The router notices and reloads the page, at most once per build per tab. Undeclared routes now carry the build's `?v=`.
- **Fixed:** an element that left the page during `setup()` went on to render and subscribe, for good. `setup()` is now the last thing that runs for it.

- **Changed:** the core's size budget rises from 15 to 15.5 KB Brotli; these fixes cost 0.3 KB (15.0 KB shipped).

**Features and controls:**
- **Fixed:** `/counter` hung its navigation when its API module failed to load; counter, sidebar and nav orchestrator kept following the theme after they were removed; `/login` could redirect a user who had already left it.
- **Fixed:** a form reset left toggle, stepper, slider, knob and dipswitch at their edited values.
- **Fixed:** progress, skeleton, button spinner, route progress and LED stop looping under reduced motion. The LED had a rule for it, which a more specific selector beat.

**Tools:**
- **Fixed:** `npm run feature` wrote over an existing feature (it now exits 2 and writes nothing), and a hyphenated name generated invalid JavaScript. Names that cannot be a custom element are refused.
- **Fixed:** the build shipped a file it could not minify and reported success. It now fails. **A copy that relied on the fallback will fail its next build, naming the file.**
- **Fixed:** cache stamping rewrote strings that quote an import, and data whose `path` ends in `.js`. Specifiers now come from Terser's syntax tree; a route path is stamped only if it names a module of the build, and an aliased one that does not fails the build.
- **Fixed:** the build left out root files the page links, the favicon among them.
- **Fixed:** the opt-in service worker deleted every other cache on its origin and could answer from them, and served a stale `axiom-config.js` (still possible for as long as a host's own `max-age` on that file allows; `_headers` allows none). `sw.js` is copied once and then yours: **existing PWAs must take the new template by hand.**
- **Fixed:** `MANIFEST.toml`'s list of files to copy was missing `auth-redirect.js` and `focus-order.js`. A test keeps it closed under imports.

## Before 1.0.0 — the review response (2026-09-10 → 2026-09-11)

Every criticism in the external review, and what happened to it: [the ledger](docs/superpowers/specs/2026-09-11-review-response-design.md).

### Second review — defensibility (2026-09-11)

The second review's claims were tested before anything was built — [the validation](docs/superpowers/specs/2026-09-11-review-2-validation.md). What the tests found, and what shipped:

- **Fixed:** a navigation that lost left its data on the page that won — `/item/1` (slow) then `/item/2` showed item 1; a loader honouring its signal flashed an error instead. `state.query()` and `gateway` now take a `signal`; an aborted query writes nothing. (`00e8f70`)
- **Fixed:** a component that threw in `setup()`/`render()` left its navigation half-committed forever. Contained now: a bubbling, cancelable `axiom:component-error`, a fallback in the component's own shadow root, and `rendered` always resolves. (`188a660`)
- **Fixed:** `state.set('__proto__', …)` replaced the store's prototype. The store has none now. (`00e8f70`)
- **Fixed:** the logger read messages as format directives (CodeQL). (`a791a69`)
- **Added:** `state.query(…, { signal })`, gateway `{ signal }`, `axiom:component-error`. (`00e8f70`, `188a660`)
- **Tests:** a seeded property test for concurrent mutations (50,000 sequences checked); invariant tests for the navigation race and component containment; the full browser suite on Chromium, WebKit and Firefox in CI. (`dc5b7e0`, `6bf5ba0`)
- **Docs:** a contract per primitive (`docs/contracts.md`); a threat model and "Axiom does not make your application secure" (`SECURITY.md`); "When NOT to use Axiom" (README); auth documented as a placeholder.
- **Repository:** Dependabot alerts and security updates, and CodeQL default setup, are on.
- **Added:** route changes are announced to screen readers (`@core/announce.js`, reconciled from the fleet's never-imported announce-bus); a template `/login` (reconciled from a downstream project) that says so when no provider is configured — the dock's Login link no longer lands on the 404; `rel="external"` opts a same-origin link out of client routing (reconciled from a downstream project).
- **Fixed:** `/components` reflowed its whole layout on load — CLS 1.09 measured on the live site. Two races: shadow roots rendered before the fetched theme arrived, and the nav orchestrator measured the dock before it had drawn, read it as a sidebar and padded the content 1280 px. The shared theme is now read from the page's own `<link>` (no second request; full before any component connects), and the orchestrator measures after `rendered`. (`1314916`)
- **Added:** a bound on a view transition the browser never starts — after 1 s the router skips it and commits. (`1314916`) It did **not** cure the WebKit-on-Linux CI stall that prompted it: the traces of runs 34629597306 and 34635441704 show no timer firing for 5–9 s — the bound's own included — while a navigation starts a transition from `/components`. The page's main thread is blocked, most likely capturing the transition on the GPU-less runner; local WebKit takes milliseconds. The browser suite gives WebKit's assertions room instead. (`601e789`)
- **Added:** a budget for the runtime core — `tools/weigh.js --check` fails past 13 KB Brotli (12.2 KB today), and the README states it; a layout-shift ceiling and layout invariants in the browser suite; `npm run bench`, reported and never gated. (`1314916`)
- **Tests:** the browser suite counts the logger's errors (it prints every level through `console.log`). Each new invariant fails against the code before its fix. (`1314916`)
- **Added:** runtime events on `window` — `axiom:navigation`, `axiom:request`, `axiom:mutation`, `axiom:auth` — each `start` ending exactly once with the same id; `observe(fn)` from `@core/observe.js`. No detail carries headers, bodies, payloads or tokens. (`c1f87c7`)
- **Changed:** the core's size budget rises from 13 to 14 KB Brotli; the events cost 0.8 KB (13.1 KB shipped). (`c1f87c7`)
- **Changed:** the router carries nothing of the app's — page titles are a route's `title`; `appName` and `loginPath` are `router.init()` options; the dead `env-config.js` lookup and `_scrollTimeout` are gone. `router.js` can be borrowed byte-for-byte, and `MANIFEST.toml` declares the runtime core canonical. (`5e90a18`)
- **Tools:** `tools/types.js` drops top-level exports tagged `@internal` from the declarations — tsc's `stripInternal` leaves them in when the source is JavaScript. (`c1f87c7`)

### Breaking — for projects that copy the core

- **The router carries no app titles.** `ROUTE_TITLES` is gone: give each route a `title`, and pass `appName` (and `loginPath`, if it isn't `/login`) to `router.init()`. Lazy-route cache-busting is the build's — `tools/minify.js` stamps `path:` values — so the router no longer reads a `?v=` off an `env-config.js` script tag. (`5e90a18`)

- **`BaseComponent` renders only after the theme.** A page that links `theme.css` in its `<head>` sees no change. A page that doesn't now waits for the fetched theme before `render()`, so code after `super.connectedCallback()` that touches the shadow DOM belongs in `onRendered()`. A component that owns its shadow root outright should override `render()` — the default draws a `<slot>`. (`1314916`)

- **`core/state.js` declares no application keys.** `audioLevel`, `captionsEnabled`, `autoplayEnabled`, `sessionId` and `items` are gone from core. Declare yours with `state.define()` in your own module and import it from whatever reads those keys — `src/app-state.js` is the pattern, and it keeps the historical storage keys so saved settings survive. (`124b2c2`)
- **`auth.logout()` no longer clears `sessionId`.** Clear application session state when `user` becomes `null`. (`124b2c2`)
- **`state.redirectAfterAuth` is removed.** It never worked: it persisted to sessionStorage while the router reads localStorage. (`124b2c2`)

### Changed

- Gateway failures are `GatewayError`s — still `Error`s, with the same message for non-2xx responses. (`b9413f1`)
- Terminal navigation failures no longer overwrite `document.body`; they emit `axiom:router-error`. (`a6390fe`)
- `npm start` runs `tools/serve.js` instead of fetching `serve` through npx. (`f9dfce7`)

### Added

- `state.update(key, fn)` (`76b25b0`) and `state.define(key, options)` (`124b2c2`).
- Gateway `expect` — `'auto'` (default, unchanged) | `'json'` | `'xml'` | `'text'` | `'blob'` | `'response'` — and `GatewayError` carrying `status`, `contentType`, `url`, `body`. (`b9413f1`)
- `auth.init({ tokenStore })` — `'local'` (default) | `'session'` | `'memory'` | adapter. (`76f0a99`)
- `axiom:router-error`: cancelable, `{ reason, error, slug, path }`. (`a6390fe`)
- `--ax-slider-height` and `--ax-slider-icon-size` for `ax-slider variant="fill"`. (`227a7c1`)
- `types/` — declarations generated from the source; `tests/types/contract.ts` pins misuse. (`0351282`)
- Tools: `csp.js` (`354098c`), `serve.js` (`f9dfce7`), `types.js` (`0351282`). `axiom-config.js`, the public runtime config (`354098c`). `SECURITY.md` (`adb0cc5`). `docs/contracts.md`.
- Tests: a node suite for the core (`006c996` onward) and a browser suite under the production CSP (`abb935a`).

### Fixed

- `mutate()` destroyed a primitive backup on rollback and threw on a null one, inside its own catch. (`b9fa5a6`)
- `mutate()` with writes in flight on one key: a failure could discard a different write the server had accepted. (`5e0b135`)
- `notify()` rendered its message as HTML. (`6564943`)
- Router: every nav click navigated twice and pushed two history entries; `target`, download and modifier clicks were intercepted. (`dec76fb`)
- Router: a navigation superseded mid-commit still scrolled, focused and saved — a fast Back lost its scroll position. (`b56bbb7`)
- Router: a skipped view transition raised an unhandled rejection. (`bd68e2f`)
- Router: the 404 recovery rewrote the URL out of the deployment's base path. (`a6390fe`)
- Router: a new page landed where an earlier visit had been scrolled, and focus scrolled the viewport. (`f970f5e`)
- CI: the lockfile was ignored while the deploy gated on `npm ci`, so no gate had ever run. (`bd43e52`)

### Docs

- README numbers re-measured and enforced: line counts within 10% (was 15%), shipped bytes checked against the real build by `tools/weigh.js` on every deploy. The first "~57 KB gzipped" was measured as one concatenated archive; compressed per file, as browsers fetch modules, the app is ~87 KB gzip / ~73 KB Brotli.

### Security

- Deploy-time Content-Security-Policy: `script-src 'self'` plus the import map's hash — no `'unsafe-inline'`, no `eval`. (`354098c`)
- No inline event handlers anywhere in `src/`, enforced in CI. (`6564943`, `354098c`)
