import { createFixture } from '../src/types'

/**
 * `jsx-prop-read-by-dependent-default` with the defaulted prop passed too:
 * the default (`fallback = header`) never runs, so the component renders
 * the JSX the call passes for `fallback`, static or reading the caller's
 * data.
 */
export const fixture = createFixture({
  id: 'jsx-prop-dependent-default-overridden',
  description: 'A prop whose destructure default reads a JSX-valued prop is itself passed JSX',
  source: `
function Row({ header, fallback = header }: { header?: any; fallback?: any }) {
  return <p>{fallback}</p>
}

export function JsxPropDependentDefaultOverridden({ n }: { n: number }) {
  return (
    <div>
      <Row header={<i>{n}</i>} fallback={<b>override</b>} />
      <Row header={<i>{n}</i>} fallback={<b>{n}</b>} />
    </div>
  )
}
`,
  props: { n: 3 },
  expectedHtml: `
    <div bf-s="test">
      <p bf-s="test_s2" bf="s1"><!--bf:s0--><b>override</b><!--/--></p>
      <p bf-s="test_s7" bf="s1"><!--bf:s0--><b bf="^s6"><!--bf:^s5-->3<!--/--></b><!--/--></p>
    </div>
  `,
})
