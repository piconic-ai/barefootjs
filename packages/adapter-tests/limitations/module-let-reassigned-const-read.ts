import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'Markup reads a module value changed during module initialization',
  given: 'markup reads a reassigned module let through one or more consts, or a member of a module const changed by an initialization statement',
  expected: 'the text, attribute or condition uses the value JavaScript observes after the write',
  diagnostic: 'BF101',
  fixtures: [
    'module-let-reassigned-const-read-attribute',
    'module-let-reassigned-const-read-chain',
    'module-let-reassigned-const-read-condition',
    'module-let-reassigned-const-read-object',
    'module-let-reassigned-const-read-text',
  ],
})
