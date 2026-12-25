import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A choice between texts inside a template literal that an outer ternary omits, in a URL, style or handler',
  given:
    'an attribute whose value is a template literal in a ternary with `undefined` or `null` as its other arm (`href={on ? `/p${more ? \'?q=\' : \'/\'}${a}` : undefined}`), on a URL, `srcset`, `style` or event-handler attribute, when an interpolation may choose between literal texts: a ternary, a `Record` lookup, `||` or `&&` with a string, or a const holding one',
  expected: 'the literal with the chosen text (`href="/p?q=x"`)',
  diagnostic: ['BF101'],
  fixtures: ['attr-omitted-literal-choice-of-text'],
})
