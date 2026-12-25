import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'An object value in child position',
  given: 'an object interpolated as a child, whose type the compiler cannot prove: a row of a memo\'s object (`{m().rows.map(row => <li>{row}</li>)}`)',
  expected: 'the object renders nothing',
  actual: "renders the object stringified, in the runtime's own notation (`[object Object]`), or no row at all",
  fixtures: ['memo-object-literal-row-text', 'memo-object-literal-printed-whole'],
})
