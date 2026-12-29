---
"@barefootjs/jsx": patch
"@barefootjs/go-template": patch
---

A `.map()` over a copying array method of an array const (`LIST.slice(0, 2)`, `LIST.toReversed()`, `LIST.slice().reverse()`, `LIST.concat(MORE)`, `LIST.flat()`) rendered no rows on the template adapters and failed to execute on Go. These now render the rows. A source that cannot be folded at compile time behaves as before. Go still does not handle these chains when the loop callback takes an index parameter or is combined with `.filter()`, and does not fill the rows of a loop whose body is a child component.
