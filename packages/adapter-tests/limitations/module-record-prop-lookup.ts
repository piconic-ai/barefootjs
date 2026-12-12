import { defineLimitation } from '../src/limitations'

// Server-value witnesses for #4159.
export default defineLimitation({
  kind: 'silent',
  title: 'A server value selects a module record member by prop',
  given: 'a seed or memo indexes a module record using a key derived from caller props',
  expected: 'the member selected by the supplied prop, including non-default variant classes',
  actual: 'renders a missing or default value because the initial read does not resolve the lookup for the caller',
  fixtures: [
    'server-value-memo-body-module-record-prop',
    'server-value-signal-seed-module-record-prop',
    'toggle',
  ],
})
