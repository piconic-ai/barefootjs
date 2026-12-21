import { defineLimitation } from '../src/limitations'

// Server-value witnesses for #4159.
export default defineLimitation({
  kind: 'refusal',
  title: 'An imported helper supplies an initial value',
  given: 'a component const initializer calls an imported function',
  expected: 'the value returned by the imported function',
  diagnostic: 'BF101',
  fixtures: [
    'server-value-component-const-imported-helper',
    'server-value-component-const-imported-helper-fallback',
  ],
})
