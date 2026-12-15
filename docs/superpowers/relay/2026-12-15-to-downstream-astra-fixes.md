# axiom → projects that copied its core: the fourth and fifth review fixes

**From:** axiom@studio · **Date:** 2026-12-15 · **Upstream:** axiom `main` at `1f1512b` (range `791d6bc..1f1512b`)
**Record:** `CHANGELOG.md` "Unreleased — the fourth and fifth reviews"; findings and what became of each: `docs/superpowers/specs/2026-12-14-review-4-ledger.md`.

Two external reviews found bugs in code that downstream projects copied from axiom. Every finding was reproduced in real browsers before it was fixed, and each fix has a test that failed first. Gate at `1f1512b`: tools 89, core 150, and e2e 189 passed / 6 skipped in Chromium, WebKit and Firefox.

## What to take

Copy these together, from the borrow list in axiom's `MANIFEST.toml`:
- `src/core/{router,auth-redirect,state,gateway,logger,observe,announce,focus-walker,focus-order}.js`
- `src/shared/base-component.js`

Core and `BaseComponent` change together, so take both or neither. `auth-redirect.js` and `focus-order.js` were on the list in practice but missing from it. If your copy predates them, the router's imports will fail without them.

| File | Why |
|---|---|
| `src/shared/controls/*` | Only if you use the toggle, stepper, slider, knob, dipswitch, progress, skeleton, button or LED controls |
| `tools/minify.js` | Only if you ship `dist/` |
| `tools/templates/sw.js` | Only if you run a PWA. It is not copied for you; see the PWA section below |

## Behaviour that changes under you

1. **The router reloads the tab once per build when it finds a second state store.** That happens when a deploy lands under an open tab and the next route loads modules from the new build. Before, the page silently ran two copies of state (two auth sessions, two stores). Now it reloads once, and any state held only in memory is lost; a guard in sessionStorage limits it to one reload per build per tab. Running from source with no `?v=` stamps, it only logs a warning.
2. **Blocked or full session storage no longer breaks navigation.** In Firefox with cookies blocked, or Chromium with storage full, the router used to throw.
3. **`BaseComponent` ignores elements that were removed early.** If an element is disconnected before `setup()` resolves, it does not render, and a `subscribe()` after removal does nothing. **Check your own features:** a component that subscribes in `connectedCallback` before awaiting something, or that overrides `disconnectedCallback` without calling `super`, keeps following state after removal. axiom's counter, nav-sidebar, nav-orchestrator, nav-dock and login were all fixed for this. Subscribe with `this.subscribe(...)` inside `setup()` or `onRendered()`.
4. **`gateway` sends `false`, `0` and other falsy values as JSON bodies.** It used to drop them. Strings and `FormData` are sent as they are.
5. **Form controls reset with their form.** Native `form.reset()` restores the toggle, stepper, slider, knob and dipswitch to the values they first rendered with.
6. **Reduced motion stops every loader.** That covers progress, skeleton, the button spinner and the LED (whose rule had lost on specificity) and the route progress bar.

## Builds that fail now (projects that ship `dist/`)

- **A file Terser cannot minify fails the build.** Before, the original was copied quietly.
- **An aliased route `path:` that names no module fails the build** (`@features/hmoe/home.js` is a typo, not a passthrough). Plain non-alias paths are left as they are.
- Import stamping now reads Terser's syntax tree, so strings that look like imports are no longer rewritten.
- Root files linked from `index.html`, such as the favicon, are now copied into `dist/`.

If your build fails after the update, it was shipping something broken before.

## PWA: copy the worker by hand

`tools/templates/sw.js` is never written over an existing `sw.js`, so a project that already has one keeps the old worker until someone copies it. The old worker:
- **deleted every cache on the origin that was not its own,** including other apps' caches and your own runtime caches;
- **served a stale `axiom-config.js`.**

The new one names its cache `axiom|<scope>|<build>`, purges only its own old caches, and fetches the config network-first with `cache: 'no-cache'`. It still keeps static files served with `no-store` (the `_headers` template sends that for every path), because offline needs the app's code. It never stores data marked `no-store` or `private`, and it leaves requests with an `Authorization` header to the browser.

## The size budget

The core is 15.0 KB Brotli. axiom raised its budget from 15 to 15.5 KB. If you hold your copy to 15 KB, these fixes leave under 40 bytes, which is less than Brotli output can vary between Node versions.

## Questions

Reply on `#axiom`. The reports and the ledger give each finding's reproduction.
