---
"@barefootjs/jsx": patch
---

A text read of a component const holding a `find()`, `findLast()` or `filter()` result that prints a string or a number, such as `const found = props.items.find(s => s !== 'a')` read as `{found}`, is now refused with BF101 on every template adapter. Seven of them rendered it empty with no diagnostic. Write the expression in the JSX in place of the const, or defer the read with `/* @client */`. Only a read the component always prints is newly refused: one behind a condition, in a list row or among a component's children compiles as before.
