import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'An initial value reading a `void` expression',
  given: 'a component const, signal seed or memo body that reads `void <expr>` and falls back from it (`createMemo(() => (void 0) ?? \'a\')`), read on the server',
  expected: 'the read renders the fallback (`a`)',
  actual: 'renders the slot empty',
  fixtures: [
    'memo-void-nullish-fallback',
    'server-value-component-const-void-nullish',
    'server-value-signal-seed-void-nullish',
  ],
})
