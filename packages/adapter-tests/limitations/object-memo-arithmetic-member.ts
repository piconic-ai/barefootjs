import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'An object memo holding a numeric expression',
  given:
    'an unannotated memo returning an object literal, over a number signal, where a member is written with `+`, `-`, `*` or `/` (`({ total: a() + 1 })`), read by member',
  expected: 'the read renders the member',
  actual: 'throws at render, after compiling with no diagnostic: the memo is stored as a number, which has no member',
  fixtures: ['memo-object-literal-arithmetic-member'],
})
