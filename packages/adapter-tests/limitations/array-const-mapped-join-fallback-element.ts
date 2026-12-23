import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'An array const holding a fallback that maps and joins',
  given:
    'a memo or signal seed reading the length of a component-scope array const with a `??` or `||` element whose left side reads a prop and whose fallback maps and joins (`[props.b ?? [\'y\'].map(s => s).join(\'\'), \'z\']`)',
  expected: 'the read is the number of elements of the const (`2`)',
  diagnostic: 'BF101',
  fixtures: [
    'memo-array-const-nullish-mapped-join-length',
    'memo-array-const-or-mapped-join-length',
  ],
})
