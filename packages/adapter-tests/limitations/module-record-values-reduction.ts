import { defineLimitation } from '../src/limitations'

// Server-value witnesses for #4159.
export default defineLimitation({
  kind: 'silent',
  title: 'A callback reduces the values of a module record',
  given: 'an initializer sums the numbers returned by Object.values on a module record',
  expected: 'the sum of the record values',
  actual: 'omits the sum because the initializer does not lower the enumeration and reduction',
  fixtures: [
    'server-value-component-const-object-values-reduce',
    'server-value-memo-body-object-values-reduce',
    'server-value-signal-seed-object-values-reduce',
  ],
})
