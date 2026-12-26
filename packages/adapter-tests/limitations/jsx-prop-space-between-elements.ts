import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A space between two elements of a JSX-valued prop',
  given: 'a JSX-valued prop whose fragment holds two elements with only a space between them (`header={<><i>1</i> <i>2</i></>}`)',
  expected: 'the space renders between the elements (`<i>1</i> <i>2</i>`)',
  actual: 'drops the space on the client once the component initializes (`<i>1</i><i>2</i>`)',
  fixtures: ['jsx-prop-space-between-elements'],
})
