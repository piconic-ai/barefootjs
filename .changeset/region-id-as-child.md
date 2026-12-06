---
"@barefootjs/jsx": minor
"@barefootjs/client": minor
---

`<Region>` takes two props. An explicit `id="…"` (a string literal) is used as the region id; before, it was dropped silently and replaced with the derived one. `asChild` puts the `bf-region` marker on the single HTML element child instead of a wrapper `<div>`, so a layout keeps its own element. Any other prop, a non-literal `id` or `asChild`, an id with characters other than letters, digits, `_ . : -`, two regions with one id in a file, or `asChild` without exactly one HTML element child now fails the build with `BF028`.
