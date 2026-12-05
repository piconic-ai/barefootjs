import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'loop-row-child-rest-own-child-row-prop-client',
  description: '/* @client */ twin of loop-row-child-rest-own-child-row-prop — the loop renders in the browser',
  source: `
'use client'

function Dot(props: { tone: string }) {
  return <i data-tone={props.tone} />
}

function Badge({ label, children, ...rest }: { label: string; title?: string; children?: any }) {
  return <em {...rest}><Dot tone={label} />{children}</em>
}

type Item = { id: string; label: string }
export function LoopRowChildRestOwnChildRowPropClient({ items }: { items: Item[] }) {
  return (
    <div>
      {/* @client */ items.map(item => (
        <Badge key={item.id} label={item.label}>
          <b>{item.label}</b>
        </Badge>
      ))}
    </div>
  )
}
`,
  props: { items: [] },
  expectedHtml: `
    <div bf-s="test" bf="s2"></div>
  `,
})
