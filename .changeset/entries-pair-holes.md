---
'@barefootjs/jsx': patch
'@barefootjs/go-template': patch
---

Fix `([, value])` and `([key])` over `Object.entries()` / `.entries()` rendering the wrong slot on template adapters. Other patterns that read inside an `entries()` pair, which rendered wrong output, are now refused with BF104; bind the two names plainly and read fields in the body.
