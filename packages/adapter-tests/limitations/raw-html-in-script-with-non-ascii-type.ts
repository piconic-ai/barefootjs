import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A dynamic `dangerouslySetInnerHTML` on a `<script>` whose type holds a character outside ASCII',
  given:
    'a `dangerouslySetInnerHTML` whose `__html` is a value computed at render time, on a `<script>` whose literal `type` holds a character outside ASCII (a BOM or U+0085 after `application/ld+json`)',
  expected: 'the value as written inside the element',
  diagnostic: ['BF101'],
  fixtures: ['dangerous-inner-html-script-type-non-ascii'],
})
