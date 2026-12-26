import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A memo typed by its `??` fallback over a value of another type',
  given:
    'a memo `a ?? b` whose left side holds another type than its fallback: a string over a fallback ending in `.length` (`createMemo(() => name() ?? tags().length)`), or a member of an object-typed prop over a boolean or string literal (`createMemo(() => props.cfg.label ?? false)`, `createMemo(() => props.cfg.off ?? \'none\')` in a concatenation or a test, or as a text child through a const or behind another `??`)',
  expected: 'the memo holds the left value and renders it',
  actual: 'renders `NaN`, nothing, or the runtime language\'s own spelling of the boolean, the text `false`, takes `false` as truthy, or fails the render',
  fixtures: [
    'memo-type-nullish-length-fallback',
    'memo-type-nullish-over-element',
    'memo-type-nullish-boolean-fallback',
    'memo-type-nullish-boolean-member-concat',
    'memo-type-nullish-boolean-member-test',
    'memo-type-nullish-boolean-member-local',
  ],
})
