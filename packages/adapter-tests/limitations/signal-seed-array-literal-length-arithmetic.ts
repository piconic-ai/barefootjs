import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A signal seeded from arithmetic over the length of an array literal',
  given:
    'a signal seed adding to the length of an array literal (`createSignal([\'y\', \'z\'].length + 1)`) that the server render reads',
  expected: 'the signal holds the sum (`3`)',
  diagnostic: 'BF101',
  fixtures: [
    'signal-seed-array-literal-length-arithmetic',
  ],
})
