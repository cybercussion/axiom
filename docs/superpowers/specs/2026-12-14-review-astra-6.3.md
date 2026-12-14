> Verbatim report by gpt-6.3-astra (Codex CLI), reviewing `791d6bc` on 2026-12-14 in an isolated clone; only links were rewritten. What became of each finding: [the ledger](2026-12-14-review-4-ledger.md).

# Axiom — independent review

**Commit reviewed:** `791d6bc` · Machine-readable scores · Reproduction script · Execution log

## Verdict

Axiom delivers on its zero-build architecture, and its core test suite has meaningful fault-detection capabilities. I would hesitate to recommend it as a downstream starter until the generator stops destroying edits and the router tolerates unavailable storage. The most significant remaining weaknesses are in the integration between otherwise well-designed primitives, particularly during partial loads, component teardown and upgrades.

## Scores

Each vector is scored independently. I have deliberately excluded the areas scored by previous reviews.

| Vector | Score / 10 | Confidence | Why chosen | What earns another 2 points |
|---|---:|---|---|---|
| Static module delivery | **8** | High | The architecture depends on ordinary static hosting working reliably. | Test both delivery trees and the rewritten `/axiom/` base in CI. |
| Regression detection | **7** | Medium | Tests should detect deliberately introduced defects. | Catch both surviving mutations described below. |
| Build fidelity | **5** | High | Production transformations must preserve application behavior. | Reject failed transforms and restrict rewriting to actual imports and routes. |
| Form integration | **5** | Medium | Controls used together should agree on reset and submission semantics. | Implement missing reset callbacks and test native `FormData`. |
| Downstream upgrades | **4** | High | Multiple applications depend on being able to copy the core correctly. | Complete the copy manifest and test it in isolation. |
| Partial module loads | **4** | Medium | A failed secondary request should leave a usable page or error. | Move Counter initialization into the managed lifecycle and test failed imports. |
| Restricted storage | **3** | High | Scroll persistence should remain optional when storage is blocked or full. | Guard scroll reads and writes, including storage acquisition. |
| Long-session cleanup | **3** | High | Detached pages must stop receiving application events. | Chain teardown consistently and invalidate unfinished setup. |
| Cache isolation and freshness | **3** | Medium | Returning users need a consistent application version without losing other cached data. | Version implicit routes, isolate worker caches and bypass runtime configuration. |
| Feature scaffolding | **2** | High | A developer's first generated feature should run and preserve existing work. | Reject collisions and generate valid identifiers from supported names. |

## Findings

All findings below were reproduced. Browser-dependent reproductions used the actual project JavaScript with controlled Node DOM, storage or cache substitutes. The limitations of that approach are detailed at the end.

### P1 — Fix before recommending adoption

#### AX-01 · The feature generator silently destroys existing work

`tools/create-feature.js:66`

Run `npm run feature profile`, edit the generated component, then run the same command again. All three generated files are opened for unconditional replacement.

**Confirmed:** `bash .probe/artifacts.sh` reported success twice and printed `authored change lost`. The experiment ran in an isolated repository copy.

**Smallest fix:** Check all destination files before writing anything. Reject existing targets and use exclusive file creation.

#### AX-02 · Unavailable session storage breaks ordinary navigation

`src/core/router.js:460` and `:725`

A visitor whose browser blocks session storage can load a valid Counter route and receive the 404 page. A storage quota error when leaving a page can prevent subsequent navigation entirely.

**Confirmed:**

| Command | Observed result |
|---|---|
| `node .probe/runtime.mjs normal` | Counter settled, `transitioning: false` |
| `node .probe/runtime.mjs read` | `SecurityError`, followed by `/not-found` and `Route not found: counter` |
| `node .probe/runtime.mjs write` | `QuotaExceededError`, subsequent Login navigation remained on Counter |

The state persistence implementation already handles unavailable storage gracefully. The router independently accesses it without equivalent protection.

**Smallest fix:** Wrap the storage getter and both scroll operations. Restore to zero when reading fails and continue navigation when saving fails.

### P2 — Material reliability and adoption gaps

#### AX-03 · The optional service worker deletes unrelated caches

`tools/templates/sw.js:39`

When a new worker activates on an origin shared with another application or an offline data store, it deletes every named cache except its current one.

**Confirmed:** `node .probe/worker.mjs` produced:

```text
deleted [ 'axiom-old', 'maps-offline-v1', 'drafts-v2' ]
```

The SEO wizard generates this worker directly. The default showcase does not install it.

**Smallest fix:** Give each application a cache namespace. Restrict deletion to older versions within that namespace and read from the current named cache.

#### AX-04 · Following the canonical copy instructions produces a broken core

`MANIFEST.toml:19`

The published list of borrowable modules omits two mandatory static dependencies.

**Confirmed:** `node .probe/borrow.mjs` copied the listed runtime files and supplied the three explicitly app-owned modules.

| Entry | Missing dependency |
|---|---|
| `src/core/router.js:9` | `auth-redirect.js` |
| `src/core/focus-walker.js:10` | `focus-order.js` |

Both imports raised `ERR_MODULE_NOT_FOUND`. Adding those two files made both imports succeed.

**Smallest fix:** Add both helpers to the manifest and make an isolated import of the documented copy set a CI test.

#### AX-05 · A failed Counter API import strands navigation

`src/features/counter/counter.js:21`

Counter awaits its secondary API module before calling `super.connectedCallback()`. If that import fails, the component never enters the lifecycle that resolves `rendered`. The router waits for that promise at `src/core/router.js:436`.

**Confirmed:** `node .probe/runtime.mjs lost` rejected only `counter-api.js`.

```text
result: 'pending'
route: 'counter'
transitioning: true
failures: [ 'blocked counter-api.js' ]
errors: 0
```

The success control settled immediately. The failure remained pending after 200 ms, and inspection confirms the rejected path never reaches the resolver.

This exposes a gap in the earlier component-containment fix. The existing browser tests substitute a Counter implementation that throws inside the managed lifecycle.

**Smallest fix:** Move the API import and stylesheet loading into `setup()`, then hydrate the display in `onRendered()`.

#### AX-06 · Detached Counter and Sidebar instances continue receiving updates

`src/features/counter/counter.js:38`, `src/features/navigation/nav-sidebar.js:24`

Both overrides remove their own subscriptions but omit `super.disconnectedCallback()`. That leaves the base theme subscription and mounted-component registry populated.

**Confirmed:** `node .probe/cleanup.mjs` performed 50 completed mount/disconnect cycles per component, then changed the theme and input modality.

| Component | Retained subscriptions | Detached theme writes | Detached modality writes |
|---|---:|---:|---:|
| Login | 0 | 0 | 0 |
| Counter | 50 | 50 | 50 |
| Sidebar | 50 | 50 | 50 |

These are measured callbacks on disconnected instances. No heap-size estimate is necessary to establish the retention.

**Smallest fix:** Call the base disconnect method in both overrides and the equivalent override at `src/features/navigation/nav-orchestrator.js:27`.

#### AX-07 · Login can redirect after the user has left it

`src/features/login/login.js:20–23`

Navigate away from Login while its stylesheet is loading. The disconnect cleanup runs, then the pending setup resumes and installs a new user subscription on the detached instance.

**Confirmed:** `node .probe/cleanup.mjs` held the CSS response, disconnected Login, released the response and changed the user state.

```text
login detached while loading CSS, later user change invoked router.navigate 1
```

**Smallest fix:** Invalidate unfinished setup on disconnect and check the current connection after the stylesheet await, before redirecting or subscribing.

#### AX-08 · Implicit routes can split the state singleton across deployments

`src/core/router.js:357`

Declared lazy routes receive build-version stamps. The documented fallback for an undeclared feature constructs an unversioned module address.

A new shell that receives a cached previous version of `/features/profile/profile.js` can consequently load the previous version's dependency graph.

**Confirmed:** `node .probe/skew.mjs` built two versions and simulated a stale response for that single implicit feature.

```text
requested: '/features/profile/profile.js'
sameState: false
featureFlag: true
shellFlag: undefined
```

Loading the correctly versioned feature restored singleton identity and made the write visible to the shell.

**Smallest fix:** Propagate the built router module's version query to implicit feature imports. Leave source-mode URLs unchanged.

#### AX-09 · The optional worker serves stale runtime configuration

`tools/templates/sw.js:62`

A returning PWA user can receive an old `axiom-config.js` even when a fresh configuration is available from the network. The worker applies its general asset strategy to configuration and explicitly stores the response.

**Confirmed:** `node .probe/worker.mjs` supplied cached `config-v1` and a network `config-v2` carrying `Cache-Control: no-store`. The handler returned `config-v1` and initiated another cache write. The `/api/me` control correctly bypassed the worker.

**Smallest fix:** Bypass runtime configuration before cache lookup and exclude `no-store` responses from cache writes.

#### AX-10 · Ordinary hyphenated feature names generate invalid JavaScript

`tools/create-feature.js:11`

The feature name `order-history` is reasonable for a route and custom-element name. The generator interpolates it directly into JavaScript identifiers.

**Confirmed:** `bash .probe/artifacts.sh` ran `npm run feature order-history` successfully. Both generated JavaScript files failed `node --check`.

```text
class Order-historyUI extends BaseComponent {
           ^
SyntaxError: Unexpected token '-'
```

**Smallest fix:** Validate the slug and convert its segments to PascalCase when generating class and function names.

#### AX-11 · Failed JavaScript minification can still produce a successful build

`tools/minify.js:601–604`

When Terser rejects a lazy module, the catch block copies the original invalid JavaScript into `dist/`.

**Confirmed:** `bash .probe/artifacts.sh` built the invalid generated feature from AX-10.

```text
Error processing ...order-history.js: Unexpected token operator
Build Complete. Dist is ready.
dist verification passed: no /src/ references found.
```

`node --check` subsequently rejected the distributed module.

The separate CI lint step provides another line of defense against this particular syntax error. The documented standalone build and verification commands both succeeded.

**Smallest fix:** Rethrow JavaScript transformation failures and return a nonzero build exit status.

#### AX-12 · Cache stamping changes ordinary application data

`tools/minify.js:169` and `:190`

The stamping expressions operate on raw source text. A help message containing an import example and an unrelated data object with a `path` property both qualify for rewriting.

**Confirmed:** `bash .probe/artifacts.sh` built a valid module containing these values.

| Source value | Distributed value |
|---|---|
| `Example: import("./chart.js")` | `Example: import("./chart.js?v=…")` |
| `/reports/paid.js` | `/reports/paid.js?v=…` |

**Smallest fix:** Use syntax-aware import transformation and restrict route-path rewriting to actual route declarations. The existing development toolchain already includes a JavaScript parser.

### P3 — Smaller, reproducible gaps

#### AX-13 · Form reset behavior differs between controls

`src/shared/controls/ax-stepper.js:36`

A form combining entry controls and hardware-style controls can retain edited submission values after reset.

**Confirmed:** `node .probe/forms.mjs` exercised the controls' reset callbacks using substitute `ElementInternals`.

| Control | Initial | Edited | After reset callback |
|---|---|---|---|
| Checkbox | `null` | `on` | `null` |
| Toggle | `null` | `on` | `on` |
| Stepper | `20` | `21` | `21` |

Slider, Knob and Dipswitch also lack reset callbacks. Native browser submission remains unverified.

**Smallest fix:** Capture initial values once and restore both the visual state and submitted value in `formResetCallback()` for all five controls.

#### AX-14 · The production build omits the favicon

`tools/minify.js:274`

The HTML continues to reference `favicon.png` after the build, but the root asset is absent from the copy list.

**Confirmed:** `node .probe/graph.mjs` received HTTP 200 for the source favicon and HTTP 404 for the distributed favicon.

**Smallest fix:** Add `copyFile('favicon.png')` alongside the other root files.

## What I tried to break and could not

### The baseline verification suite

| Check | Result |
|---|---|
| `npm run lint` | Passed |
| `npm test` — tools | 63/63 passed |
| `npm test` — core | 131/131 passed |
| `npm run types:check` | 13 declaration files current |
| Clean `npm run build` | Passed |
| `npm run verify-dist` | Passed |
| `node tools/weigh.js --check` | Passed |
| `npm run check-pwa` | Correctly identified the default application as non-PWA |

### Static module delivery

I served the source and distributed trees through locally owned servers on ports 4285 and 4286. A response header tied to the probe process confirmed server ownership.

- All seven configured deep links returned the application shell.
- All 64 JavaScript files were retrievable and parseable in both trees.
- The configured application graph reached 58 distinct modules in each tree.
- Every reachable distributed module carried the same build ID.
- No external runtime package was needed to resolve that graph.

This is one of Axiom's strongest results.

### Planted-bug testing

I introduced six independent defects into disposable copies of the reviewed commit. Each received a fresh `npm test` run.

| Planted defect | Detected? |
|---|---|
| Incorrect focus-order wrap boundary | Yes |
| JavaScript served as plain text | Yes |
| Broken exact-alias version stamping | Yes |
| Disabled redirect expiration | Yes |
| Removed invocation of lazy-route stamping | **No** |
| Reversed checkbox submission condition | **No** |

The surviving route-stamping mutation is particularly instructive. The dedicated helper tests still passed when the production build stopped calling the helper.

Four detections from six targeted mutations support the regression-detection score. This sample does not establish a project-wide mutation coverage percentage.

## What I could not verify

- **Real browser execution.** Chromium failed its macOS startup permission check. The request to run it with the needed permission was rejected because the approval request failed. WebKit and Firefox also failed to launch. The Playwright suite therefore remains unverified in this environment.
- **Browser-specific behavior.** Actual screen readers, visual RTL rendering, native form submission, browser heap snapshots, service-worker activation timing and real HTTP cache behavior were outside the verified results. The relevant probes exercised project code with controlled substitutes.
- **Deployed infrastructure.** No external requests, production deployments, live authentication providers or downstream repositories were examined.
- **Dependency installation reproducibility.** I used the installed toolchain with npm offline. A clean installation was outside the requested limits.

The harness-only port change above `791d6bc` was excluded. All destructive experiments ran against disposable copies. The tracked working tree and index remain unchanged.

**My recommendation:** Fix AX-01 and AX-02 first, then address the lifecycle leaks and incomplete downstream copy list. Those changes would materially improve adoption reliability without expanding the framework's architecture or revisiting the owner's existing design decisions.
