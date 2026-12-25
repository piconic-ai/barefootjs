import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'An object memo passed whole to a child that reads it as Go fields',
  given:
    'the object of a memo such as `({ label: a() })`, or an object inside it, passed to a child whose prop is typed `any`, `Record` or with a named object type, and read there by member (`props.data.label`)',
  expected: 'the child renders the member',
  actual: 'renders the slot empty with no diagnostic',
  fixtures: ['memo-object-literal-record-child-prop', 'memo-object-literal-typed-child-prop'],
})
