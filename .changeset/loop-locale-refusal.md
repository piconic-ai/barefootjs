---
"@barefootjs/jsx": patch
"@barefootjs/go-template": patch
---

Template adapters now report a compile error for `toLocaleString()` and the other `toLocale*` calls they cannot render, instead of building a template that fails or renders nothing.

This covers `toLocaleString`, `toLocaleTimeString`, `toLocaleLowerCase`, `toLocaleUpperCase` and the uncatalogued forms of `toLocaleDateString`. Format the string in your backend and pass it in as a prop, or add `/* @client */`. The Hono adapter is unchanged, and `toLocaleDateString(locale, options)` on a `Date` prop still compiles.
