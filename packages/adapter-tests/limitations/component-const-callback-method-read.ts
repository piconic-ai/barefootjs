import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A component const running a callback array method over a prop',
  given:
    'a component-body const whose initializer calls a callback array method on a prop (`const joined = b.map(s => s).join(\'\')`), read in markup',
  expected: 'the const holds the computed value and the read renders it (`y`)',
  actual: 'renders the read empty with no diagnostic, or fails the server render',
  fixtures: [
    'component-const-mapped-join-read',
  ],
})
