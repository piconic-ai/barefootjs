import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A signal seeded from an array const whose element reads a prop',
  given:
    'a signal seed reading the length of a component-scope array const whose element reads a prop (`const local = [b.length, \'z\']`, `createSignal(local.length)`), where `b` is a required prop with no default',
  expected: 'the seed is the number of elements of the const (`2`)',
  diagnostic: 'BF101',
  fixtures: [
    'signal-seed-array-const-over-prop-length',
  ],
})
