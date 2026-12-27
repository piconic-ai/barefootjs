---
'@barefootjs/jsx': patch
'@barefootjs/go-template': patch
---

An attribute written as a ternary that omits it is now omitted when the value it takes is itself `undefined` or `null` (`href={on ? url : undefined}` with `url` absent, or a nested ternary), where the template adapters rendered `href=""`. On the Go template adapter, a `null` first arm (`href={on ? null : url}`) omits the attribute too.
