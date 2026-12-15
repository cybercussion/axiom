# Relay from scobot.cybercussion.com — `src/shared/focus-registry.js` findings (2026-11-13)

Context: scobot intent 71 needed "keep keyboard focus across a body re-render" on its Library route (WCAG 2.4.3).
The scobot LEDGER had noted `focus-registry.js` (byte-identical to axiom's copy; zero consumers in either tree)
as the pattern-conformant home. Reading it before adopting it, four things stopped the adoption; scobot kept a
local data-attribute key (the nav-dock intent 69 pattern) instead. Not patched in scobot's copy — it's your file.

1. **`restoreSnapshot` steals focus.** When neither `snapshot.nodeId` nor `activeNodeId` resolves, it walks the
   surface's tab order and then `findFirstFocusable(..., {deep:true})` and focuses that. A background render
   (silent user refresh, an ingest event) that captured a snapshot while focus was OUTSIDE the surface (dock, a
   search field, `<main>`) would move focus into the surface. The caller must guard on `snapshot.nodeId !== null`
   — the API should refuse instead (return false when the capture matched nothing).
2. **`captureSnapshot` only works when `root` is the shadow root.** It reads `surface.root?.activeElement`;
   a plain element root has no `activeElement`, so it falls back to `document.activeElement`, which is the HOST
   for anything focused inside a shadow tree → never matches a node.
3. **`focus()` has no `preventScroll`.** A restore after a re-render scrolls the page to the control; the
   nav-dock fix had to pass `{ preventScroll: true }` for that reason.
4. **`isElementVisible` calls `window.getComputedStyle` + `getBoundingClientRect`** — fine in a browser, but it
   makes every registry method untestable in a pure-Node vitest suite (both projects run `environment: 'node'`).
   A visibility predicate injected via options (default = the current one) would let callers test tab order.

Falsifier for (1): register a surface with one button, focus a control outside it, `captureSnapshot` (nodeId
null), `restoreSnapshot` → the button receives focus. If it does not, this note is wrong.

Suggested shape: `restoreSnapshot(surfaceId, { fallback: 'none' | 'first' })` defaulting to `'none'`, and
`focus()` passing `{ preventScroll: true }`. Scobot would adopt it once this lands and the copies are unified
(see scobot memory `scobot-axiom-unification-divergence.md` for the other diffs).
