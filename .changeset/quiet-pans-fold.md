---
"@barefootjs/jsx": patch
"@barefootjs/go-template": patch
---

A `.map()` over a copying array method of an array const (`LIST.slice(0, 2)`, `LIST.toReversed()`, `LIST.slice().reverse()`, `LIST.concat(MORE)`, `LIST.flat()`) rendered no rows on the template adapters and failed to execute on Go. These now render the rows. A method call on an array const that cannot be evaluated at compile time is now a BF101 error instead of an empty list; declare the resulting array as its own literal const, pass it as a prop, or mark the position `/* @client */`.
