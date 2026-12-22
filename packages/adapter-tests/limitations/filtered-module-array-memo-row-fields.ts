import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'Plain-element rows of a memo that filters an array of objects',
  given: 'a memo returning `.filter()` of a typed array of objects, rendered with `.map()` to plain elements (`const rows = createMemo(() => orders.filter(o => o.amount > 0))`)',
  expected: 'each row renders its fields',
  actual: 'renders every row with its fields and key empty',
  fixtures: ['memo-filtered-module-array-row-fields'],
})
