import { createFixture } from '../src/types'

/**
 * `bare-attribute-value` for the `type` of a `<script>`, with bodies a
 * template engine must go on reading as JavaScript.
 */
export const fixture = createFixture({
  id: 'bare-script-type',
  description: 'The `type` of a <script> written without a value renders the value `true`, and the body as written',
  source: `
export function BareScriptType() {
  return (
    <div>
      <script type>f(1)</script>
      <script type>var ok = n &lt;= 3;</script>
      <script type dangerouslySetInnerHTML={{ __html: 'if (i<n) {g()}' }} />
      <p title="after">after</p>
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test">
      <script type="true">f(1)</script>
      <script type="true">var ok = n <= 3;</script>
      <script type="true">if (i<n ) {g()}</script>
      <p title="after">after</p>
    </div>
  `,
})
