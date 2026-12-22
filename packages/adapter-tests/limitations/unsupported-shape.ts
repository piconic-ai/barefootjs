import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'Unsupported expression in a server-read initializer',
  given: 'a server-read initializer uses an expression with no template lowering, such as constructing a date before reading one of its fields',
  expected: 'the initial value computed by evaluating the expression',
  diagnostic: 'BF101',
  fixtures: [
    'server-value-component-const-dynamic-date-field',
    'signal-seed-literal-const-prop-label-beside-method',
  ],
})
