import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'CSR markup reads a module value changed during module initialization',
  given: 'client-rendered markup reads a reassigned module let through one or more consts, or a member of a module const changed by an initialization statement',
  expected: 'the text, attribute or condition uses the value JavaScript observes after the write',
  actual: 'renders empty text, omits the attribute, or selects the false branch',
  fixtures: [
    'module-let-reassigned-const-read-attribute',
    'module-let-reassigned-const-read-chain',
    'module-let-reassigned-const-read-condition',
    'module-let-reassigned-const-read-object',
    'module-let-reassigned-const-read-text',
  ],
})
