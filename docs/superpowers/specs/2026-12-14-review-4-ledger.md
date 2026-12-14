# The fourth and fifth reviews — new vectors, scored

**Date:** 2026-12-14 · **Reviewed:** `791d6bc` · **Reviewers:** [gpt-6.3-astra](2026-12-14-review-astra-6.3.md) and [gpt-6.2-astra](2026-12-14-review-astra-6.2.md), same brief, separate clones, neither aware of the other.

Both were asked to choose vectors the first three reviews had not scored, so these are not comparable with an overall grade: they are where nobody had looked. **The scores are from before the fixes.** Nobody has re-scored since.

| Vector | 6.3 | 6.2 |
|---|---:|---:|
| Zero-build source delivery | 8 | 9 |
| Tests catch planted bugs | 7 | 7 |
| Reduced motion | – | 6 |
| Build fidelity | 5 | – |
| Form reset and submission | 5 | – |
| REST request fidelity | – | 5 |
| Partial module loads | 4 | 4 |
| Downstream upgrades | 4 | – |
| Long-session cleanup | 3 | 4 |
| Blocked or full session storage | 3 | – |
| Version skew across deploys | 3 (with PWA caches) | 3 |
| PWA cache ownership | (with skew) | 2 |
| Feature generator safety | 2 | 2 |

## Ledger

Neither reviewer could launch a browser in its sandbox. Before anything was fixed, each finding was reproduced again by the maintainer's side, in real Chromium (and Firefox, for blocked storage) where a browser was the point. The copy list was confirmed by comparing it with the files' imports.

| Finding | 6.3 | 6.2 | Reproduced | Outcome | Guard |
|---|---|---|---|---|---|
| Generator overwrites an existing feature | AX-01 | F1 | yes | Fixed: exits 2, writes nothing | `tools/create-feature.test.js` |
| Generator emits invalid JS for hyphenated names | AX-10 | F7 | yes | Fixed | same |
| Blocked or full session storage breaks navigation | AX-02 | – | yes, Firefox with cookies blocked; Chromium with storage full | Fixed | `tests/e2e/resilience.spec.js` |
| `gateway` drops `false` and `0` | – | F6 | yes | Fixed, `post()` too | `tests/core/gateway.test.js` |
| `put()` could send the wrong verb unnoticed | – | F8 | yes, through the browser suite as well | Tests added | same |
| Counter's failed import strands navigation | AX-05 | F4 | yes; the next navigation recovered it | Fixed; contracts.md no longer recommends the pattern | `resilience.spec.js` |
| Removed components keep following the theme | AX-06 | F5 | yes: counter, sidebar | Fixed, and the base class refuses late subscriptions | same |
| `/login` redirects after the user left it | AX-07 | – | yes | Fixed | same |
| Copy list misses two core files | AX-04 | – | by its imports | Fixed | `tools/borrow-list.test.js` |
| A deploy under an open tab splits state | – | F3 | yes; built copies only | Fixed differently: the router reloads once per build. Versioned directories would need every host to keep old builds | `resilience.spec.js`, plus a two-build probe |
| Undeclared routes split state | AX-08 | – | yes, through a real HTTP cache | Fixed | two-build probe, not in the suite |
| Worker deletes other caches | AX-03 | F2 | yes, real worker | Fixed | `tools/sw-template.test.js` |
| Worker serves stale config | AX-09 | – | yes, real worker | Fixed, within the host's own `max-age`. The advice to skip `no-store` responses is taken for data and **declined for static files**: `_headers` sends it for every path, so offline would have no code. `private` responses and requests with an `Authorization` header are never cached | same |
| A failed minify passes the build | AX-11 | – | yes | Fixed | `tools/minify.test.js` |
| Stamping rewrites data | AX-12 | – | yes | Fixed, with Terser's syntax tree | same |
| Build omits the favicon | AX-14 | – | yes; the live site serves source and was never affected | Fixed for any linked root file | same |
| Form reset keeps edits | AX-13 | – | yes, native `FormData` | Fixed, dipswitch included | `resilience.spec.js` |
| Loaders move under reduced motion | – | F9 | yes | Fixed | same |
| Route stamping can be removed unnoticed | planted | – | no: `npm test` misses it, the build fails | None needed | `npm run build` |
| Checkbox can submit the opposite value | planted | – | yes, through the browser suite as well | Test added | `resilience.spec.js` |

Found while fixing: `ax-led` had a reduced-motion rule that a more specific selector beat, so it pulsed anyway. Both reviews had read the rule and believed it.
