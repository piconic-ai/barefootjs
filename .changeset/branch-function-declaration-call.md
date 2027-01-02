---
"@barefootjs/jsx": patch
---

Update a text that calls a `function` declaration as one side of a condition (`{empty() ? 'none' : say()}`, `{show() && say()}`) when the signals or props the function reads change. It stayed at its first value.
