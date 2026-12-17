import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A dynamic `dangerouslySetInnerHTML` on a `<script>` whose type is computed at render time',
  given:
    'a `dangerouslySetInnerHTML` whose `__html` is a value computed at render time, on a `<script>` whose `type` ends in a value computed at render time (`<script type={kind} dangerouslySetInnerHTML={{ __html: json }} />`)',
  expected: 'the value as written inside the element',
  diagnostic: ['BF101'],
  fixtures: ['dangerous-inner-html-script-type-expression'],
})
