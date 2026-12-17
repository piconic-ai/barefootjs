import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'CSR markup reads a module value changed during module initialization',
  given: 'client-rendered markup reads a reassigned module let through one or more consts, or an object member or array changed by module initialization',
  expected: 'the text, attribute, condition, child input or loop uses the value JavaScript observes after the write',
  actual: 'renders a stale or missing value',
  fixtures: [
    'module-let-pushed-array-loop',
    'module-let-reassigned-array-loop',
    'module-let-reassigned-const-read-alias',
    'module-let-reassigned-const-read-attribute',
    'module-let-reassigned-const-read-chain',
    'module-let-reassigned-const-read-child',
    'module-let-reassigned-const-read-condition',
    'module-let-reassigned-const-read-delete',
    'module-let-reassigned-const-read-destructured-alias',
    'module-let-reassigned-const-read-destructuring-write',
    'module-let-reassigned-const-read-reassigned-alias',
    'module-let-reassigned-const-read-escape',
    'module-let-reassigned-const-read-object',
    'module-let-reassigned-const-read-text',
    'module-let-reassigned-const-read-values-alias',
    'module-let-reassigned-const-read-values-callback',
  ],
})
