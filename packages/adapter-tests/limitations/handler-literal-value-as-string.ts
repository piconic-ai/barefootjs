import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A number or a boolean joined to the text beside it in the template literal of a string event handler',
  given:
    'a string event-handler attribute whose value is a template literal without a ternary or a `Record` lookup in it, alone or in a ternary that omits the attribute, with a number or a boolean in its code that has a name, a digit, a dot, a quote or another interpolation right beside it (`onclick={`select${n}()`}`), follows a `-` with no space, or is interpolated through a nested template literal',
  expected: 'the text of the value as part of the code (`select42()`)',
  actual: 'renders the value as a JavaScript string (`select"42"()`)',
  fixtures: ['handler-literal-number-in-name'],
})
