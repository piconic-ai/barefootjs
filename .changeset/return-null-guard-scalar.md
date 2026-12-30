---
"@barefootjs/jsx": patch
"@barefootjs/xslate": patch
---

`if (c) return null` is now also honoured when the condition reads `string` or `number` props or signals (optionally nullish), with JavaScript truthiness: `''`, `0`, `NaN` and a missing value hide the element, `"0"` and `" "` do not. It was silently ignored; the other restrictions on these guards are unchanged.

Xslate: the string `"0"` written in a template (`label="0"`) was read as the number 0, so it tested false.
