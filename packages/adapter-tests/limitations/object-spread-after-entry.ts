import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'An object spread that is not the first entry of its literal',
  given: 'an object literal computed at render whose spread follows another entry (`({ size: "default", ...props.item })`)',
  expected: 'the spread members replace the entries before it',
  diagnostic: 'BF101',
  fixtures: ['memo-object-literal-spread-absent-untyped-member'],
})
