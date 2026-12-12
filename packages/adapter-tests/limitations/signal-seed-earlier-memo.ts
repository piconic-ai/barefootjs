import { defineLimitation } from '../src/limitations'

// Server-value witnesses for #4159.
export default defineLimitation({
  kind: 'silent',
  title: 'A signal initializer calls an earlier memo',
  given: 'a signal seed calls an earlier memo that depends on a prop',
  expected: 'the signal starts with the memo value for the current props',
  actual: 'omits the computed value because the signal initializer does not resolve the earlier memo',
  fixtures: [
    'server-value-extra-earlier-memo-signal',
  ],
})
