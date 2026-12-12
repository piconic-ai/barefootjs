import { defineLimitation } from '../src/limitations'

// Server-value witnesses for #4159.
export default defineLimitation({
  kind: 'silent',
  title: 'A seed calls a module helper with a prop',
  given: 'a memo or signal seed passes a prop to a module helper',
  expected: 'the result of applying the helper to the supplied prop',
  actual: 'omits the computed value because the seed does not evaluate the helper with its argument',
  fixtures: [
    'server-value-memo-body-module-helper-argument',
    'server-value-signal-seed-module-helper-argument',
  ],
})
