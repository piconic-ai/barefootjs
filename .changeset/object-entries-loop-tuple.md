---
"@barefootjs/jsx": patch
---

Fix client rendering of `Object.entries(o).map(([k, v]) => …)`: rows now read `k` and `v` from the `[key, value]` item instead of throwing `ReferenceError: k is not defined` or showing the index and the whole tuple. Loops over `Object.entries` / `keys` / `values` nested inside another loop now reconcile against that array, not the object itself.
