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

**Breaking.** An adapter or emitter of your own that implements `objectLiteral`, or reads `raw` from an object-literal node, must take the node and read `object.properties`. The nine bundled template adapters changed with it and need a `@barefootjs/jsx` from the same release: upgrade `@barefootjs/jsx` and the adapter together (the packages are released as one version), because an adapter from this release throws on `properties.length` when an older `@barefootjs/jsx` calls it with the old arguments.
