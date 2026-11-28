import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A signal seeded from an element of a parameter prop with an array default',
  given: 'a signal seeded from an indexed element of a parameter-destructured prop whose default is an array literal (`{ b = [\'y\', \'z\'] }`, `createSignal(b[0])`), rendered with the prop omitted',
  expected: 'the signal starts at the default element (`y`)',
  actual: 'renders the signal empty: the seed reads the omitted prop without its default',
  fixtures: [
    'destructure-default-param-array-signal-seed',
  ],
})
