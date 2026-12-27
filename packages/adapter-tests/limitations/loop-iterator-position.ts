import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'The position param of a map over an entries/keys/values call',
  given:
    'a `.map()` over `arr.entries()`, `arr.keys()`, `Object.entries(o)`, `Object.keys(o)` or `Object.values(o)` whose callback reads its second param (`Object.entries(o).map(([k, v], i) => …)`)',
  expected: 'the second param is the row position (`0`, `1`, …)',
  diagnostic: 'BF101',
  fixtures: ['loop-iterator-position'],
})
