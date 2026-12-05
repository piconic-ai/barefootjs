import { createFixture } from '../src/types'

/**
 * A row component whose destructure default reads another of its props
 * (`{ n, second = n }`), with `n` set per row and `second` left out. The
 * default is computed from the row's own `n`: where the component renders
 * it itself, where it hands it to a component in its own template next to
 * `n`, and where it hands on only the defaulted value. A `second` the row
 * passes replaces the default, an `undefined` one does not, and a row
 * component that also collects a rest object takes a passed `second` as it
 * is.
 */
export const fixture = createFixture({
  id: 'loop-row-child-dependent-default-row-prop',
  description:
    'A row component defaults one prop to another prop that is set per row, renders it and passes it to a component in its own template',
  source: `
'use client'

function Leaf({ n, second }: { n: number; second: number }) {
  return <span>{n}/{second}</span>
}

function Plain({ n, second = n }: { n: number; second?: number }) {
  return <p>{n}/{second}</p>
}

function Both({ n, second = n, children }: { n: number; second?: number; children?: any }) {
  return <li>{children}<Leaf n={n} second={second} /></li>
}

function Bag({ n, second = n, ...rest }: { n: number; second?: number; [key: string]: unknown }) {
  return <p {...rest}>{n}/{second}</p>
}

function Only({ n, second = n }: { n: number; second?: number }) {
  return <p><Leaf n={0} second={second} /></p>
}

type Item = { id: string; n: number }
export function LoopRowChildDependentDefaultRowProp({ items }: { items: Item[] }) {
  return (
    <section>
      <div class="plain">
        {items.map(o => (
          <div key={o.id}><Plain n={o.n} /></div>
        ))}
      </div>
      <ul class="both">
        {items.map(o => (
          <Both key={o.id} n={o.n}>
            <b>{o.id}</b>
          </Both>
        ))}
      </ul>
      <div class="only">
        {items.map(o => (
          <div key={o.id}><Only n={o.n} /></div>
        ))}
      </div>
      <div class="passed">
        {items.map(o => (
          <div key={o.id}><Plain n={o.n} second={o.n * 10} /><Only n={o.n} second={9} /></div>
        ))}
      </div>
      <div class="undefined">
        {items.map(o => (
          <div key={o.id}><Plain n={o.n} second={undefined} /></div>
        ))}
      </div>
      <div class="bag">
        {items.map(o => (
          <div key={o.id}><Bag n={o.n} second={9} /></div>
        ))}
      </div>
    </section>
  )
}
`,
  props: {
    items: [{ id: 'a', n: 3 }, { id: 'b', n: 5 }],
  },
  expectedHtml: `
    <section bf-s="test">
      <div bf="s1" class="plain">
        <div data-key="a"><p bf-s="test_s0" bf="s2"><!--bf:s0-->3<!--/-->/<!--bf:s1-->3<!--/--></p></div>
        <div data-key="b"><p bf-s="test_s0" bf="s2"><!--bf:s0-->5<!--/-->/<!--bf:s1-->5<!--/--></p></div>
      </div>
      <ul bf="s4" class="both">
        <li bf-s="Both_*" data-key="a">
          <b><!--bf:^s2-->a<!--/--></b>
          <span bf-s="Both_*_s0" bf="s2"><!--bf:s0-->3<!--/-->/<!--bf:s1-->3<!--/--></span>
        </li>
        <li bf-s="Both_*" data-key="b">
          <b><!--bf:^s2-->b<!--/--></b>
          <span bf-s="Both_*_s0" bf="s2"><!--bf:s0-->5<!--/-->/<!--bf:s1-->5<!--/--></span>
        </li>
      </ul>
      <div bf="s6" class="only">
        <div data-key="a"><p bf-s="test_s5"><span bf-s="test_s5_s0" bf="s2"><!--bf:s0-->0<!--/-->/<!--bf:s1-->3<!--/--></span></p></div>
        <div data-key="b"><p bf-s="test_s5"><span bf-s="test_s5_s0" bf="s2"><!--bf:s0-->0<!--/-->/<!--bf:s1-->5<!--/--></span></p></div>
      </div>
      <div bf="s9" class="passed">
        <div data-key="a">
          <p bf-s="test_s7" bf="s2"><!--bf:s0-->3<!--/-->/<!--bf:s1-->30<!--/--></p>
          <p bf-s="test_s8"><span bf-s="test_s8_s0" bf="s2"><!--bf:s0-->0<!--/-->/<!--bf:s1-->9<!--/--></span></p>
        </div>
        <div data-key="b">
          <p bf-s="test_s7" bf="s2"><!--bf:s0-->5<!--/-->/<!--bf:s1-->50<!--/--></p>
          <p bf-s="test_s8"><span bf-s="test_s8_s0" bf="s2"><!--bf:s0-->0<!--/-->/<!--bf:s1-->9<!--/--></span></p>
        </div>
      </div>
      <div bf="s11" class="undefined">
        <div data-key="a"><p bf-s="test_s10" bf="s2"><!--bf:s0-->3<!--/-->/<!--bf:s1-->3<!--/--></p></div>
        <div data-key="b"><p bf-s="test_s10" bf="s2"><!--bf:s0-->5<!--/-->/<!--bf:s1-->5<!--/--></p></div>
      </div>
      <div bf="s13" class="bag">
        <div data-key="a"><p bf-s="test_s12" bf="s2"><!--bf:s0-->3<!--/-->/<!--bf:s1-->9<!--/--></p></div>
        <div data-key="b"><p bf-s="test_s12" bf="s2"><!--bf:s0-->5<!--/-->/<!--bf:s1-->9<!--/--></p></div>
      </div>
    </section>
  `,
})
