import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A destructure default that assigns an earlier binding of its pattern',
  given:
    'a destructure whose default assigns an earlier binding of the same pattern, either directly or through a local helper (`let { a = 1, b = (a = 2), c = a } = props`)',
  expected: 'a later default sees the assignment when the writing prop is omitted (`c` renders `2`) and the original value when it is supplied (`1`)',
  diagnostic: 'BF101',
  fixtures: [
    'destructure-default-earlier-assignment',
    'destructure-default-earlier-assignment-alias',
    'destructure-default-earlier-assignment-helper',
    'destructure-default-earlier-assignment-late-helper',
  ],
})
