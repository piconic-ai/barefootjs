import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'Markup nested in a component whose `children` prop is declared `string` or `string[]`',
  given: 'a component declaring `children: string` or `children: string[]` as a required prop, and a caller that nests an element or an expression in it (`<Box><b>{label}</b></Box>`)',
  expected: 'the nested children render in place, as they do for any other `children` type',
  actual: 'renders the nested markup as text (`children: string`), or fails the render (`children: string[]`, or an element with no expression in it): the generated `children` field is typed a string or a slice of strings',
  fixtures: ['array-typed-children-prop', 'string-typed-children-prop'],
})
