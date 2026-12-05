---
"@barefootjs/go-template": patch
---

A loop-row component that hands a per-row prop to a component in its own template now renders that component with the row's value. `items.map(item => <Row key={item.id} n={item.n}><b>{item.label}</b></Row>)`, where `Row` renders `<RowCounter initial={n} />`, used to render every row's `RowCounter` with the zero value: the row's `n` was patched onto the already-built `RowProps`, after its constructor had built `RowCounter`'s props. The same held for a component inside an element row (`<li><Row n={item.n} /></li>`). Such a row component now has its constructor re-run per row (`bf_reprops`). A row component that can't be rebuilt (it collects a rest object, for example) is refused with `BF101` in place of the silently wrong render; mark the loop `/* @client */` to render it in the browser.

Whether a component can be rebuilt per row no longer depends on the order a build compiles its files in, or on a same-file component being declared before the one that renders it. A cross-file component in an element row that seeds a signal from a per-row prop was refused with `BF101` for that reason alone.

A row component whose destructure default reads a prop set per row (`function Row({ n, second = n })` rendered as `<Row n={item.n} />`) now computes the default from the row's `n`; it used to keep the value computed from the zero `n`. A rebuilt row component keeps a prop its caller left out as left out, so its default is computed again.

Dynamic JSX passed to a prop that another prop's destructure default reads (`function Row({ header, fallback = header })` rendered as `<Row header={<i>{n}</i>} />`) is refused with `BF101`: the default is computed before the JSX is delivered, and `fallback` used to render empty. Passing `fallback` itself compiles as before.
