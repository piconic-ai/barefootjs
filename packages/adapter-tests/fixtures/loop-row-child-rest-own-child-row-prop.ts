import { createFixture } from '../src/types'

/**
 * The no-rebuilder twin of `loop-row-child-children-own-child-row-prop`: the
 * row component collects a rest object, which keeps a backend that renders
 * the row from an already-built instance from re-running its constructor
 * for the row, and that constructor is where the nested `<Dot>` gets
 * `label`.
 */
export const fixture = createFixture({
  id: 'loop-row-child-rest-own-child-row-prop',
  description:
    'A loop-row child with forwarded children and a rest object passes a per-row prop to a component in its own template',
  escapes: [{ kind: 'client-directive', fixture: 'loop-row-child-rest-own-child-row-prop-client' }],
  source: `
'use client'

function Dot(props: { tone: string }) {
  return <i data-tone={props.tone} />
}

function Badge({ label, children, ...rest }: { label: string; title?: string; children?: any }) {
  return <em {...rest}><Dot tone={label} />{children}</em>
}

type Item = { id: string; label: string }
export function LoopRowChildRestOwnChildRowProp({ items }: { items: Item[] }) {
  return (
    <div>
      {items.map(item => (
        <Badge key={item.id} label={item.label}>
          <b>{item.label}</b>
        </Badge>
      ))}
    </div>
  )
}
`,
  props: { items: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] },
  expectedHtml: `
    <div bf-s="test" bf="s2">
      <em bf-s="Badge_*" data-key="a">
        <i bf-s="Badge_*_s0" bf="s0" data-tone="A"></i>
        <b><!--bf:^s0-->A<!--/--></b>
      </em>
      <em bf-s="Badge_*" data-key="b">
        <i bf-s="Badge_*_s0" bf="s0" data-tone="B"></i>
        <b><!--bf:^s0-->B<!--/--></b>
      </em>
    </div>
  `,
})
