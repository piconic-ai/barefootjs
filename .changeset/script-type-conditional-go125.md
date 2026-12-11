---
"@barefootjs/go-template": patch
---

Go: an optional or conditional `type` on a `<script>` now renders on Go 1.25 too.

On Go 1.25, `html/template` failed at render time with "`{{if}}` branches end in different contexts" for `<script type={kind}>`, `type={on ? 'module' : undefined}` and a literal `type` that a spread can override. The attribute name is now written through `bf_attr_name`, so every branch ends in the same script context on every Go version.
