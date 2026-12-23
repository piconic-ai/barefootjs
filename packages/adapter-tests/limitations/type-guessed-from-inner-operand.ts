import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A value typed by a `.length` or `.includes()` inside it',
  given:
    'an untyped signal, memo or const that only holds a `.length` or `.includes()`, without being one or a string: a comparison, a choice with one string arm, `Number()` or `String()` of it, a concatenation ending in it, a `.filter()` or `.join()` argument using it',
  expected: 'the value renders by what it is',
  actual: 'renders it as the guessed type: a boolean as text, a number as nothing, a string as `NaN`, or Go that does not compile',
  fixtures: [
    'memo-type-comparison-length',
    'memo-type-mixed-choice-length',
    'memo-type-number-of-includes',
    'memo-type-filter-rows-in-components',
    'memo-type-concat-includes',
    'memo-type-string-of-filter-join',
    'memo-type-join-separator-includes',
  ],
})
