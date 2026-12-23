---
"@barefootjs/go-template": patch
---

Compute a memo from a signal's `??` / `||` fallback when the fallback is a function call or a const, instead of from the absent prop.

`createSignal(props.value ?? fallback())` read through a memo, or captured by a `.map()` / `.filter()` callback in one, rendered `undefined`, an empty string, a wrong count or a wrong comparison with no diagnostic. A number fallback read that way failed the Go build.
