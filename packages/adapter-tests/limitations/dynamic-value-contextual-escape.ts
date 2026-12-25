import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'by-design',
  title: 'A dynamic value where the template engine escapes output by context',
  given:
    'an expression in a URL or style attribute (`href={`/p/${a}`}`) whose value holds a character the context escapes: outside ASCII, a space, a brace or a quote in a URL, a brace or a quote in a style',
  expected: 'the value HTML-escaped only (`href="/p/é {x}"`)',
  actual:
    'renders the value escaped for the context: percent-encoded in a URL (`/p/%c3%a9%20%7bx%7d`), replaced by a placeholder in a style (`ZgotmplZ`)',
  reason:
    'The engine escapes a value for the place it stands in, and filters one that could run code there (a `javascript:` URL, a CSS expression). It prints a value as written only when the value is marked safe, which switches that filtering off. Matching the reference would mean marking user data safe, so the stronger escaping is kept.',
  fixtures: ['contextual-escape-dynamic-value', 'template-delimiter-contextual-escape'],
})
