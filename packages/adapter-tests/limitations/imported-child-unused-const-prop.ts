import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'Unbound const passed as an unused prop to an imported child',
  given:
    'a component-local const initialized with `new Map()` and passed as a prop to a child imported from another file that does not read it',
  expected: 'the parent and the child render, with the child displaying `ready`',
  actual: 'throws while rendering the parent because the child call evaluates an undeclared template variable',
  fixtures: ['imported-child-unused-const-prop'],
})
