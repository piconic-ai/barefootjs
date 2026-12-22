import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A method shorthand or getter of a literal const object read on the server',
  given:
    'markup or a child prop calling a method shorthand, or reading a getter, of a component-scope object literal const (`const api = { count() { return b.length } }`, `{api.count()}`)',
  expected: 'the member runs and its result renders (`1` for `b` of one element)',
  actual: 'renders the read empty with no diagnostic, or fails the server render',
  fixtures: [
    'literal-const-method-shorthand-text',
    'literal-const-method-shorthand-child-prop',
    'literal-const-getter-text',
  ],
})
