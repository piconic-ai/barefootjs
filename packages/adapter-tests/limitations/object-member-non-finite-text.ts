import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A non-finite number read as an object member, printed as text',
  given:
    'an object whose member holds a non-finite number (`createMemo<Obj>(() => ({ inf: 1 / 0, neg: -1 / 0 }))`), read member by member as text (`{m().inf}`)',
  expected: 'the text spells the number as JS does (`Infinity`, `-Infinity`)',
  actual: 'renders `Inf` / `-Inf`',
  fixtures: ['memo-object-body-named-type-non-finite'],
})
