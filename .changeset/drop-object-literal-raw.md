---
"@barefootjs/jsx": minor
"@barefootjs/blade": minor
"@barefootjs/erb": minor
"@barefootjs/jinja": minor
"@barefootjs/pebble": minor
"@barefootjs/twig": minor
"@barefootjs/go-template": minor
"@barefootjs/mojolicious": minor
"@barefootjs/rust": minor
"@barefootjs/xslate": minor
---

Remove the `raw` field from the exported `ParsedExpr` object-literal variant, and change `ParsedExprEmitter.objectLiteral(properties, raw, emit)` to `objectLiteral(object, emit)`. The `raw` copy of the source was never updated when a rewrite changed the literal's properties, so what it printed could differ from the tree. Print the current properties with `stringifyParsedExpr(object)` instead.

**Breaking.** An adapter or emitter of your own that implements `objectLiteral`, or reads `raw` from an object-literal node, must take the node and read `object.properties`. The nine bundled template adapters changed with it, so their published manifests now require `@barefootjs/jsx` of the same release or later (`>=` their own version, written when the package is packed): upgrade `@barefootjs/jsx` and the adapter together, and a package manager reports an adapter installed next to an older compiler, which would call its emitter with the old arguments.
