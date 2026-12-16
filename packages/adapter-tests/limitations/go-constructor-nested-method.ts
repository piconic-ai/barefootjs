import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A nested string split in a signal or memo constructor value',
  given: 'a server-read signal seed or memo takes the length of a string split',
  expected: 'the number of parts in the caller-supplied string',
  diagnostic: 'BF101',
  fixtures: ['server-value-extra-go-rule-memo-refusal', 'server-value-extra-go-rule-signal-refusal'],
})
