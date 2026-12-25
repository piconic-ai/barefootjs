import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A component const holding a found element, read as text',
  given:
    'a component-body const computed by an array method with a callback whose result kind the syntax does not tell (`const found = b.find(s => s)`, `const tags = xs.filter(x => x)`), or an array const holding such a result (`[b.find(s => s)]`), read as text',
  expected: 'the found value renders (`y`)',
  actual: 'renders the read empty with no diagnostic, or fails the server render',
  fixtures: ['component-const-callback-find-read', 'array-const-callback-item', 'component-const-filter-read'],
})
