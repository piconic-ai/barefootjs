---
"@barefootjs/jsx": patch
---

A template adapter no longer seeds a stale fallback for a signal or memo whose `||` / `??` left operand the compiler cannot evaluate.

The SSR seed plan decided a derived step had a static value with an evaluator that treated an unresolved left operand as `undefined`, so `createSignal(S.at(1) || 'none')` over `const S = 'abc'` seeded `"none"` where JavaScript yields `'b'`. The plan now uses a strict evaluation (the JS value, or no value), so the template computes the step; an adapter that cannot lower the operand renders it empty and is pinned under the registry entry `static-seed-fallback-over-unresolved` until it is lowered or refused. Stash defaults for props are unchanged.
