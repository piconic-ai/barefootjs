import { createFixture } from '../src/types'

/**
 * A JSX-valued prop bound into attributes through the other shapes a value
 * takes: a `??` / `||` / conditional value, a template literal, a
 * concatenation, a prop typed as a string and a forwarded prop. Each
 * attribute holds the markup as escaped text, and element content renders it
 * as markup.
 */
export const fixture = createFixture({
  id: 'received-markup-in-attribute-shapes',
  description: 'A JSX-valued prop renders as escaped text in every attribute shape',
  source: `
import { Shapes, Typed, Outer } from './shapes'
export function Host() {
  return (
    <div>
      <Shapes header={<i title='a "b" c'>hi</i>} on={true} />
      <Typed header={<i title='a "b" c'>hi</i>}><i title='a "b" c'>kid</i></Typed>
      <Outer header={<i title='a "b" c'>hi</i>} />
    </div>
  )
}
`,
  components: {
    './shapes.tsx': `
export function Shapes({ header, on }: { header?: unknown; on?: boolean }) {
  return (
    <p>
      <b title={header}>{header}</b>
      <u title={header ?? 'none'}>t</u>
      <s title={header || 'none'}>t</s>
      <q title={on ? header : undefined}>t</q>
      <a title={\`p \${header}\`}>t</a>
      <em data-x={'p ' + header}>t</em>
    </p>
  )
}
export function Typed({ header, children }: { header?: string; children?: string }) {
  return (
    <p>
      <b title={\`\${header} t\`}>t</b>
      <u title={\`t \${children}\`}>t</u>
      <s title={'t ' + children}>t</s>
    </p>
  )
}
export function Outer({ header }: { header?: unknown }) {
  return <Shapes header={header} />
}
`,
  },
  expectedHtml: `
    <div bf-s="test">
      <p bf-s="test_s0">
        <b bf="s1" title="&lt;i title=&quot;a &amp;quot;b&amp;quot; c&quot;&gt;hi&lt;/i&gt;"><!--bf:s0--><i title="a &quot;b&quot; c">hi</i><!--/--></b>
        <u bf="s2" title="&lt;i title=&quot;a &amp;quot;b&amp;quot; c&quot;&gt;hi&lt;/i&gt;">t</u>
        <s bf="s3" title="&lt;i title=&quot;a &amp;quot;b&amp;quot; c&quot;&gt;hi&lt;/i&gt;">t</s>
        <q bf="s4" title="&lt;i title=&quot;a &amp;quot;b&amp;quot; c&quot;&gt;hi&lt;/i&gt;">t</q>
        <a bf="s5" title="p &lt;i title=&quot;a &amp;quot;b&amp;quot; c&quot;&gt;hi&lt;/i&gt;">t</a>
        <em bf="s6" data-x="p &lt;i title=&quot;a &amp;quot;b&amp;quot; c&quot;&gt;hi&lt;/i&gt;">t</em>
      </p>
      <p bf-s="test_s1">
        <b bf="s0" title="&lt;i title=&quot;a &amp;quot;b&amp;quot; c&quot;&gt;hi&lt;/i&gt; t">t</b>
        <u title="t &lt;i title=&quot;a &amp;quot;b&amp;quot; c&quot;&gt;kid&lt;/i&gt;">t</u>
        <s title="t &lt;i title=&quot;a &amp;quot;b&amp;quot; c&quot;&gt;kid&lt;/i&gt;">t</s>
      </p>
      <p bf-s="test_s2_s0">
        <b bf="s1" title="&lt;i title=&quot;a &amp;quot;b&amp;quot; c&quot;&gt;hi&lt;/i&gt;"><!--bf:s0--><i title="a &quot;b&quot; c">hi</i><!--/--></b>
        <u bf="s2" title="&lt;i title=&quot;a &amp;quot;b&amp;quot; c&quot;&gt;hi&lt;/i&gt;">t</u>
        <s bf="s3" title="&lt;i title=&quot;a &amp;quot;b&amp;quot; c&quot;&gt;hi&lt;/i&gt;">t</s>
        <q bf="s4">t</q>
        <a bf="s5" title="p &lt;i title=&quot;a &amp;quot;b&amp;quot; c&quot;&gt;hi&lt;/i&gt;">t</a>
        <em bf="s6" data-x="p &lt;i title=&quot;a &amp;quot;b&amp;quot; c&quot;&gt;hi&lt;/i&gt;">t</em>
      </p>
    </div>
  `,
})
