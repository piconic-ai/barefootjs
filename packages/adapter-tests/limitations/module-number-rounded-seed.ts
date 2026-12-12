import { defineLimitation } from '../src/limitations'

// Server-value witnesses for #4159.
export default defineLimitation({
  kind: 'silent',
  title: 'A seed rounds a product involving a module constant',
  given: 'a memo or signal seed applies Math.round to a product containing a module constant',
  expected: 'the rounded product',
  actual: 'omits the rounded result because the seed does not evaluate the calculation over the module binding',
  fixtures: [
    'server-value-memo-body-module-math-round',
    'server-value-signal-seed-module-math-round',
  ],
})
