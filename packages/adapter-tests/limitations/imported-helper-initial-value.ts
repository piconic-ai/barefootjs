import { defineLimitation } from '../src/limitations'

// Server-value witnesses for #4159.
export default defineLimitation({
  kind: 'silent',
  title: 'An imported helper supplies an initial value',
  given: 'a component const initializer calls an imported function',
  expected: 'the value returned by the imported function',
  actual: 'omits the initial value because the template has no binding for the imported helper',
  fixtures: [
    'server-value-component-const-imported-helper',
  ],
})
