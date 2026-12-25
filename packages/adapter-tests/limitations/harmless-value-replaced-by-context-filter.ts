import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A harmless dynamic value that the context filter of the template engine replaces',
  given:
    'an expression in a template-literal `style` whose value holds a parenthesis or a slash (`rgb(1, 2, 3)`, `var(--brand)`, `calc(100% - 2px)`, `1/2`), one in a `srcset` whose value holds a space (`my photo.png` in `srcSet={`/p/${a} 1x`}`), or one that starts a URL with a scheme other than `http`, `https` and `mailto` (`tel:+15551234`)',
  expected: 'the value as written (`style="color:rgb(1, 2, 3)"`, `href="tel:+15551234"`)',
  actual: 'renders a placeholder in its place (`style="color:ZgotmplZ"`, `srcset="/p/#ZgotmplZ 1x"`, `href="#ZgotmplZ"`)',
  fixtures: ['contextual-escape-filtered-value'],
})
