import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A memo calling a method of a literal const object',
  given:
    'a memo body calling a method of a component-scope object literal const (`const api = { count: () => b.length }`, `createMemo(() => api.count())`) that the server render reads',
  expected: 'the method runs and the memo renders its result (`1` for `b` of one element)',
  diagnostic: 'BF101',
  fixtures: [
    'memo-literal-const-method-length',
  ],
})
