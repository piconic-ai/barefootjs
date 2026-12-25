---
"@barefootjs/go-template": patch
---

A value in a template-literal attribute that also holds a ternary between string literals or a `Record` lookup now prints as it does in the same literal without it, and as Hono prints it. A number of seven digits or more no longer prints with an exponent (`/x/1.23456789e+09` is now `/x/1234567890`), and an absent optional value prints `undefined` instead of nothing. Event-handler attributes are unchanged.
