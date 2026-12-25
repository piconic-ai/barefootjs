import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A method shorthand or getter of a literal const object read by the component',
  given:
    'markup calling a method shorthand, or reading a getter, of a component-scope object literal const (`const api = { count() { return b.length } }`, `{api.count()}`)',
  expected: 'the member runs and its result renders (`1` for `b` of one element)',
  diagnostic: 'BF101',
  fixtures: [
    'literal-const-method-shorthand-text',
    'literal-const-getter-text',
  ],
})
