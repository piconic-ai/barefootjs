---
"@barefootjs/jsx": patch
"@barefootjs/client": patch
---

Update text in a later root of a multi-root list row (`items.map(x => <><dt key={x.id}>{x.name}</dt><dd>{x.value}</dd></>)`). Text, branches and inner lists inside the second and later elements kept the value they were rendered with. A static list of such rows wrote one row's values into another's elements, and initialized a child component in a later element with the wrong row's props.

A static list changes only when every root of its rows is an element; with a component, conditional or loop as a root it behaves as before. Still not updated: a row whose first root is a child component, a root that is itself a conditional, and bare text between roots.
