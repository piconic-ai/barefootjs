import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'An array `.concat()` of a non-array argument',
  given: 'an `.concat()` call whose argument is not an array (`rows().concat(tags().join(\'+\'))`)',
  expected: 'the argument is appended as one element',
  actual: 'drops the appended element',
  fixtures: ['array-concat-string-argument'],
})
