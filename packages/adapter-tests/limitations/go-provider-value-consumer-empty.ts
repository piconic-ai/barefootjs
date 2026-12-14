import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A context consumer reading a provider value on Go',
  given:
    'a component that provides `{ count: count(), onChange: () => {} }` (or a getter `{ get: () => count() }`) and a descendant that reads it through `useContext` and renders `ctx.count` or `ctx.get()`',
  expected: 'the consumer renders the provider value (`5`)',
  actual:
    'renders an empty element, since the Go constructor does not carry the provider value to the consumer',
  fixtures: ['server-value-extra-provider-field-seed', 'server-value-extra-provider-getter-seed'],
})
