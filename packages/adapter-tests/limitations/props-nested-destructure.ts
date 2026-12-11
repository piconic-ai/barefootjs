import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'Nested bindings in a props destructure',
  given: 'a component destructures props with a nested binding pattern in its parameter or body',
  expected: 'each leaf holds the value JavaScript binds to it, including its default when applicable',
  diagnostic: 'BF101',
  fixtures: ['props-nested-destructure-param', 'props-nested-destructure-body'],
})
