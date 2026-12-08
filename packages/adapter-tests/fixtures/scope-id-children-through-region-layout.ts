import { createFixture } from '../src/types'

/**
 * A client child written as the children of a component that places them in
 * a `<Region>`: `<Layout><Note /></Layout>`, where `Layout` renders
 * `<Region id="main">{children}</Region>`. The call is written in `Shell`
 * (the document unit); it lands in the region, so it is an independent root
 * (spec/scope-ids.md "Ownership across units"): a root marker and a payload
 * of its own, no host link. Only the callee's own source shows where its
 * `children` land (`IRMetadata.scopeUnits.slots`). `expectedHtml` is compared
 * with `bf-h`, `bf-m`, `bf-r` and `bf-p` erased, so `exposure` carries the
 * contract.
 */
export const fixture = createFixture({
  id: 'scope-id-children-through-region-layout',
  description: 'A client child passed as children to a component that places them in a region is an independent root',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Layout } from './layout'
import { Note } from './note'
export function Shell() {
  const [open, setOpen] = createSignal(false)
  return (
    <div data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      <Layout>
        <Note label="Ada" />
      </Layout>
    </div>
  )
}
`,
  components: {
    './layout.tsx': `
import { Region } from '@barefootjs/client'
export function Layout({ children }: { children?: any }) {
  return (
    <section>
      <Region id="main">{children}</Region>
    </section>
  )
}
`,
    './note.tsx': `
'use client'
import { createSignal } from '@barefootjs/client'
export function Note({ label }: { label: string }) {
  const [n, setN] = createSignal(0)
  return <button onClick={() => setN(v => v + 1)}>{label}{n()}</button>
}
`,
  },
  componentName: 'Shell',
  exposure: {
    roots: [
      { scope: 'test' },
      { scope: 'Note_*', props: { label: 'Ada' } },
    ],
    absent: [],
    hosted: [{ scope: 'test_s1', host: 'test', mount: 's1' }],
  },
  expectedHtml: `
    <div bf-s="test" bf="s2" data-open="n"><section bf-s="test_s1"><div bf-region="main"><button bf-s="Note_*" bf="s2"><!--bf:s0-->Ada<!--/--><!--bf:s1-->0<!--/--></button></div></section></div>
  `,
})
