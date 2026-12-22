import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A memo whose body starts with an array literal and yields another type',
  given:
    "a memo whose body starts with an array literal but yields a number or a string (`['y', 'z'].length + 1`, `['k', 'x'].includes(a()) ? 'y' : 'n'`), read in text",
  expected: 'the computed value (`3`, `y`)',
  actual: 'renders the slot empty with no diagnostic',
  fixtures: [
    'memo-array-literal-length-arithmetic',
    'memo-ternary-over-array-literal-of-seed',
  ],
})
