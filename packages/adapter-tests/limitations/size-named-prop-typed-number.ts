import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A string prop named `size` or `length` seeding a signal',
  given: 'a signal or memo whose value is a read of a non-collection prop named `size` or `length` (`createSignal(props.size)` with `size?: string`)',
  expected: 'the value renders as the passed string',
  actual: 'emits a props constructor that does not compile, since the value is typed a number',
  fixtures: ['signal-seed-string-prop-named-size'],
})
