import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A component const computed from an array method with a callback',
  given: 'a component const initialized from an array method with a callback, such as props.xs.filter(r => r.on).length, is read in text',
  expected: 'the text contains the computed value (`1` for one matching row)',
  actual: 'renders the text empty',
  fixtures: [
    'server-value-component-const-filter-length',
  ],
})
