# Roadmap

Agreed 2026-12-31, after a review of Axiom against its nearest alternatives (Lit, Remix 3, WebJs, Datastar).

**Agents are Axiom's first users; people build with it through them.** That sets the order. An item ranks higher
when it turns a mistake an agent makes silently into an error it can read, or gives it a fact to query instead of
prose to interpret. The runtime stays small enough to read in one sitting.

## Done

- **The core is a versioned unit.** `core.json` holds its version and file hashes; `tools/core.js --against` tells
  a copy that is behind from one that was edited.
- **`AGENTS.md` describes Axiom**: commands, contracts, and the mistakes that fail silently.
- **In-place state changes throw in development** (core 1.1.0). Production pays nothing.

## Next, in order

1. **A machine-readable control contract.** Publish the table in `CONTROLS.md` as a Custom Elements Manifest
   (`custom-elements.json`), and fail the tests when a control and its entry disagree.
   *Done when:* an agent can look up a control's attributes and events without reading its source.
   *With it:* version the shared files projects also copy (`modal.js`, `motion.js`, `toast-manager.js`, `theme.css`,
   `tools/create-feature.js`) as a second list in `core.json` with its own version. Additive: `files` and the core's
   version keep their meaning, so a `core.json` already copied stays valid. `--against` also reports the core's tests
   (`tests/core/`), without failing on them: a copy may keep its own, but an old test can break on a new core.
2. **Escaping by default.** An `html` tagged template that escapes what it interpolates, then Trusted Types in the
   CSP so the browser refuses a raw `innerHTML`. 52 assignments in 38 files move over.
   *Done when:* the production CSP carries `require-trusted-types-for 'script'` and the browser suite passes.
3. **The router on the Navigation API.** One interception point for links, forms, back/forward and script, and the
   URL changes when the page is ready, not before. Raises the browser floor to Safari 26.2 and Firefox 147, so it
   is a **major** version. One router, no History API fallback; older browsers get ordinary page loads.
   `precommitHandler` needs Safari 27.3, so between 26.2 and 27.3 the URL still changes first.
   *Done when:* the existing navigation tests pass unchanged in all three engines.
4. **Preload a route on hover or focus.** A downstream project has a build-time version to reconcile from.
5. **Prototype: prerender static routes at build time.** Optional, a tool and not a runtime feature. It ends in a
   decision, not necessarily a feature.

The core has 0.3 KB left in its 15.5 KB budget (`npm run weigh`). Items 2 and 3 have to pay for themselves with the code they remove.

## Waiting on the platform

| | Waiting for | Checked |
|---|---|---|
| Native signals | TC39 past Stage 1 | 2026-12-31 |
| WebMCP (a page offering tools to browser agents) | a settled entry point: it has been `navigator.modelContext`, `document.modelContext` and `window.toolManager`. The best fit on this list for an agent-first runtime; an experiment is welcome in a feature, not in the core | 2026-12-31 |
| CSS module imports, `setHTML()` | Safari | 2026-12-31, MDN data of 2026-12-17 |
