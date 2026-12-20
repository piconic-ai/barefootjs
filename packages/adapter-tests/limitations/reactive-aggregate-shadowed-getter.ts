import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'Reactive const aggregate reads a getter shadowed by a loop row',
  given: 'a template reads a const aggregate inside a loop whose row binding shadows a signal or memo getter used by the aggregate initializer',
  expected: 'the value computed using the getter in the scope of the initializer',
  diagnostic: 'BF101',
  fixtures: ['signal-const-object-child-prop-shadow'],
})
