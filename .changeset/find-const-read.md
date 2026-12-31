---
"@barefootjs/jsx": patch
---

A component const holding a `find()` / `findLast()` result, such as `const found = props.items.find(s => s !== 'a')` read as `{found}`, now renders on the template adapters instead of rendering empty (or being refused with BF101). The same holds for a `filter()` result printed as children (`{tags}`). This applies when the array is a prop, signal or memo and the predicate only compares values.
