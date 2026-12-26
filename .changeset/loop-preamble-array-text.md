---
"@barefootjs/jsx": patch
---

Client rendering now shows data strings as text in arrays that a `.map()` callback builds together with JSX, as server rendering does.

Copies of such an array (`[...out, label]`, `out.concat(label)`) now render their JSX entries as elements, not as tag text. A string built from such JSX (`.join()`, or `+` in a `reduce`) renders as text, matching server rendering.
