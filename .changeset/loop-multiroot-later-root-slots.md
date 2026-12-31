---
"@barefootjs/jsx": patch
"@barefootjs/client": patch
---

Update text in a later root of a multi-root list row (`items.map(x => <><dt key={x.id}>{x.name}</dt><dd>{x.value}</dd></>)`). Text, branches and inner lists inside the second and later elements kept the value they were rendered with. A static list of such rows wrote one row's values into another's elements, and initialized a child component in a later element with the wrong row's props.

Only rows whose roots are all plain elements change; a row with a component, conditional, expression or loop as a root behaves as before. A child component inside one of those elements is unaffected.
