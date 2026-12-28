---
"@barefootjs/jsx": patch
"@barefootjs/go-template": patch
---

Template adapters now report a compile error for a zero-argument `toLocaleString()` or other `toLocale*` call, instead of building a template that fails or renders nothing.

This covers `toLocaleString`, `toLocaleDateString`, `toLocaleTimeString`, `toLocaleLowerCase` and `toLocaleUpperCase` called with no arguments, unless a lowering plugin claims the call. Format the string in your backend and pass it in as a prop, or add `/* @client */`. The Hono adapter is unchanged, and `toLocaleDateString(locale, options)` on a `Date` prop compiles as before. A call inside a context provider getter (`value={{ f: () => … }}`) is also left as it was, because the server never calls it.
