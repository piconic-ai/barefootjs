import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'by-design',
  title: 'Percent-encoding of a dynamic value in a URL attribute',
  given:
    'an expression in a URL attribute (`href={`/p/${a}`}`) whose value holds a character outside ASCII, a brace, a parenthesis, a quote or an angle bracket, or a space (in a URL attribute other than `srcset`)',
  expected: 'the value HTML-escaped only (`href="/p/é {x}"`)',
  actual: 'renders those characters percent-encoded (`href="/p/%c3%a9%20%7bx%7d"`)',
  reason:
    'The engine normalizes a value for a URL when it escapes it, and prints it as written only when the value is marked safe. That would also switch off its filter against `javascript:` URLs, so matching the reference would mean trusting user data.',
  fixtures: ['contextual-escape-dynamic-value', 'template-delimiter-contextual-escape'],
})
