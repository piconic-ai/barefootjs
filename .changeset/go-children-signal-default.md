---
"@barefootjs/go-template": patch
---

Fix Go template rendering when a signal uses a destructured `children` default and the component also reads the original `props.children`.
