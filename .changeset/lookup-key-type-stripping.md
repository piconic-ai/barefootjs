---
"@barefootjs/jsx": patch
---

A type assertion inside a record lookup in an attribute (`class={classes[props.variant as Variant]}`) no longer leaks TypeScript into the client JS, which made the bundle a syntax error; template adapters no longer refuse it either.
