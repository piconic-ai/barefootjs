---
"@barefootjs/jsx": minor
---

A markup read through a module `let` that the file writes, or a module object it mutates at top level, is no longer folded into a stale literal. For `let n = 1; n = 2; const B = n`, `{B}` rendered `1` on the template adapters and in the Hono output while JS renders `2`; the template adapters now refuse the read with BF101 (mark it `/* @client */` to render it after hydration), and the Hono output keeps module-level write statements in source order so it renders `2`. A module `let` that nothing writes still folds, and a module `const` is unchanged. The decision lives in one function (`hasStableRenderValue`) that every literal-const resolver calls.
