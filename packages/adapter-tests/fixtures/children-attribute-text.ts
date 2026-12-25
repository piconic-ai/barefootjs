import { createFixture } from '../src/types'

/**
 * A string or number passed as the `children` attribute renders as text,
 * however the callee types and reads its `children` and however the value
 * reaches them: written on the call, or forwarded by a wrapper as an
 * attribute, as JSX children or in a spread.
 * Children written as JSX render as markup in the same callees.
 */
export const fixture = createFixture({
  id: 'children-attribute-text',
  description: 'A string passed as the children attribute renders as text, beside JSX children that render as markup',
  source: `
import { Text, Any, Kids, Orelse, Forward, Nest, Spread, Rows } from './box'
export function ChildrenAttributeText({ s }: { s: string }) {
  return (
    <div>
      <Text children={s} />
      <Any children={s} />
      <Any children={1.5} />
      <Kids children={s} />
      <Orelse children={s} />
      <Forward children={s} />
      <Nest children={s} />
      <Spread children={s} />
      <Rows children={s} />
      <Any><i>{s}</i></Any>
      <Kids>{s}</Kids>
      <Orelse><i>{s}</i></Orelse>
      <Nest><><i>1</i>{s}</></Nest>
      <Rows><i>{s}</i></Rows>
    </div>
  )
}
`,
  components: {
    './box.tsx': `
import type { ReactNode } from 'react'
export function Text(props: { children: string }) {
  return <p>{props.children}</p>
}
export function Any(props: { children?: any }) {
  return <p>{props.children}</p>
}
export function Kids({ children: kids }: { children?: ReactNode }) {
  return <p>{kids}</p>
}
export function Orelse(props: { children?: any }) {
  return <p>{props.children ?? 'none'}|{props.children || 'none'}</p>
}
export function Forward(props: { children?: any }) {
  return <Any children={props.children} />
}
export function Nest(props: { children?: any }) {
  return <Any>{props.children}</Any>
}
export function Spread(props: { children?: any }) {
  return <Any {...props} />
}
export function Rows(props: { children?: any }) {
  return <ul>{['a', 'b'].map(k => <li key={k}>{props.children}</li>)}</ul>
}
`,
  },
  props: { s: '<b>x</b> & "y"' },
  expectedHtml: `
    <div bf-s="test">
      <p bf-s="test_s0">&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;</p>
      <p bf-s="test_s1">&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;</p>
      <p bf-s="test_s2">1.5</p>
      <p bf-s="test_s3">&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;</p>
      <p bf-s="test_s4">&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;|&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;</p>
      <p bf-s="test_s5_s0">&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;</p>
      <p bf-s="test_s6_s0">&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;</p>
      <p bf-s="test_s7_s0">&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;</p>
      <ul bf-s="test_s8" bf="s0">
        <li data-key="a">&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;</li>
        <li data-key="b">&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;</li>
      </ul>
      <p bf-s="test_s11"><i bf="^s10"><!--bf:^s9-->&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;<!--/--></i></p>
      <p bf-s="test_s13"><!--bf:^s12-->&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;<!--/--></p>
      <p bf-s="test_s16">
        <i bf="^s15"><!--bf:^s14-->&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;<!--/--></i>|<i bf="^s15"><!--bf:^s14-->&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;<!--/--></i>
      </p>
      <p bf-s="test_s18_s0"><i>1</i><!--bf:^s17-->&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;<!--/--></p>
      <ul bf-s="test_s21" bf="s0">
        <li data-key="a"><i bf="^s20"><!--bf:^s19-->&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;<!--/--></i></li>
        <li data-key="b"><i bf="^s20"><!--bf:^s19-->&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;<!--/--></i></li>
      </ul>
    </div>
  `,
})
