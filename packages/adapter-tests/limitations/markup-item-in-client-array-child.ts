import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'The children inside an array child, rendered by the client',
  given: 'an array literal in child position that holds the component\'s JSX children (`<p>{[props.children, 1]}</p>`)',
  expected: 'the item renders as markup beside the other items (`<b>x</b>1`)',
  actual: 'renders the children as text on the client, with their tags spelled out',
  fixtures: ['array-text-child-children-item'],
})
