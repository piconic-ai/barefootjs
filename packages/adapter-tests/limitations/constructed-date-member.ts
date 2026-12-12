import { defineLimitation } from '../src/limitations'

// Server-value witnesses for #4159.
export default defineLimitation({
  kind: 'silent',
  title: 'A server value reads a newly constructed date',
  given: 'a component const, memo or signal initializer calls getDate or getMonth on a date constructed from numeric fields',
  expected: 'the day of the month or zero-based month',
  actual: 'omits the numeric value because the initial render does not evaluate the date construction and accessor',
  fixtures: [
    'server-value-component-const-date-day',
    'server-value-component-const-date-month',
    'server-value-memo-body-date-day',
    'server-value-memo-body-date-month',
    'server-value-signal-seed-date-day',
    'server-value-signal-seed-date-month',
  ],
})
