import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'Rows of an all-literal object read through an array method',
  given:
    'an array of objects inside a signal or memo whose values are all literals (`createMemo(() => ({ rows: [{ id: "a" }] }))`), read through `find` / `findLast` and a member, `slice`, or `toSorted` with `localeCompare`',
  expected: 'the found member renders, the rows are sorted, and the sliced rows render their members',
  actual: 'renders the member empty, or the rows unsorted, with no diagnostic',
  fixtures: ['memo-object-literal-static-rows'],
})
