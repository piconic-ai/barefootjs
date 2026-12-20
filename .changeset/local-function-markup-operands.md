---
"@barefootjs/jsx": patch
---

Resolve local function members before template prop lookup, and report BF101 for unsupported local function coercions or a JSX fallback that would call a callback-taking helper twice.
