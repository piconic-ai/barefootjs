---
"@barefootjs/client": patch
---

Keep what the reader typed or ticked in an uncontrolled `<input>` or `<textarea>` that takes a forwarded `{...props}` spread. A change to another attribute, such as `disabled`, no longer writes an unchanged `value` or `checked` again.
