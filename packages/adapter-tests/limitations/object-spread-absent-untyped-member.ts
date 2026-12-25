import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'An absent optional member of a spread object prop',
  given:
    'an object literal that spreads an object prop over an entry of the same name (`({ size: "default", ...props.item })`), where the member is optional, typed as a union, `any` or a record, and left out by the caller',
  expected: 'the entry written before the spread stays',
  actual: 'renders the member empty',
  fixtures: [
    'memo-object-literal-spread-absent-untyped-member',
  ],
})
