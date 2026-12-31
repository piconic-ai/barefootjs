import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A component const array holding a found element, read as text',
  given:
    'an array const holding an element an array method with a callback finds (`const tags = [\'a\', b.find(s => s !== \'\')]`), or a found element whose declarations do not say it is a string or a number, read as text',
  expected: 'the found value renders (`y`)',
  actual: 'renders the read empty with no diagnostic, or fails the server render',
  fixtures: ['array-const-callback-item'],
})
