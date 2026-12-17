import { createFixture } from '../src/types'

/**
 * `/* @client *​/` twin of `dangerous-inner-html-script-type-expression`: the
 * value is set by the client at hydration, so the server renders the
 * `<script>` empty.
 */
export const fixture = createFixture({
  id: 'dangerous-inner-html-script-type-expression-client',
  description: 'A /* @client */ dangerouslySetInnerHTML on a <script> whose type is an expression defers to the browser',
  source: `
'use client'
export function DangerousInnerHtmlScriptTypeExpressionClient({ kind, json }: { kind: string; json: string }) {
  return (
    <div>
      <script type={kind} dangerouslySetInnerHTML={/* @client */ { __html: json }} />
    </div>
  )
}
`,
  props: { kind: 'application/ld+json', json: '{"name":"A & B","note":"<i>x</i>"}' },
  expectedHtml: `
    <div bf-s="test"><script bf="s0" type="application/ld+json"></script></div>
  `,
})
