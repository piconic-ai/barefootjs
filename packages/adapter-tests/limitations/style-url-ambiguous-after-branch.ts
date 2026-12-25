import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A value in the `url(…)` of a style after a branch whose arms reach different parts of the URL',
  given:
    'a template-literal `style` with a value inside `url(…)`, after a ternary or a `Record` lookup that prints literal text in only some arms, or a `?` or `#` in only some arms (`style={`background:url(\'${on ? \'/x\' : \'\'}${a}\')`}`)',
  expected: 'the text of the taken arm, then the value',
  actual: 'renders nothing: the template fails at render time, because the engine cannot tell which part of the URL the value stands in',
  fixtures: ['style-url-branch-before-value'],
})
