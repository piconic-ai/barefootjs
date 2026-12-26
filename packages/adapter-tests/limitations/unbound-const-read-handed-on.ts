import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A const no template binds, handed to a child or a context provider',
  given:
    'a component-scope const computed by a callback array method, or a method shorthand of a literal const object, passed as a child prop or a context provider value',
  expected: 'the value is computed and renders where the child or the consumer reads it',
  actual: 'renders the read empty with no diagnostic, or fails the server render',
  fixtures: [
    'component-const-callback-child-prop',
    'component-const-callback-provider-value',
    'literal-const-method-shorthand-child-prop',
  ],
})
