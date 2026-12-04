import { createFixture } from '../src/types'

/**
 * A row preamble that builds JSX cells in a loop bounded by a module const
 * (`for (let i = 0; i < COLS.n; i++) cells.push(<td>c</td>)`). The
 * cells are static: a cell's own expression child is a separate case.
 */
export const fixture = createFixture({
  id: 'loop-row-preamble-builder-module-const',
  description: 'A loop row preamble building cells bounded by a module const renders every cell in the client template',
  source: `
'use client'
const COLS = { n: 2 }
export function LoopRowPreambleBuilderModuleConst({ rows }: { rows: string[] }) {
  return (
    <table>
      <tbody>
        {rows.map((r) => {
          const cells = []
          for (let i = 0; i < COLS.n; i++) cells.push(<td>c</td>)
          return <tr key={r}>{cells}</tr>
        })}
      </tbody>
    </table>
  )
}
`,
  escapes: [{ kind: 'client-directive', fixture: 'loop-row-preamble-builder-module-const-client' }],
  props: { rows: ['a', 'b'] },
  expectedHtml: `
    <table bf-s="test"><tbody bf="s1"><tr data-key="a"><!--bf:s0--><td>c</td><td>c</td><!--/--></tr><tr data-key="b"><!--bf:s0--><td>c</td><td>c</td><!--/--></tr></tbody></table>
  `,
})
