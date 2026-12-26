# Sibling shapes

Before writing a fix, list the sibling shapes of the reported case and decide for
each one whether it gets a fixture or why it cannot occur. Review findings on fix
PRs are mostly a sibling the first fixture did not cover.

- **Value:** string, number and boolean; absent vs `''` vs `0`; a fraction.
  A Go `number` field may be `int` or `float64`.
- **Type:** a named type vs an inline object type; an inferred vs an explicit
  generic (`createMemo<number>`); a nullable union.
- **Indirection:** a direct read, through a memo, through a memo of a memo
  (an identity memo, then arithmetic over it).
- **Receiver:** a read whose meaning depends on the value (`length`, an index):
  off a string, an array, an object with a field of that name, a number, an
  `any` value, one character of a string, and a row that the loop item is not
  (`entries()`, `keys()`).
- **Position:** attribute, text, condition, loop row, and a prop forwarded
  into a child whose input is concrete.
- **Sharing:** one type or struct used by two components in one file, where
  only one of them takes the new representation.
- **Names:** shadowing by a loop row or a nested loop, a sibling loop, a
  filter callback capture, and string literals that contain the renamed name.
- **Order:** two objects with the same entries in a different insertion
  order. `Object.entries` / `Object.keys` expose it, so a cache key or a
  dedup that sorts keys treats inputs that render differently as equal.
- **Pins:** a known-failure entry names one property of one case (valid
  syntax, the re-parsed tree, a refusal reason) and excuses only that
  property. An entry for a whole case lets a different, new failure of the
  same case pass behind it. Run the preparation (printer, parser) outside
  the expected-failure wrapper too, so a crash fails the test.

This list is built from findings that escaped earlier PRs. When a review finding
or a revert names a class of shape that is not here, add it to this list in the
same PR that fixes it.
