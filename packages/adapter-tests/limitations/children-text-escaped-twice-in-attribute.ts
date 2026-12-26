import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'Text-only JSX children in an attribute are escaped twice',
  given:
    'a component that binds its JSX children into an element attribute (`title={props.children}`, ``title={`[${props.children}]`}``), called with text that holds a character HTML escapes (`<Note>a "b" c</Note>`)',
  expected: 'the text escaped once (`title="a &quot;b&quot; c"`)',
  actual: 'renders the text escaped twice, so the attribute value holds the character reference itself (`title="a &amp;quot;b&amp;quot; c"`)',
  fixtures: ['children-text-in-attribute', 'children-text-in-attribute-template-literal'],
})
