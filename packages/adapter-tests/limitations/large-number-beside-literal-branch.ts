import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A large number or an absent value beside a ternary or a `Record` lookup in a template-literal attribute',
  given:
    'a template literal as an attribute value that holds a ternary between two string literals or a `Record` lookup, and as another interpolation a number of seven digits or more, or an optional prop that is not passed (`href={`${on ? \'/x/\' : \'/y/\'}${n}`}`)',
  expected: 'the text JavaScript converts the value to (`href="/x/1234567890"`, `href="/x/undefined"`)',
  actual: 'renders the number with an exponent (`href="/x/1.23456789e+09"`) and the absent value as nothing (`href="/x/"`)',
  fixtures: ['url-attr-branch-number-value'],
})
