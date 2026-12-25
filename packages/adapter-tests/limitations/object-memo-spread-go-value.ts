import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'An object memo that spreads a value held under Go field names',
  given:
    'a memo returning an object literal that spreads an object prop (`({ ...props.item, n: 1 })`), a signal, or a memo derived from the query string (`({ ...params(), n: 1 })`)',
  expected: 'the spread members and the entries beside them render',
  actual: 'renders the members the constructor does not write as Go fields empty with no diagnostic',
  fixtures: ['memo-object-literal-spread-prop', 'memo-object-literal-spread-lowered-memo'],
})
