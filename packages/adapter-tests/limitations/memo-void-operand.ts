import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'An initial value reading a `void` expression',
  given: 'a component const that reads `void <expr>` and falls back from it (`(void 0) ?? \'a\'`), read on the server',
  expected: 'the read renders the fallback (`a`)',
  actual: 'renders the slot empty',
  fixtures: [
    'server-value-component-const-void-nullish',
  ],
})
