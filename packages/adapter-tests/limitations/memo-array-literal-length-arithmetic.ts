import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A memo that starts with an array literal and goes on with an operator or ternary',
  given:
    "a memo whose body starts with an array literal and goes on with an operator or ternary (`['y', 'z'].length + 1`, `['k', 'x'].includes(a()) ? 'y' : 'n'`), read in text",
  expected: 'the computed value (`3`, `y`)',
  actual: 'renders the slot empty with no diagnostic',
  fixtures: [
    'memo-array-literal-length-arithmetic',
    'memo-ternary-over-array-literal-of-seed',
  ],
})
