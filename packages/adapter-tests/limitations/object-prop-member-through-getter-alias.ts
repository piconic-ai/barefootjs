import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'Member of an object-typed prop read through an alias of its getter, as a text child',
  given:
    'a boolean or infinite number member of an object-typed prop held by a signal or memo, read as a text child through a second name for the getter (`const read = shown`, `{read()}`)',
  expected: 'a boolean renders nothing, an infinity renders `Infinity` / `-Infinity`, as through the getter itself',
  actual: 'renders the boolean as text (`true` / `false`, or `1` / `0`), or the infinity in the runtime language\'s own spelling (`Inf`)',
  fixtures: ['object-prop-member-getter-alias-text-child'],
})
