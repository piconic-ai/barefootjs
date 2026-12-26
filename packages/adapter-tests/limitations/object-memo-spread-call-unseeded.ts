import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A member read off a memo that returns an object literal, on Go',
  given:
    'a memo returning an object literal built at render from a signal or a spread of a module function call (`({ n: a() })`, `({ ...mk() })`), read by member in text (`m().n`)',
  expected: 'the memo holds the entries and the read renders the member',
  actual: 'renders the slot empty with no diagnostic',
  fixtures: [
    'memo-object-literal-spread-call',
    'memo-object-literal-member-read-of-seed',
    'memo-object-literal-length-member',
  ],
})
