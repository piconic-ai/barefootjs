import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'An object memo typed as a scalar by what is inside it',
  given:
    'an unannotated memo returning an object literal, read by member, whose source text holds `+`, `-`, `*` or `/` anywhere over a number signal (`({ total: a() + 1 })`, `({ n: -a() })`, `({ n: a(), name: "a-b" })`), or a `.join()` or `.includes()` call (`({ names: list().join(",") })`)',
  expected: 'the read renders the member',
  actual: 'throws at render, after compiling with no diagnostic: the memo is stored as a number, a string or a boolean, which has no member',
  fixtures: [
    'memo-object-literal-arithmetic-member',
    'memo-object-literal-negated-member',
    'memo-object-literal-hyphen-text-member',
    'memo-object-literal-join-member',
  ],
})
