import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A literal `dangerouslySetInnerHTML` that the template engine tokenizes as part of the template',
  given:
    'a string literal as the `__html` of an element other than `<style>` or `<script>`, holding an HTML comment, a `<` that opens no tag, or a `<script>` or `<style>` whose text holds a comment',
  expected: 'the literal as written',
  actual:
    'renders it without its comments and with the `<` as `&lt;`, or fails at render time when the text of a `<script>` in it ends inside a comment or a string',
  fixtures: ['dangerous-inner-html-literal-comment'],
})
