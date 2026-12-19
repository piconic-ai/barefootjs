import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'Component const render values that depend on a shared reference',
  given: 'A mapped array is read after mutation through an alias, or a memo compares a mapped element by identity',
  expected: 'The read observes the updated length or compares the original references',
  diagnostic: 'BF101',
  fixtures: ['component-const-render-alias-write', 'component-const-render-reference-identity'],
})
