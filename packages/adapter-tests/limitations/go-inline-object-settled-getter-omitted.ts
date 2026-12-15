import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'An inline object child prop contains a settled signal getter',
  given: 'an inline object passed to a child contains a getter of a settled signal',
  expected: 'the child renders the getter value from its input object',
  actual: 'omits the getter value from the child Input, so the child renders empty',
  fixtures: ['server-value-extra-static-inline-object-child-prop'],
})
