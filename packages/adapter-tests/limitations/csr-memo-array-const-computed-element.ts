import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A memo reading the length of an array const with a computed element, in the client-only render',
  given:
    'a memo reading the length of a component-scope array const whose first element is a `.map().join(\'\')` of a defaulted prop (`const pair = [b.map(s => s).join(\'\'), \'z\']`, `createMemo(() => pair.length)`)',
  expected: 'the memo renders the number of elements of the const (`2`)',
  actual: 'renders the memo slot empty in the client-only render',
  fixtures: [
    'memo-array-const-mapped-join-length',
  ],
})
