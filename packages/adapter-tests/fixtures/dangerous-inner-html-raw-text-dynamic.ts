import { createFixture } from '../src/types'

/**
 * A dynamic `dangerouslySetInnerHTML` on a `<script>` / `<style>` prints the
 * value as written, whatever the element's raw-text context: a JSON-LD
 * script, a script with no type, a style, and a script whose type is read as
 * another kind of text. The values hold the characters each context escapes
 * (`&`, `<`, `>`, both quotes), so a backend that escapes the value for the
 * context (a JS-quoted string, `\3c ` in CSS) diverges.
 */
export const fixture = createFixture({
  id: 'dangerous-inner-html-raw-text-dynamic',
  description: 'A dynamic dangerouslySetInnerHTML on <script> / <style> prints the value as written in every raw-text context',
  source: `
'use client'
export function DangerousInnerHtmlRawTextDynamic({ json, js, css, tmpl }: { json: string; js: string; css: string; tmpl: string }) {
  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />
      <script dangerouslySetInnerHTML={{ __html: js }} />
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <script type="text/template" dangerouslySetInnerHTML={{ __html: tmpl }} />
    </div>
  )
}
`,
  props: {
    json: '{"@context":"https://schema.org","name":"A & B","note":"<i>it\'s</i>"}',
    js: 'void "a & \'b\' <c>"',
    css: '.a > .b { content: "&" }',
    tmpl: '<a href="/x?a=1&b=2" title=\'t\'>t</a>',
  },
  expectedHtml: `
    <div bf-s="test">
      <script bf="s0" type="application/ld+json">{"@context":"https://schema.org","name":"A & B","note":"<i>it&#39;s</i>"}</script>
      <script bf="s1">void "a & &#39;b&#39; <c>"</script>
      <style bf="s2">.a> .b { content: "&" }</style>
      <script bf="s3" type="text/template"><a href="/x?a=1&b=2" title=&#39;t&#39;>t</a></script>
    </div>
  `,
})
