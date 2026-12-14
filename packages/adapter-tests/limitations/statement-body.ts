import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'Statements in a server-read initializer',
  given: 'a memo, signal seed or const supplies a server value through a body that needs render-time statements',
  expected: 'the value computed after executing the body',
  diagnostic: 'BF101',
  fixtures: [
    'memo-typeof-block-statements',
    'server-value-filter-predicate-memo',
    'server-value-memo-body-local-array-relational',
    'server-value-memo-body-statement-loop',
    'server-value-memo-body-statement-reassignment',
  ],
})
