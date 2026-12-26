import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A method call no template lowers',
  given: 'a template expression calling, with arguments, a method outside the array-method catalogue (`s().localeCompare(\'m\')`), or, with none, a method of a JavaScript global (`Date.now()`), outside any higher-order callback, directly, in a memo body (`createMemo(() => props.x.localeCompare(\'m\'))`) or through a computed const it reads (`const keys = Object.keys(labels)`)',
  expected: 'the method runs and its result renders in the server HTML',
  diagnostic: 'BF101',
  fixtures: [
    'unlowered-method-call',
    'computed-const-read-unlowerable',
    'unlowered-global-call',
    'destructure-default-shared-array',
    'destructure-default-shared-array-renamed',
    'server-value-component-const-method-out-of-vocabulary',
    'memo-typeof-method-call-prop',
    'memo-method-call-prop',
  ],
})
