import { defineLimitation } from '../src/limitations'

// Server-value witness for #4159: the object-identity case the module-data
// substitution of S5a-4 must leave on the stash path.
export default defineLimitation({
  kind: 'silent',
  title: 'A seed compares two reads of one module object',
  given: 'a seed or memo compares `DATA[0] === DATA[0]` (or `DATA.indexOf(DATA[0])`) over a module object literal const',
  expected: 'the JavaScript result: one object, so the reads are identical (`same`)',
  actual: 'the Go constructor renders the seed empty without a diagnostic; the other adapters keep the stash value',
  fixtures: ['server-value-extra-module-object-identity'],
})
