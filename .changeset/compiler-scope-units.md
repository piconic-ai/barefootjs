---
"@barefootjs/jsx": minor
---

The compiler now records the scope units of a component (`<Region>`, `data-bf-permanent`) on the IR, for the scope-id work (`spec/scope-ids.md`, `spec/compiler.md` "Scope units"): each component call carries the unit it is written in or opens (`inUnit`, `opens`), the loops around it (`rowPath`), the calls it is an argument of (`passedVia`) and the props that cannot cross a unit (`unsendableProps`); each component carries the unit its root opens and where it renders what it receives (`metadata.scopeUnits`). `resolveCallUnit` and `crossesUnit` combine them. No emitted output changes. Three new build errors: `BF120` (two `data-bf-permanent` nodes with the same literal key in one file), `BF121` (a function, signal or memo prop given to a child that renders in another unit and initializes on its own) and `BF122` (a loop rebinds a name a dynamic permanent key reads).
