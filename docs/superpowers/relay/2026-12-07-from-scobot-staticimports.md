# Relay from scobot (2026-12-07): staticImports false positive + one miss

scobot ported axiom's tools/minify.js preload chain (scobot intent 105). Two findings in `staticImports`:

1. **False positive (build-breaking):** the unanchored regex matched the string `"ins-export"` in a built
   insights.js as an import specifier → moduleClosure threw the bare-specifier refusal. scobot anchors the
   match at a statement start: `(?<=^|[;}\n])` before `import|export`. Cross-checked against es-module-lexer on
   137 built files: identical import sets.
2. **Miss (fails open):** an import that follows a preserved comment on the same line
   (`/*! keep */import"/d.js?v=1"`) is not seen with the anchored form; fix = add `\*\/` to the lookbehind.
   No such comment exists in scobot today.
Falsifier for (1): build axiom with a module containing `x = "a-export"` in a minified line and see whether
moduleClosure throws.
