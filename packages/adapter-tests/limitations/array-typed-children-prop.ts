import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'Children nested in a component whose `children` prop is an array of a primitive type',
  given: 'a component declaring `children: string[]` and a caller that nests its children (`<Box>{xs}</Box>`)',
  expected: 'the nested children render in place, as they do for any other `children` type',
  actual: 'throws at render time: the generated `children` field holds a slice of strings, and the nested markup cannot be put in it',
  fixtures: ['array-typed-children-prop'],
})
