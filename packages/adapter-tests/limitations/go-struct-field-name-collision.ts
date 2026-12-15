import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'Distinct object keys that share a Go struct field name are refused',
  given: 'a settled object passed to a required child prop declared as an object type with both Label and label keys',
  expected: 'the child preserves the original keys and reads the missing lowercase label as undefined',
  diagnostic: 'BF101',
  fixtures: ['server-value-extra-static-object-matrix-case-keys-forward'],
})
