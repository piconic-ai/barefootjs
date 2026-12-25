import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A tag-opening brace where it could change how the template engine escapes what follows',
  given:
    'a `{` that would open a template tag, in a template-literal value where no literal text stands before it in a URL (`href={`{${a}}`}`, or after an expression or a ternary, `href={`${base}{${a}}`}`), stands in a style (`style={`--v:{${a}}`}`) or an event handler (`onclick={`f({${a}})`}`), stands in an attribute the engine takes for a URL by a part of its name (`xlink:href`, or a name holding `src`, `uri` or `url` such as `image-url`), or belongs to a conditional or nested template literal (`href={on ? `/p{${a}` : a}`)',
  expected: 'the brace as written (`href="{x}"`)',
  actual:
    'renders the brace escaped for the context, since it is printed through an output action: `%7b` in a URL attribute, `ZgotmplZ` in a style, `\\u007b` in a JavaScript template literal',
  fixtures: [
    'template-delimiter-contextual-escape-url-start',
    'template-delimiter-contextual-escape-url-names',
    'template-delimiter-contextual-escape-style',
    'template-delimiter-contextual-escape-handler',
    'template-delimiter-contextual-escape-nested',
  ],
})
