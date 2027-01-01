---
"@barefootjs/jsx": patch
---

`if (c) return null` is now also honoured when the condition reads an object or array prop whose shape the component's file declares (optionally nullish): the element is hidden while the prop is `null` or omitted, and shown for any value, `{}` and `[]` included. It was silently ignored, so the server crashed or rendered the element anyway. The element may show the prop's primitive fields (`{user.name}`); the other restrictions on these guards are unchanged.
