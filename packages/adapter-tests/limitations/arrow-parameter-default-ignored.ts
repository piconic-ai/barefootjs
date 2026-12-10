import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A callback parameter with a default value',
  given:
    'a callback whose parameter has a default (`[undefined].map((x = 7) => x ?? 3)`), evaluated on the server to seed a signal or fill a text',
  expected: 'the default applies when the argument is undefined (`7`)',
  actual: 'renders as if the parameter had no default (`3`): the template evaluator binds `undefined` and skips the initializer',
  fixtures: ['signal-seed-arrow-parameter-default'],
})
