import { createFixture } from '../src/types'

/**
 * `loop-row-child-children-own-child-row-prop` where the component the row
 * child hands its per-row prop to places an element at the portal outlet
 * (the `ref`-callback `createPortal` pattern) and seeds a signal from the
 * prop. A backend that builds the row child again for each row has to keep
 * the nested component collecting into the page's portal outlet: every
 * row's portaled element renders there, with that row's value.
 */
export const fixture = createFixture({
  id: 'loop-row-child-own-child-row-prop-portal',
  description:
    'A loop-row child passes a per-row prop to a component in its own template that portals an element showing it',
  source: `
'use client'
import { createPortal, createSignal } from '@barefootjs/client'

function Tip(props: { text: string }) {
  const [shown] = createSignal(props.text)
  const mount = (el: HTMLElement) => {
    if (el.parentNode !== document.body) createPortal(el, document.body, { ownerScope: el.closest('[bf-s]') ?? undefined })
  }
  return <span><i class="tip" ref={mount}>{shown()}</i></span>
}

function Row({ label, children }: { label: string; children?: any }) {
  return <li>{children}<Tip text={label} /></li>
}

type Item = { id: string; label: string }
export function LoopRowChildOwnChildRowPropPortal({ items }: { items: Item[] }) {
  return (
    <ul>
      {items.map(item => (
        <Row key={item.id} label={item.label}>
          <b>{item.id}</b>
        </Row>
      ))}
    </ul>
  )
}
`,
  props: { items: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] },
  expectedHtml: `
    <ul bf-s="test" bf="s2">
      <li bf-s="Row_*" data-key="a">
        <b><!--bf:^s0-->a<!--/--></b>
        <span bf-s="Row_*_s0"></span>
      </li>
      <li bf-s="Row_*" data-key="b">
        <b><!--bf:^s0-->b<!--/--></b>
        <span bf-s="Row_*_s0"></span>
      </li>
    </ul>
    <i bf-po="Row_*_s0" bf="s1" class="tip"><!--bf:s0-->A<!--/--></i>
    <i bf-po="Row_*_s0" bf="s1" class="tip"><!--bf:s0-->B<!--/--></i>
  `,
})
