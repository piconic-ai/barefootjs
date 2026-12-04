import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A memo whose value is an array of object-literal rows, rendered in a loop',
  given:
    "a memo whose value is an array of object literals, mapped (`createMemo(() => ROWS.map(r => ({ id: r, k: o.k })))`) or written in place under a named row type (`createMemo<Row[]>(() => [{ id: 'a', k: o.k }])`), rendered by a `.map()` over the memo that reads the rows' members",
  expected: 'every row renders with its members (`av`, `bv`; `a1`, `b2`)',
  actual: 'renders no rows',
  fixtures: ['memo-object-rows-read-module-const-member', 'memo-array-of-objects-named-type'],
})
