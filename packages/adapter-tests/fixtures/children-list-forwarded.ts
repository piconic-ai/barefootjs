import { createFixture } from '../src/types'

/**
 * A list passed as `children` through two components that each have a list of
 * their own, so three lists share one `<ul>`. Every one is `l0` of its
 * component, and the scope declared around passed children says whose each is
 * (spec/children-scope.md).
 */
export const fixture = createFixture({
  id: 'children-list-forwarded',
  description: 'A list passed as children through two components with lists of their own',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Panel } from './panel'
export function ChildrenListForwarded() {
  const [names, setNames] = createSignal(['one', 'two'])
  return (
    <div>
      <button onClick={() => setNames(['two', 'three'])}>next</button>
      <Panel>{names().map(name => <li key={name}>{name}</li>)}</Panel>
    </div>
  )
}
`,
  components: {
    './panel.tsx': `
'use client'
import { createSignal } from '@barefootjs/client'
import { Items } from './items'
export function Panel(props: { children?: any }) {
  const [heads] = createSignal(['panel'])
  return <section><Items>{heads().map(head => <li key={head}>{head}</li>)}{props.children}</Items></section>
}
`,
    './items.tsx': `
'use client'
import { createSignal } from '@barefootjs/client'
export function Items(props: { children?: any }) {
  const [heads] = createSignal(['items'])
  return <ul>{heads().map(head => <li key={head}>{head}</li>)}{props.children}</ul>
}
`,
  },
  expectedHtml: `
    <div bf-s="test">
      <button bf="s0">next</button>
      <section bf-s="test_s2"><ul bf-s="test_s2_s1" bf="s1"><li data-key="items"><!--bf:s0-->items<!--/--></li><li data-key="panel"><!--bf:^s0-->panel<!--/--></li><li data-key="one"><!--bf:^s1-->one<!--/--></li><li data-key="two"><!--bf:^s1-->two<!--/--></li></ul></section>
    </div>
  `,
})
