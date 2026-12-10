---
"@barefootjs/jsx": patch
"@barefootjs/blade": patch
"@barefootjs/erb": patch
"@barefootjs/jinja": patch
"@barefootjs/pebble": patch
"@barefootjs/twig": patch
"@barefootjs/go-template": patch
"@barefootjs/mojolicious": patch
"@barefootjs/rust": patch
"@barefootjs/xslate": patch
---

Remove the `raw` field from the exported `ParsedExpr` object-literal variant. Adapter emitters now receive the object-literal node and the child emitter. Use `stringifyParsedExpr(node)` to print its current properties after substitution, renaming, or folding.
