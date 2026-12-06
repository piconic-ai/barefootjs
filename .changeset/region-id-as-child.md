---
"@barefootjs/jsx": minor
"@barefootjs/client": minor
---

`<Region>` takes two props. An explicit `id="…"` (a string literal) is used as the region id; before, it was dropped silently and replaced with the derived one. `asChild` puts the `bf-region` marker on the single HTML element child instead of a wrapper `<div>`, so a layout keeps its own element; like the wrapper, that element persists across a navigation and only its children are swapped. Any other prop, a non-literal `id` or `asChild`, an id with characters other than letters, digits, `_ . : -`, two regions with one id in a file (across all its components), or `asChild` without exactly one HTML element child now fails the build with `BF028`. Derived region ids are now numbered per file rather than per component, so two components in one file no longer both emit `<file scope>:0`.
