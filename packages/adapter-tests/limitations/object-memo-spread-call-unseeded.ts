import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A memo returning an object literal that spreads a call, on Go',
  given:
    'a memo whose body is an object literal spreading a call to a module function (`createMemo(() => ({ ...mk() }))`), read by member in text (`m().a`)',
  expected: 'the memo holds the spread entries and the read renders the member (`1`)',
  actual: 'renders the slot empty with no diagnostic',
  fixtures: [
    'memo-object-literal-spread-call',
  ],
})
