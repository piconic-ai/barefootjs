import { createFixture } from '../src/types'

/**
 * The other side of the ownership rule: a client child whose host is in the
 * same unit keeps its host link, takes the host's props by function, and is
 * no root (spec/scope-ids.md "Ownership across units"). `Panel` is written in
 * a `<Region>` and is an independent root there, but `Like` is in the same
 * region as `Panel`, so it still hangs off `Panel` and may receive its
 * handler. `exposure.hosted` pins the link; `normalizeHTML` erases it.
 */
export const fixture = createFixture({
  id: 'unit-same-unit-child-keeps-host-link',
  description: 'A client child in the same unit as its host keeps bf-h / bf-m and is no root',
  source: `
'use client'
import { createSignal, Region } from '@barefootjs/client'
import { Like } from './like'
function Panel() {
  const [n, setN] = createSignal(0)
  return <div data-n={n()}><Like onLike={() => setN(v => v + 1)} /></div>
}
export function Shell() {
  return (
    <div>
      <Region id="main">
        <Panel />
      </Region>
    </div>
  )
}
`,
  components: {
    './like.tsx': `
'use client'
export function Like({ onLike }: { onLike: () => void }) {
  return <button onClick={onLike}>like</button>
}
`,
  },
  componentName: 'Shell',
  exposure: {
    roots: [{ scope: 'test' }, { scope: 'Panel_*' }],
    absent: [],
    hosted: [{ scope: 'Panel_*_s0', host: 'Panel_*', mount: 's0' }],
  },
  expectedHtml: `
    <div bf-s="test"><div bf-region="main"><div bf-s="Panel_*" bf="s1" data-n="0"><button bf-s="Panel_*_s0" bf="s0">like</button></div></div></div>
  `,
})
