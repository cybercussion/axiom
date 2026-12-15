# DESIGN.md — Axiom base design language

The source of truth for every visual value in Axiom and in every site built from it.
`src/shared/styles/theme.css` implements this file; `docs/style-readme.md` documents how to
use the components. When they disagree with this file, this file wins and the disagreement
is a bug.

Rules that apply on every platform live in the fleet skill `design-fundamentals`. This file
holds Axiom's **values**.

## How sites use this file

A site built from Axiom does **not** copy this file. It writes a short DESIGN.md of its own:

```markdown
# DESIGN.md — <site>
extends: axiom@<version>

## Brand overrides
- --hue-primary: 160          # <why>
- --font-sans: "Inter", var(--font-sans)
- logo: /assets/logo.svg
- voice: <one line>
```

- **Override only the brand layer** (below). Anything the site doesn't override comes from Axiom.
- **Every override is declared here AND set in the site's CSS.** A value that differs from Axiom
  without a declaration is drift, not a choice.
- **System-layer changes go upstream** into Axiom, so every site gets them.

## Brand layer (sites may override)

| Token | Dark | Light | Notes |
|---|---|---|---|
| `--hue-primary` | 217 | 217 | Drives buttons and accents |
| `--color-primary` | `#3b82f6` | `#3b82f6` | ⚠ fails as text on light bg (3.36:1) |
| `--color-primary-hover` | `#2563eb` | `#2563eb` | |
| `--accent-glow` | `#38bdf8` | — | Neumorphic glow |
| `--font-sans` | system-ui stack | same | Native first; a brand font is optional |
| logo, favicon, voice | — | — | Required per site (see "Before launch") |

## System layer (inherited, change upstream only)

### Color
| Token | Dark | Light |
|---|---|---|
| `--color-bg` | `#09090b` | `#f1f5f9` |
| `--color-foreground` | `#e4e4e7` (15.7:1) | `#0f172a` (16.3:1) |
| `--color-muted` | `#71717a` ⚠ 4.12:1 | `#64748b` ⚠ 4.34:1 |
| `--success-color` | `#10b981` | `#059669` |
| `--warning-color` | `#f59e0b` | `#d97706` ⚠ 2.91:1 as text |
| `--danger-color` | `#ef4444` | `#dc2626` (4.41:1) |
| `--chart-1..4` | `#3b82f6` `#d97706` `#0d9488` `#c026d3` | same |

Surfaces are glass (`--glass-*`, `--modal-*`, `--input-*`, `--dock-*`) or neumorphic
(`--neu-*`), each defined for both themes in `theme.css`. The theme switches via
`:root[data-theme="light"]`.

### Type
- Stacks: `--font-sans` (system-ui), `--font-mono` (ui-monospace).
- Scale (rem): `xs .75` · `sm .875` · `base 1` · `lg 1.125` · `xl 1.25` · `2xl 1.5` · `3xl 1.875` · `4xl 2.25`.
- Line height: `--leading-tight 1.25` · `--leading-normal 1.5` · `--leading-relaxed 1.625`.
- Use: `h1` → 4xl down through the scale; body → base; captions and meta → sm. One role per size.

### Space (fluid)
`--space-2xs` ≈ 4px · `--space-xs` ≈ 8 · `--space-s` ≈ 12 · `--space-m` ≈ 16 (the base unit) ·
`--space-l` ≈ 24 · `--space-xl` ≈ 32. Each is a `clamp()` that grows slightly with the viewport.

### Radius — PROPOSED, not yet tokens
`theme.css` has no radius tokens; code uses 13 different literals (plus `0` and two
`var(--space-*)` uses). Measured usage suggests:

| Token | Value | Replaces |
|---|---|---|
| `--radius-xs` | 4px | 4px, 6px |
| `--radius-s` | 8px | 8px, 10px |
| `--radius-m` | 12px | 12px, 14px (cards, inputs) |
| `--radius-l` | 16px | 16px |
| `--radius-xl` | 20px | 20px (modals, panels) |
| `--radius-full` | 999px | 999px, 50% (pills, dots) |

Not yet mapped: `7px` and `9px` (`ax-checkbox`) and `24px` (`.neu-panel`). Each needs a
choice of token, or a reason to stay a literal.

### Motion
- Durations: `--duration-instant 100ms` · `fast 200ms` · `base 300ms` · `slow 500ms`.
- Easing: `--ease-out-soft` (default), `--ease-cinematic`, and `--ease-spring` / `--ease-spring-gentle`
  (a real `linear()` spring where supported).
- Reduced motion is already honoured: every duration collapses to 1ms under
  `prefers-reduced-motion`.

### Components
- Buttons: `.btn` + style (`-fill` primary, `-outline` secondary, `-ghost` tertiary) + color
  (`-primary -secondary -success -warning -danger`). One fill button per screen.
- Surfaces: `.glass-card` for containers; `<axiom-modal>` sizes `sm 300 · md 500 · lg 800 · xl 1140 · xxl 95vw`.
- Tap targets: controls use `min-height`/`min-width: 44px` (48px in places). 44 is the floor.

## Known gaps (measured 2026-09-27, re-checked 2026-12-15, not yet fixed)

The `design-fundamentals` floors this base does not meet yet. Sites inherit these until they're
fixed upstream.

1. **Button text contrast.** White on a `-fill` button measures success 1.66:1 and warning 2.51:1;
   danger sits at exactly 4.50. Light theme `--btn-text` on a primary fill measures 3.54:1.
   The hue-only `hsl(var(--btn-hue), 80%, 50%)` recipe cannot guarantee contrast. It needs
   per-variant lightness or dark text on light hues.
2. **Muted text** fails 4.5:1 in both themes (4.12 dark, 4.34 light).
3. **Primary and warning as text on the light background** fail (3.36 and 2.91).
4. **No radius tokens.** 13 literals in use (see the proposal above).
5. **Raw values bypass tokens:** hex in `not-found.css` (9), `route-progress.js` (7),
   `toast.css` (6), `home.css` (4), `ax-slider.js` (3), `contact.css` (2), `ax-toggle.js` (1);
   literal font sizes `1.2rem`, `13px`, `12px`, `0.9em`, `0.7rem`.

Falsifier for this file: if sites keep needing overrides outside the brand layer, the layer
split is wrong. Move what they override into the brand layer, rather than blessing each case.
