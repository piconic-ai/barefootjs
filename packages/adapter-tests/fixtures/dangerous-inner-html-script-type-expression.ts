import { createFixture } from '../src/types'

/**
 * A dynamic `dangerouslySetInnerHTML` on a `<script>` whose type is computed
 * at render time (`dangerous-inner-html-raw-text-dynamic` covers literal
 * types): a bare expression, a nullable one, a ternary and a template
 * literal, each holding a JavaScript type and a non-JavaScript one. The value
 * prints as written whatever the type.
 */
export const fixture = createFixture({
  id: 'dangerous-inner-html-script-type-expression',
  description: 'A dynamic dangerouslySetInnerHTML on a <script> whose type is computed at render time prints the value as written',
  source: `
'use client'
export function DangerousInnerHtmlScriptTypeExpression({ kind, text, maybe, on, sub, json }: { kind: string; text: string; maybe?: string; on: boolean; sub: string; json: string }) {
  return (
    <div>
      <script type={kind} dangerouslySetInnerHTML={{ __html: json }} />
      <script type={text} dangerouslySetInnerHTML={{ __html: json }} />
      <script type={maybe} dangerouslySetInnerHTML={{ __html: json }} />
      <script type={on ? 'text/plain' : 'module'} dangerouslySetInnerHTML={{ __html: json }} />
      <script type={\`application/\${sub}\`} dangerouslySetInnerHTML={{ __html: json }} />
    </div>
  )
}
`,
  props: { kind: 'application/ld+json', text: 'text/plain', on: true, sub: 'ld+json', json: '{"name":"A & B","note":"<i>it\'s</i>"}' },
  expectedHtml: `
    <div bf-s="test">
      <script bf="s0" type="application/ld+json">{"name":"A & B","note":"<i>it&#39;s</i>"}</script>
      <script bf="s1" type="text/plain">{"name":"A & B","note":"<i>it&#39;s</i>"}</script>
      <script bf="s2">{"name":"A & B","note":"<i>it&#39;s</i>"}</script>
      <script bf="s3" type="text/plain">{"name":"A & B","note":"<i>it&#39;s</i>"}</script>
      <script bf="s4" type="application/ld+json">{"name":"A & B","note":"<i>it&#39;s</i>"}</script>
    </div>
  `,
})
