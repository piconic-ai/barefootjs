import { createFixture } from '../src/types'

/** A template literal as the value of a ternary that otherwise omits the attribute. */
export const fixture = createFixture({
  id: 'attr-template-literal-omitted-by-ternary',
  description: 'A template literal in a ternary whose other arm is `undefined` or `null` renders, and the attribute is omitted on that arm',
  source: `
'use client'
export function AttrTemplateLiteralOmittedByTernary({ a, n, on }: { a: string; n: number; on: boolean }) {
  return (
    <div>
      <a href={on ? \`/p/\${a}?n=\${n}\` : undefined}>url</a>
      <a href={on ? \`\${a}\` : undefined}>value alone</a>
      <p title={on ? \`"\${a}" & \${on ? 'on' : 'off'}\` : null}>quoted</p>
      <p class={on ? \`c-\${a}\` : undefined}>class</p>
      <p data-src={on ? \`/d/\${a}\` : undefined}>data</p>
    </div>
  )
}
`,
  props: { a: 'x', n: 2, on: true },
  expectedHtml: `
    <div bf-s="test">
      <a bf="s0" href="/p/x?n=2">url</a>
      <a bf="s1" href="x">value alone</a>
      <p bf="s2" title="&quot;x&quot; &amp; on">quoted</p>
      <p bf="s3" class="c-x">class</p>
      <p bf="s4" data-src="/d/x">data</p>
    </div>
  `,
  dataPoints: [{ name: 'omitted', props: { a: 'x', n: 2, on: false } }],
})
