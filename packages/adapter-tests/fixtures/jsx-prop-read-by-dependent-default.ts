import { createFixture } from '../src/types'

/**
 * A component whose destructure default reads a JSX-valued prop
 * (`{ header, fallback = header }`), called with dynamic JSX for that prop
 * and the defaulted one left out. The default is the JSX the call passes.
 */
export const fixture = createFixture({
  id: 'jsx-prop-read-by-dependent-default',
  description: 'A destructure default reads a JSX-valued prop the call passes as dynamic JSX',
  source: `
function Row({ header, fallback = header }: { header?: any; fallback?: any }) {
  return <p>{fallback}</p>
}

export function JsxPropReadByDependentDefault({ n }: { n: number }) {
  return <div><Row header={<i>{n}</i>} /></div>
}
`,
  props: { n: 3 },
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s2" bf="s1"><!--bf:s0--><i bf="^s1"><!--bf:^s0-->3<!--/--></i><!--/--></p></div>
  `,
})
