import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A member of an untyped prop that holds source keys',
  given:
    'a prop typed `any` or `Record` that holds an object keyed as the source spells it, read by member directly (`props.data.label`) or through a memo that holds the prop (`({ data: props.data })`)',
  expected: 'the read renders the member',
  actual: 'renders the slot empty: the read is a Go field read, which finds a struct field, a method or a Go-cased key',
  fixtures: ['memo-object-literal-untyped-prop-member'],
})
