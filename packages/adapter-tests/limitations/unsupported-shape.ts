import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'Unsupported expression in a server-read initializer',
  given: 'a server-read initializer uses an expression with no template lowering, such as constructing a date before reading one of its fields',
  expected: 'the initial value computed by evaluating the expression',
  diagnostic: 'BF101',
  fixtures: [
    'server-value-memo-body-date-day',
    'server-value-memo-body-date-month',
    'server-value-signal-seed-date-day',
    'server-value-signal-seed-date-month',
  ],
})
