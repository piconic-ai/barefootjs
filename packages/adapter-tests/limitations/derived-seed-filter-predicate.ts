import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A derived seed filters with a chained string-method predicate',
  given: 'a server-read memo whose array filter predicate chains string method calls on a row field and the current search value',
  expected: 'the predicate filters the array and the resulting rows and counts render in server HTML',
  diagnostic: 'BF101',
  fixtures: ['data-table', 'data-table-filtering-demo', 'data-table-selection-demo'],
})
