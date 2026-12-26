import { createFixture } from '../src/types'

/**
 * Each value of a template literal that also holds a ternary or a `Record`
 * lookup prints as the same literal without the branch does: a field a loop
 * row leaves out, a boolean, a const holding a template literal (inlined, and
 * inside a loop over a static array), a nested literal, and a value passed on
 * as a child component's prop.
 */
export const fixture = createFixture({
  id: 'attr-branch-value-text',
  description: 'Every value beside a ternary or lookup in a template-literal attribute is converted as JavaScript does',
  source: `
'use client'
const BASE: Record<'docs' | 'blog', string> = { docs: 'd-', blog: 'b-' }
function Label({ text }: { text: string }) {
  return <b title={text}>label</b>
}
export function AttrBranchValueText({ on, kind, flag, d, rows }: {
  on: boolean
  kind: 'docs' | 'blog'
  flag: boolean
  d?: string
  rows: { id: string; n: number; note?: string }[]
}) {
  const suffix = \`\${2}x\`
  const items = [{ label: 'a' }, { label: 'b' }]
  return (
    <div>
      <p title={\`\${on ? 'a' : 'b'}\${flag}\`}>boolean</p>
      <p title={\`\${BASE[kind]}\${d}-\${suffix}\`}>lookup</p>
      <p title={\`\${on ? 'a' : 'b'}\${\`-\${d}-\`}\`}>nested</p>
      <Label text={\`\${on ? 'a' : 'b'}\${d}\`} />
      <ul>
        {rows.map(row => <li key={row.id} title={\`\${on ? 'a' : 'b'}\${row.n}-\${row.note}\`}>row</li>)}
      </ul>
      <ol>
        {items.map(item => <li key={item.label} title={\`\${on ? 'a' : 'b'}\${item.label}-\${d}-\${suffix}\`}>item</li>)}
      </ol>
    </div>
  )
}
`,
  props: { on: true, kind: 'docs', flag: true, rows: [{ id: 'r', n: 1234567890 }, { id: 's', n: 0, note: 'S' }] },
  expectedHtml: `
    <div bf-s="test">
      <p bf="s0" title="atrue">boolean</p>
      <p bf="s1" title="d-undefined-2x">lookup</p>
      <p bf="s2" title="a-undefined-">nested</p>
      <b bf-s="test_s3" bf="s0" title="aundefined">label</b>
      <ul bf="s5">
        <li bf="s4" data-key="r" title="a1234567890-undefined">row</li>
        <li bf="s4" data-key="s" title="a0-S">row</li>
      </ul>
      <ol bf="s7">
        <li bf="s6" data-key="a" title="aa-undefined-2x">item</li>
        <li bf="s6" data-key="b" title="ab-undefined-2x">item</li>
      </ol>
    </div>
  `,
  dataPoints: [{ name: 'other-arm', props: { on: false, kind: 'blog', flag: false, d: 'v', rows: [] } }],
})
