import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A number or a boolean in the template literal of a string event handler',
  given:
    'a string event-handler attribute whose whole value is a template literal without a ternary or a `Record` lookup in it, with a number or a boolean as an interpolation (`onclick={`f(${n})`}`)',
  expected: 'the value as a JavaScript number or boolean (`f(42)`)',
  actual: 'renders it as a JavaScript string (`f("42")`)',
  fixtures: ['handler-literal-number-argument'],
})
