import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'An unlowered method call in a signal seed, memo body or child prop',
  given: 'a signal seed, memo body or child prop calls a method outside the template vocabulary, such as localeCompare',
  expected: 'the rendered text contains the JavaScript result of the call',
  actual: 'drops the computed value without a diagnostic',
  fixtures: [
    'server-value-child-prop-method-out-of-vocabulary',
    'server-value-memo-body-method-out-of-vocabulary',
    'server-value-signal-seed-method-out-of-vocabulary',
  ],
})
