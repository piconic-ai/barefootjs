import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A settled object signal spread onto an intrinsic element is refused on Go',
  given: 'an intrinsic element that spreads a signal initialized from a settled object value (`<p {...attrs()} />`)',
  expected: 'the element renders the attributes from the settled object',
  diagnostic: 'BF101',
  fixtures: ['server-value-extra-static-object-spread', 'server-value-extra-static-object-spread-style'],
})
