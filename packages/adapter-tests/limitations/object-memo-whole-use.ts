import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'An object memo used whole',
  given:
    'the object of a memo such as `({ label: a() })`, or an object or row inside it, used other than by member read: passed to a child prop not declared as a scalar or an array of scalars, given to a context provider or a signal, looped over with a component as the row, printed, or read as an array in an attribute (`title={m().list}`)',
  expected: 'the use receives the object, and a member read of it there renders the member',
  diagnostic: 'BF101',
  fixtures: ['memo-object-literal-whole-use', 'memo-object-literal-printed-whole'],
})
