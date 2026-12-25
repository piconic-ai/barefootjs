import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A plain object among the items of an array child, rendered by the client',
  given: "an array child one of whose items is a plain object (`<p>{xs}</p>` with `xs: any[]` holding `[{ a: 1 }, 'b']`)",
  expected: 'the object renders nothing, and the other items render (`b`)',
  actual: 'renders the object stringified on the client (`[object Object]b`)',
  fixtures: ['array-text-child-object-item'],
})
