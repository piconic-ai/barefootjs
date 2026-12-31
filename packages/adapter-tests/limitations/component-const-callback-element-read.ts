import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A component const holding a found element no template reads in place, read as text',
  given:
    'an array const holding an element an array method with a callback finds (`const tags = [\'a\', b.find(s => s !== \'\')]`), or a `find` / `filter` result whose predicate does more than compare values (`const found = b.find(s => s.includes(\'y\'))`) or whose receiver is another const, read as text',
  expected: 'the found value renders (`y`)',
  actual: 'renders the read empty with no diagnostic, or fails the server render',
  fixtures: ['array-const-callback-item'],
})
