---
"@barefootjs/jsx": patch
---

A `.map()` row preamble (`rows.map((r) => { const x = { k: o.k, id: r }; return <li>{x.k}</li> })`) or a statement-carrying `.flatMap()` body that reads a component binding no longer throws a `ReferenceError` when the component is mounted from the client `template:`. The template splices that JS verbatim at module scope, where init's consts, signals and memos (and the module consts init relocates) are not declared, so it now binds each name the JS reads around the row, to the value a read of it outside the row gives: a const its value (one the template binds once keeps that one value, so `x === o` holds), a signal or memo getter an accessor over its initial value. A parameter prop with a non-literal default read only there is bound with its default. When one of those names is a binding only init can compute, the template renders no rows and the loop's first run in init renders them. A page hydrated from server HTML is not affected.
