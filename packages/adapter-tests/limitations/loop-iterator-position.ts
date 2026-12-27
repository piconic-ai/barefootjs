import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'The position param of a map over Object.entries, keys or values',
  given:
    'a `.map()` directly over `Object.entries(x)`, or over `Object.keys(x)` / `Object.values(x)` with `x` typed as a record, `x` a name or property path, whose callback reads its second param (`Object.entries(o).map(([k, v], i) => …)`)',
  expected: 'the second param is the row position (`0`, `1`, …)',
  diagnostic: 'BF101',
  fixtures: ['loop-iterator-position', 'loop-iterator-position-record'],
})
