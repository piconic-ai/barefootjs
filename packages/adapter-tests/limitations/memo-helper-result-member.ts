import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A memo reading a member of a module helper result',
  given: 'a memo body reads a field of the object returned by a module-scope helper',
  expected: 'the text contains the returned field value (`v`)',
  actual: 'renders the memo without its field value',
  fixtures: [
    'server-value-memo-body-module-helper',
  ],
})
