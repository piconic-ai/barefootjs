import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'The children of a loop-row component, in a row added on the client',
  given:
    'a component that is itself the loop row, receives children (`rows().map(row => <Box key={row} children={row} />)`, or as JSX children), and places them below its root element (`<li><span>{props.children}</span></li>`), reads them with a fallback (`{props.children || \'empty\'}`) or holds them in state, in a row added after the first render',
  expected: 'the children render once, where the component places them, as in a row present at the first render',
  actual: 'renders the children at the end of the row\'s root element, so the place the component gives them is empty, or shows the fallback or a second copy',
  fixtures: ['loop-row-added-children'],
})
