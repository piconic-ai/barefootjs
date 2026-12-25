import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'An absent optional value beside a ternary or a `Record` lookup in a template-literal attribute',
  given:
    'a template literal as an attribute value that holds a ternary between two string literals or a `Record` lookup, and as another interpolation an optional prop that is not passed (`href={`${on ? \'/x/\' : \'/y/\'}${d}`}`)',
  expected: 'the text JavaScript converts the value to (`href="/x/undefined"`)',
  actual: 'renders nothing for the value (`href="/x/"`)',
  fixtures: ['url-attr-branch-absent-value'],
})
