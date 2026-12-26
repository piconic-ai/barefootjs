import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: "A row's `length` passed to a component that is itself the loop row",
  given:
    'a `.map()` over an array of strings or arrays whose row is a component that takes the row\'s length as a prop, destructured or not (`words.map(({ length }) => <Count key={length} n={length} />)`, `words.map((w, i) => <Count key={i} n={w.length} />)`)',
  expected: "every row renders the component with that row's own length",
  actual: 'leaves the rows for the host to supply: the generated code builds none, with no diagnostic',
  fixtures: ['destructure-length-component-row'],
})
