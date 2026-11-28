import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'Strict equality between an object or array and itself',
  given:
    '`===` / `!==` with the same object or array on both sides (`arr === arr`), including in a loop preamble `const` on an element of an optional or nullable object array (`rows[0] === rows[0]`), and through a const that aliases an object const or holds it in a member (`C === B` with `const C = B`, `B.a === A` with `const B = { a: A }`), and a prop read through a const beside a direct or memo read of it (`one[0] === d` with `const one = [d]`) or two prop defaults naming one module const (`a === b` with `{ a = shared, b = shared }`)',
  expected: '`===` is true and `!==` is false',
  diagnostic: 'BF101',
  fixtures: [
    'strict-equality-same-reference',
    'strict-equality-preamble-reference',
    'strict-equality-optional-array-element',
    'strict-equality-nullable-array-element',
    'module-const-literal-identity',
    'const-literal-identity-positions',
    'component-const-prop-object-identity',
    'module-const-alias-identity',
    'module-const-member-alias-identity',
    'destructure-default-param-inlined-const-identity-reads',
    'destructure-default-param-shared-module-const',
  ],
})
