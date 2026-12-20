---
"@barefootjs/go-template": patch
---

Allow a capitalized `Children` data prop to render both its computed destructuring default and its raw value in Go templates. The reserved JSX children field continues to report BF101 when its value can arrive after the constructor.
