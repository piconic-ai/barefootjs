import { defineLimitation } from '../src/limitations'

// Server-value witnesses for #4159.
export default defineLimitation({
  kind: 'silent',
  title: 'A memo block mutates local state before returning',
  given: 'a block memo accumulates a string or pushes into a local array before reading the result',
  expected: 'the text computed after executing the statements, including the empty-selection fallback',
  actual: 'renders the memo without executing the statement list that supplies its initial value',
  fixtures: [
    'combobox-form-demo',
    'select-form-demo',
    'server-value-memo-body-local-array-relational',
    'server-value-memo-body-statement-loop',
    'server-value-memo-body-statement-reassignment',
  ],
})
