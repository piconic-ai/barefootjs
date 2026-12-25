---
"@barefootjs/go-template": patch
---

Render the literal text of a `<script>` whose `type` is only known at render time (`type={maybe}`, `type={kind}`, a spread, a literal type before a spread) as written.

html/template reads no type there and parses the text as JavaScript, so a data block such as `https://example.test/docs` or `it's` failed at render time with "ends in a non-text context", and a comment in the text was dropped. A `type={maybe}` with an optional prop failed on every Go release; `type={kind}` fails since the Go patch releases that read an empty type as JavaScript (1.25.10, 1.26.4 and 1.27 do; 1.25.6 and 1.26.2 do not).

Literal text holding `{{`, and a dynamic `dangerouslySetInnerHTML`, were refused with BF101 on a `<script>` whose literal type stands before a spread. They now render too.
