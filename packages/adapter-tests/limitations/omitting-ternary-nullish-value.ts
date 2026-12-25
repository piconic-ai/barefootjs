import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A nullish value in the taken arm of a ternary that omits the attribute on its other arm',
  given:
    'an attribute whose value is a ternary with `undefined` or `null` as its second arm and, as its first, a value that is itself nullish: a nested ternary (`href={on ? (deep ? \'/x\' : undefined) : undefined}`)',
  expected: 'no attribute',
  actual: 'renders the attribute with an empty value (`href=""`)',
  fixtures: ['attr-nested-ternary-omitted'],
})
