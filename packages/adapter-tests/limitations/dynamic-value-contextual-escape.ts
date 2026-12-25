import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'by-design',
  title: 'A dynamic value where the template engine escapes output by context',
  given:
    'an expression in a URL attribute or a string `style` attribute whose value is not on the engine\'s list for that place, harmless values included: in a URL, a scheme other than `http`, `https` and `mailto` at the start (`tel:+15551234`), or a character it encodes (outside ASCII, a space, a brace, a parenthesis, a quote); in a string style, a parenthesis, a slash, a quote or a brace (`rgb(1, 2, 3)`, `var(--brand)`, `calc(100% - 2px)`, `1/2`)',
  expected: 'the value HTML-escaped only (`href="tel:+15551234"`, `style="color:rgb(1, 2, 3)"`)',
  actual:
    'renders another value: `#ZgotmplZ` for the URL scheme, percent-encoding for the characters in a URL (`/p/%c3%a9%20%7bx%7d`), and `ZgotmplZ` for the style value, so the link or the declaration does not work',
  reason:
    'The engine filters by an allow-list for the place a value stands in. That stops a `javascript:` URL or a CSS injection, and it also replaces harmless values that are not on the list. It prints a value as written only when the value is marked safe, which switches the whole filter off, so matching the reference would mean marking user data safe. The object form (`style={{ color: value }}`) renders such values as the reference does.',
  fixtures: ['contextual-escape-dynamic-value', 'template-delimiter-contextual-escape'],
})
