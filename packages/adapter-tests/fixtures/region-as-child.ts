import { createFixture } from '../src/types'

// `<Region asChild>` puts the `bf-region` marker on its single element child
// instead of a wrapper `<div>` (the Slot pattern), and an explicit literal
// `id` is used as the region id. The inner region shows both together; the
// outer one keeps the derived `<file scope>:<index>` id (`e6a68a47` is
// `computeFileScope('component.tsx')`), and its index is 0 because it is the
// first region in the file. See `region-boundary` for the wrapper form.
export const fixture = createFixture({
  id: 'region-as-child',
  description: '<Region asChild> marks its element child; an explicit id is used',
  source: `
import { Region } from '@barefootjs/client'
export function Layout() {
  return (
    <div>
      <Region asChild>
        <aside className="nav">
          <span>Nav</span>
        </aside>
      </Region>
      <Region id="content" asChild>
        <main>
          <span>Page</span>
        </main>
      </Region>
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test">
      <aside bf-region="e6a68a47:0" class="nav"><span>Nav</span></aside>
      <main bf-region="content"><span>Page</span></main>
    </div>
  `,
})
