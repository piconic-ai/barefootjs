import { defineLimitation } from '../src/limitations'

// Server-value witness for #4159: the object-identity case the module-data
// substitution of S5a-4 must leave on the stash path.
export default defineLimitation({
  kind: 'silent',
  title: 'A seed observes the identity or coercion of a module object',
  given: 'a seed or memo compares `DATA[0] === DATA[0]`, a getter holding `DATA[0]`, or coerces `DATA[0] == \'1\'` over a module object or array literal const',
  expected: 'the JavaScript result: one object, so the reads are identical, and the array coerces to its string (`same`)',
  actual: 'renders the seed empty on Go without a diagnostic, where the other adapters keep the stash value',
  fixtures: [
    'server-value-extra-module-object-identity',
    'server-value-extra-module-object-getter-alias',
    'server-value-extra-module-loose-array-equality',
  ],
})
