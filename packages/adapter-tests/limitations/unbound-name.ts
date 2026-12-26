import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'Unbound names in a server-read initializer',
  given: 'a server-read initializer depends on a name with no template binding, such as an imported helper, provider value, unresolved module const or the whole props object',
  expected: 'the initial value computed using the JavaScript binding',
  diagnostic: 'BF101',
  fixtures: [
    'module-const-array-spread-unresolved',
    'server-value-extra-module-loose-array-equality',
    'server-value-extra-module-object-getter-alias',
    'server-value-extra-module-object-identity',
    'server-value-extra-provider-context',
    'server-value-memo-body-imported-helper',
    'server-value-memo-body-module-helper-argument',
    'server-value-signal-seed-imported-helper',
    'server-value-signal-seed-module-helper-argument',
    'signal-seed-module-helper-const-member',
    'memo-object-literal-spread-unresolved-call',
    'memo-props-object-member-read',
  ],
})
