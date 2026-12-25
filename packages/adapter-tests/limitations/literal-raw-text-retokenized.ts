import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'The literal text of a `<script>` or `<style>` that the template engine tokenizes as part of the template',
  given:
    'a `<script>` or `<style>` whose text, or literal `__html`, is known at compile time and holds a comment, a `//` in a CSS value (`--u: https://example.test`), a `<` in a data block (`type="text/plain"`), or ends inside a line comment or a string',
  expected: 'the text as written',
  actual:
    'renders it without its comments (in a `<style>`, without anything after a `//`) and with the `<` as `&lt;`, or fails at render time when the text of a `<script>` ends inside a comment or a string',
  fixtures: ['raw-text-literal-comment', 'raw-text-literal-comment-dropped'],
})
