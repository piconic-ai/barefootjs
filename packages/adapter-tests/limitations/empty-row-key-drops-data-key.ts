import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A loop row whose key is the empty string loses its data-key',
  given: 'a keyed loop of components whose key value is the empty string for one row',
  expected: 'the row carries `data-key=""`, which is how the client tells the row from its siblings',
  actual: 'leaves the attribute out of that row, as if the row had no key',
  fixtures: ['scope-id-empty-row-key'],
})
