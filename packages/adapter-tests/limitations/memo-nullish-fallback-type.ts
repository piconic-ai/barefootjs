import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A memo typed by its `??` fallback over a value of another type',
  given: 'a memo `a ?? b` whose fallback ends in `.length` and whose left side holds a string (`createMemo(() => name() ?? tags().length)`)',
  expected: 'the memo holds the left value and renders it',
  actual: 'renders `NaN`',
  fixtures: ['memo-type-nullish-length-fallback', 'memo-type-nullish-over-element'],
})
