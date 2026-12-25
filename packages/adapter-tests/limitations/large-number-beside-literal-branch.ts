import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A large number beside a ternary or a `Record` lookup in a template-literal attribute',
  given:
    'a template literal as an attribute value that holds a ternary between two string literals or a `Record` lookup, and a number of seven digits or more as another interpolation (`href={`${on ? \'/x/\' : \'/y/\'}${n}`}`)',
  expected: 'the number as JavaScript spells it (`href="/x/1234567890"`)',
  actual: 'renders it with an exponent (`href="/x/1.23456789e+09"`)',
  fixtures: ['url-attr-branch-number-value'],
})
