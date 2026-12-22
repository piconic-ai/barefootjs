import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A memo computing with the length of an array literal',
  given:
    'a memo adding to the length of an array literal (`createMemo(() => [\'y\', \'z\'].length + 1)`)',
  expected: 'the sum (`3`)',
  actual: 'renders the slot empty with no diagnostic',
  fixtures: [
    'memo-array-literal-length-arithmetic',
  ],
})
