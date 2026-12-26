---
"@barefootjs/jsx": patch
"@barefootjs/go-template": patch
"@barefootjs/erb": patch
---

Treat the key of `Object.entries()` / `Object.keys()` as a string. Comparisons such as `k === 'x'` no longer compile to a constant false, `k + 1` concatenates, the Go adapter binds an `Object.keys()` callback param to the map key instead of the value, and the ERB adapter converts Symbol hash keys to strings. Array `.entries()` / `.keys()` positions stay numbers.
