---
"@barefootjs/go-template": patch
---

Go: a dynamic `dangerouslySetInnerHTML` on a `<script>` or `<style>` now prints its value as written, so a JSON-LD script no longer renders as a quoted JavaScript string and a style no longer renders as `ZgotmplZ`.

The value is printed through the new runtime helper `bf_raw_text`, typed for how html/template reads the element body. When the `<script type>` is computed at render time the adapter cannot know that, and the shape is refused with BF101; write the type as a string literal, or mark the value `/* @client */` to set it after hydration.
