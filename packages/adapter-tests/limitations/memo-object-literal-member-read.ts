import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A member read off a memo that returns an object literal',
  given:
    'a memo whose body is an object literal built from a signal (`createMemo(() => ({ n: a() }))`), read by member in text (`m().n`)',
  expected: 'the member renders, escaped (`&lt;a/&gt;`)',
  actual: 'renders the slot empty with no diagnostic',
  fixtures: [
    'memo-object-literal-member-read-of-seed',
  ],
})
