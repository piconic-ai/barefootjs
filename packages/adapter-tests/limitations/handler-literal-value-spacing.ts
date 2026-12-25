import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'by-design',
  title: 'Spaces around a number or a boolean in the code of a string event handler',
  given:
    'a string event-handler attribute whose value is a template literal, whose values are all numbers or booleans, with one as a value of its own in the code (`onclick={`f(${n})`}`)',
  expected: 'the value alone (`f(42)`)',
  actual: 'renders the value with a space on each side (`f( 42 )`), which is the same JavaScript',
  reason:
    'The engine writes these spaces itself, so that a value cannot run into a keyword or a name beside it. Leaving them out takes marking the value as trusted script, which removes the escaping with them.',
  fixtures: ['handler-literal-number-argument'],
})
