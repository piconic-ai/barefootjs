import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A member read of a seed built from the whole props object',
  given:
    'a signal or memo built from the whole props object (`props`, `({ ...props })`, `({ ...props, n: 1 })`), read by member where no refusal is raised',
  expected: 'the read renders the prop',
  actual: 'renders the read empty with no diagnostic, or fails at render',
  fixtures: [
    'memo-props-object-member-read',
    'memo-props-object-child-input-read',
    'memo-props-object-mixed-member-read',
  ],
})
