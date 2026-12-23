import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A component const running a callback array method over a prop or signal',
  given:
    'a component-body const whose initializer runs a callback array method on a prop or signal (`map`, `some`, `every`, `find`, `findIndex`, `findLast`, `reduce`, `flatMap`, `toSorted`, or a `filter` whose result is kept or joined rather than counted with `.length`), read in markup (`const joined = b.map(s => s).join(\'\')`)',
  expected: 'the const holds the computed value and the read renders it (`y`)',
  actual: 'renders the read empty with no diagnostic, or fails the server render',
  fixtures: [
    'component-const-mapped-join-read',
    'const-type-filter-join-read',
  ],
})
