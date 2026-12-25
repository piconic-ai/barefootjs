import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'An array as an attribute value',
  given:
    'an array read as an attribute value (`title={m().list}`)',
  expected: 'the attribute holds the items joined with commas (`a,b`)',
  actual: "renders the template runtime's own notation for an array, or an empty attribute",
  fixtures: [
    'memo-object-literal-array-member-attribute',
  ],
})
