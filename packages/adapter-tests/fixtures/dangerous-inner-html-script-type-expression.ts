import { createFixture } from '../src/types'

/**
 * A dynamic `dangerouslySetInnerHTML` on a `<script>` whose type is computed
 * at render time (`dangerous-inner-html-raw-text-dynamic` covers the settled
 * types). The value prints as written whatever the type.
 */
export const fixture = createFixture({
  id: 'dangerous-inner-html-script-type-expression',
  description: 'A dynamic dangerouslySetInnerHTML on a <script> whose type is an expression prints the value as written',
  escapes: [{ kind: 'client-directive', fixture: 'dangerous-inner-html-script-type-expression-client' }],
  source: `
'use client'
export function DangerousInnerHtmlScriptTypeExpression({ kind, json }: { kind: string; json: string }) {
  return (
    <div>
      <script type={kind} dangerouslySetInnerHTML={{ __html: json }} />
    </div>
  )
}
`,
  props: { kind: 'application/ld+json', json: '{"name":"A & B","note":"<i>x</i>"}' },
  expectedHtml: `
    <div bf-s="test"><script bf="s0" type="application/ld+json">{"name":"A & B","note":"<i>x</i>"}</script></div>
  `,
})
