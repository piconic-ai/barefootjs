import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'CSR mount of an attribute reading a component const that runs a callback',
  given:
    "an attribute reading a component-body const whose initializer runs a callback array method on a prop (`const joined = b.map(s => s).join('')`, `<p title={joined}>`), rendered client-side",
  expected: 'the attribute holds the computed value',
  actual: 'renders without the attribute: the client template cannot recompute the const and init never sets the attribute',
  fixtures: [
    'component-const-callback-method-attribute',
  ],
})
