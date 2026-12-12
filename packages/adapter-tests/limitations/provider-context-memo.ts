import { defineLimitation } from '../src/limitations'

// Server-value witnesses for #4159.
export default defineLimitation({
  kind: 'silent',
  title: 'A memo reads a provider value',
  given: 'a child memo reads a field from an enclosing context provider',
  expected: 'the field supplied by the enclosing provider',
  actual: 'omits the provided field because the memo seed does not resolve the provider binding',
  fixtures: [
    'server-value-extra-provider-context',
  ],
})
