import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'An object signal or memo passed whole to a child prop typed as a record',
  given:
    'a signal or memo holding an object, passed whole to a child component whose prop is typed `Record<string, string>` or `any` and read there by member (`props.data.label`)',
  expected: 'the child renders the member',
  actual: 'renders the slot empty with no diagnostic',
  fixtures: ['memo-object-literal-record-child-prop'],
})
