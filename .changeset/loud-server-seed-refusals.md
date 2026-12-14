---
"@barefootjs/jsx": minor
"@barefootjs/blade": patch
"@barefootjs/erb": patch
"@barefootjs/go-template": patch
"@barefootjs/jinja": patch
"@barefootjs/mojolicious": patch
"@barefootjs/pebble": patch
"@barefootjs/rust": patch
"@barefootjs/twig": patch
"@barefootjs/xslate": patch
---

Template adapter code that previously compiled with a silent fallback seed now fails with BF101 at the declaration when the server reads a value the seed plan cannot compute. Compute the value in the backend and pass it as a prop, or defer the reads with `/* @client */` when no child prop reads the value.
