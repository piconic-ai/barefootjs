import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A memo ternary that tests an array literal',
  given:
    "a memo whose body is a ternary starting with an array literal (`['k', 'x'].includes(a()) ? 'y' : 'n'`), read in text",
  expected: 'the chosen string renders (`y`)',
  actual: 'renders the slot empty with no diagnostic',
  fixtures: [
    'memo-ternary-over-array-literal-of-seed',
  ],
})
