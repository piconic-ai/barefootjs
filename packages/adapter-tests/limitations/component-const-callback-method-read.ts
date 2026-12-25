import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A component const running a callback array method, read by the component',
  given:
    'a component-body const computed by an array method with a callback (`const joined = b.map(s => s).join(\'\')`), read by the component\'s own markup as text that shows a string or number, an attribute, a condition or a loop source',
  expected: 'the const holds the computed value and the read renders it (`y`)',
  diagnostic: 'BF101',
  fixtures: [
    'component-const-mapped-join-read',
    'const-type-filter-join-read',
    'component-const-callback-position-reads',
    'component-const-callback-find-read',
    'component-const-filter-read',
  ],
})
