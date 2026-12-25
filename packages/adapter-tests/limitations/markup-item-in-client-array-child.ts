import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A JSX-valued prop inside an array child, rendered by the client',
  given: 'an array literal in child position that holds a JSX-valued prop (`<p>{[title, 1]}</p>` with `title={<b>x</b>}`)',
  expected: 'the prop renders as markup beside the other items (`<b>x</b>1`)',
  actual: 'renders the prop stringified on the client (`[object Object]1`)',
  fixtures: ['array-text-child-markup-item'],
})
