import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'Component const render values that depend on a shared reference',
  given: 'A mapped array is read after mutation through an alias, or a render expression compares mapped values by identity',
  expected: 'The read observes the updated length or compares the original references',
  diagnostic: 'BF101',
  fixtures: ['component-const-render-alias-write', 'component-const-render-direct-identity', 'component-const-render-reference-identity'],
})
