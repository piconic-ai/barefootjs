---
"@barefootjs/go-template": patch
---

Go: a dynamic `dangerouslySetInnerHTML` on a `<script>` or `<style>` now prints its value as written, so a JSON-LD script no longer renders as a quoted JavaScript string and a style no longer renders as `ZgotmplZ`.

The value is printed through the new runtime helper `bf_raw_text`, typed for how html/template reads the element body. A `<script type>` computed at render time is now always written through the `bf_attr_name` action, so html/template reads the body as JavaScript on every Go release; this also lets a literal `{{` in such a script's text render instead of being refused. A literal type holding a character outside ASCII is still refused with BF101; mark the value `/* @client */` to set it after hydration.
