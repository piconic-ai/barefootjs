import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A tag-opening brace where it could change how the template engine escapes what follows',
  given:
    'a `{` that would open a template tag, in a template-literal value where it starts a URL (`href={`{${a}}`}`), stands in a style (`style={`--v:{${a}}`}`) or an event handler (`onclick={`f({${a}})`}`), or belongs to a conditional or nested template literal (`href={on ? `/p{${a}` : a}`)',
  expected: 'the brace as written (`href="{x}"`)',
  actual:
    'renders the brace escaped for the context, since it is printed through an output action: `%7b` in a URL attribute, `ZgotmplZ` in a style, `\\u007b` in a JavaScript template literal',
  fixtures: [
    'template-delimiter-contextual-escape-url-start',
    'template-delimiter-contextual-escape-style',
    'template-delimiter-contextual-escape-handler',
    'template-delimiter-contextual-escape-nested',
  ],
})
