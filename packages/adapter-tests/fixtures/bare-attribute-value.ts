import { createFixture } from '../src/types'

/**
 * An attribute written without a value is `true` in JSX. The reference prints
 * that value, except for a name in its boolean attribute set (`disabled`).
 */
export const fixture = createFixture({
  id: 'bare-attribute-value',
  description: 'An attribute written without a value renders the value `true`, unless it is a boolean attribute',
  source: `
export function BareAttributeValue() {
  return (
    <div>
      <script type>f(1)</script>
      <script type>f(1) // done</script>
      <p title data-x aria-hidden>text</p>
      <button disabled draggable>go</button>
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test">
      <script type="true">f(1)</script>
      <script type="true">f(1) // done</script>
      <p aria-hidden="true" data-x="true" title="true">text</p>
      <button disabled draggable="true">go</button>
    </div>
  `,
})
