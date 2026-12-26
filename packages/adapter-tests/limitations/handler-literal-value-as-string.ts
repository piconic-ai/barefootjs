import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A number or a boolean beside a value of another type, or joined to text, in the template literal of a string event handler',
  given:
    'a string event-handler attribute whose value is a template literal without a ternary or a `Record` lookup in it, alone or in a ternary that omits the attribute, with a number or a boolean in its code, where any value of the literal is not proven a number or a boolean (`onclick={`f(${n}, ${s})`}`), is a number with no JavaScript literal (`Infinity`), has a name, a digit, a dot, a `-` or another interpolation right before it or a name, a digit, a dot or another interpolation right after it (`onclick={`select${n}()`}`), or stands beside a brace that would open a template tag',
  expected: 'the text of the value as it is in the code (`select42()`)',
  actual: 'renders the value as a JavaScript string (`select"42"()`)',
  fixtures: ['handler-literal-number-in-name'],
})
