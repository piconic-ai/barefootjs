import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'by-design',
  title: 'Percent-encoding of a dynamic value in a URL attribute',
  given:
    'an expression in a URL attribute (`href={`/p/${a}`}`) whose value holds a character outside ASCII, a brace, a parenthesis, a quote or an angle bracket, or a space (in a URL attribute other than `srcset`)',
  expected: 'the value HTML-escaped only (`href="/p/é {x}"`)',
  actual: 'renders those characters percent-encoded (`href="/p/%c3%a9%20%7bx%7d"`)',
  reason:
    'The engine percent-encodes every value it prints in a URL, one marked as a trusted URL included: that mark only skips the check of its scheme. Printing the bytes as written takes marking the whole attribute as trusted markup, which removes the filter against `javascript:` URLs with it, so matching the reference would mean trusting user data.',
  fixtures: [
    'contextual-escape-dynamic-value',
    'template-delimiter-contextual-escape',
    'url-attr-branch-before-value',
    'attr-template-literal-omitted-by-ternary',
    'url-attr-branch-absent-value',
    'attr-omitting-ternary-absent-prop',
  ],
})
