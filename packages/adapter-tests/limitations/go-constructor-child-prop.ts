import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A child prop reads a part of a string split',
  given: 'a child reads an inline prop formed by indexing the result of a string split',
  expected: 'the selected part of the caller-supplied string',
  diagnostic: 'BF101',
  fixtures: ['server-value-extra-go-rule-child-prop-refusal'],
})
