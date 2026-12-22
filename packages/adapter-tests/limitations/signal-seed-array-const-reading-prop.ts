import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A signal or memo reading the length of an array const whose element reads a prop',
  given:
    'a signal seed or memo reading the length of a component-scope array const whose element reads a prop (`const local = [b.length, \'z\']` over a required `b`, or `[props.b ?? [\'y\'].map(s => s).join(\'\'), \'z\']`)',
  expected: 'the read is the number of elements of the const (`2`)',
  diagnostic: 'BF101',
  fixtures: [
    'signal-seed-array-const-over-prop-length',
    'memo-array-const-nullish-mapped-join-length',
  ],
})
