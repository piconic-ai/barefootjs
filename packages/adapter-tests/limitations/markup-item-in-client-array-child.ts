import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'Markup inside an array child, rendered by the client',
  given: 'an array literal in child position that holds a JSX-valued prop (`<p>{[title, 1]}</p>` with `title={<b>x</b>}`) or the children (`<p>{[props.children, 1]}</p>`)',
  expected: 'the item renders as markup beside the other items (`<b>x</b>1`)',
  actual: 'renders the item as text on the client: a JSX-valued prop as `[object Object]`, the children with their tags spelled out',
  fixtures: ['array-text-child-markup-item', 'array-text-child-children-item'],
})
