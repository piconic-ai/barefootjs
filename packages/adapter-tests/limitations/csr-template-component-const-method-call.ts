import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A component const computed by a method call on prop data',
  given: 'a component const computed by a method call on prop data, such as Math.max(props.a, props.b) or props.x.toUpperCase(), read in text',
  expected: 'the text contains the computed maximum or uppercase string',
  actual: 'renders the text slot empty',
  fixtures: [
    'server-value-component-const-math-max',
    'server-value-component-const-upper',
  ],
})
