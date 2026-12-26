import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A destructured row of an object iteration',
  given: 'a `.map()` over `Object.values(o)` whose callback destructures the row (`({ name }) => …`)',
  expected: "each row reads its own value's fields",
  diagnostic: 'BF104',
  fixtures: ['object-values-destructured-row'],
})
