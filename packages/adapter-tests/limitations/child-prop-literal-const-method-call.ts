import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A child prop fed by a method of a literal const object',
  given:
    'a child component prop calling a method of a component-scope object literal const (`const api = { count: () => b.length }`, `<Kid n={api.count()} />`)',
  expected: 'the method runs and the child renders its result (`1` for `b` of one element)',
  diagnostic: 'BF101',
  fixtures: [
    'child-prop-literal-const-method-call',
    'literal-const-method-shorthand-child-prop',
  ],
})
