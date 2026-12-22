import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A boolean method result concatenated into a string',
  given: 'a string concatenation over a boolean method call (`\'has=\' + tags().includes(\'x\')`)',
  expected: 'the boolean is spelled `true` / `false`',
  actual: 'renders `1` for `true`',
  fixtures: ['memo-type-concat-includes'],
})
