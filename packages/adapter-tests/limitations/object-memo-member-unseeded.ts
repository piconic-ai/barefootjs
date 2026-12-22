import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A member of a memo object literal that reads another value',
  given: 'a memo returning an object literal with a computed member, read by member in text (`createMemo(() => ({ count: tags().length }))`, `stats().count`)',
  expected: 'the read renders the member',
  actual: 'renders the slot empty with no diagnostic',
  fixtures: ['memo-object-literal-length-member'],
})
