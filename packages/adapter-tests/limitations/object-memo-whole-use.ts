import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'An object memo with a read whose value is not known to print',
  given:
    'a memo such as `({ label: a(), list: list() })` in a component with a loop, where one server read of it is not known to print as JSX does: the object, a row or an array of it handed on whole (a child prop, a context value, a signal), an array in an attribute, an object as text, a member of unknown type, or a form the adapter does not follow',
  expected: 'every read of the memo renders its member',
  diagnostic: 'BF101',
  fixtures: ['memo-object-literal-whole-use', 'memo-object-literal-printed-whole'],
})
