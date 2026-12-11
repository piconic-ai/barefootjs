import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A fallback seed with a statically unresolved left operand',
  given: "a server render reads a child prop, signal or memo initialized by `||` or `??` whose left operand cannot be evaluated statically, as in `S.at(1) || 'none'` with a module constant `S = 'abc'`",
  expected: "the JavaScript result (`'b'`) in both the title attribute and the text",
  actual:
    'renders the seed empty without a diagnostic because the plan leaves it nonconstant and the template cannot lower the left operand',
  fixtures: [
    'static-seed-unresolved-left-or',
    'server-value-child-prop-at-or',
    'server-value-memo-body-at-or',
    'server-value-signal-seed-at-or',
  ],
})
