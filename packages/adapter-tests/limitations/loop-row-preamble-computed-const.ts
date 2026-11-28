import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A computed const read in a loop row preamble',
  given: 'a `.map()` row preamble local whose initializer reads a component or module const that is itself computed (`const next = base.k + 1`, `const prefix = tag + \':\'`), not a literal',
  expected: 'each row renders the local computed from the const\'s value, as a read of the const in the row\'s JSX does',
  actual: 'throws while rendering: the template reads the const as a field of the component\'s props that the generated type does not declare',
  fixtures: [
    'loop-row-preamble-module-const-chain',
    'loop-row-preamble-component-const',
  ],
})
