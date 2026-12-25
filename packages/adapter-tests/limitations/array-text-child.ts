import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'An array the compiler cannot tell from its type, in child position',
  given: 'an array interpolated as a child whose type is `any`, or declared through a type the compiler does not resolve: a generic alias, a utility type such as `Pick`, the value of an `Object.entries` row, the rest element of a destructured row, a type assertion, one element of a `.map()` result, the declared return type of a function, or a member of a memo\'s object (`<p>{xs}</p>` with `xs: any`)',
  expected: 'the items render one after another, with no separator (`ab`)',
  actual: "renders the array stringified: its items joined with commas (`a,b`), or the template runtime's own notation for an array",
  fixtures: ['array-text-child-untyped', 'array-text-child-unresolved-type', 'array-text-child-asserted-type', 'array-text-child-mapped-element', 'memo-object-literal-array-member-text'],
})
