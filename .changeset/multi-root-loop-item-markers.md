---
"@barefootjs/jsx": patch
"@barefootjs/blade": patch
"@barefootjs/erb": patch
"@barefootjs/jinja": patch
"@barefootjs/mojolicious": patch
"@barefootjs/pebble": patch
"@barefootjs/rust": patch
"@barefootjs/twig": patch
"@barefootjs/xslate": patch
---

A loop whose rows are multi-root fragments now writes the per-item `<!--bf-loop-i-->` marker in server output, as Hono and Go do. Without it, hydration took every element for a row of its own and dropped or misplaced rows.
