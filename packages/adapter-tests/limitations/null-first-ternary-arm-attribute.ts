import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'An attribute whose ternary omits it on the first arm, written `null`',
  given: 'an attribute whose value is a ternary with `null` as its first arm (`href={on ? null : url}`), when that arm is taken; `undefined` there, or `null` as the second arm, is not affected',
  expected: 'no attribute',
  actual: 'renders the attribute with an empty value (`href=""`)',
  fixtures: ['attr-null-first-ternary-arm'],
})
