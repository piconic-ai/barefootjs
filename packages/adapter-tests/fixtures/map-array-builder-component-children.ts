import { createFixture } from '../src/types'

/**
 * Elements a `.map()` preamble builds, passed on as a component's children
 * (`<Box>{cells}</Box>`). The component renders them as markup, as the row
 * itself does for `{cells}` (`map-array-builder-body`).
 *
 * The client renders them as text in the rows of its first mount
 * (`CSR_SKIP_FIXTURES`), and as markup in a row it adds later
 * (`packages/client/__tests__/runtime/children-attribute-text.test.ts`).
 */
export const fixture = createFixture({
  id: 'map-array-builder-component-children',
  description: 'Elements built in a .map() preamble render as markup when the row passes them as component children',
  source: `
'use client'
function Box(props: { children?: any }) {
  return <p>{props.children}</p>
}
export function CellList({ rows }: { rows: { id: string; cells: string[] }[] }) {
  return (
    <ul>
      {rows.map((r) => {
        const cells = []
        for (const c of r.cells) cells.push(<i>{c}</i>)
        return <li key={r.id}><Box>{cells}</Box></li>
      })}
    </ul>
  )
}
`,
  props: { rows: [{ id: '1', cells: ['a', 'b'] }, { id: '2', cells: ['<c>'] }] },
  expectedHtml: `
    <ul bf-s="test" bf="s1">
      <li data-key="1"><p bf-s="test_s0"><i>a</i><i>b</i></p></li>
      <li data-key="2"><p bf-s="test_s0"><i>&lt;c&gt;</i></p></li>
    </ul>
  `,
  escapes: [{ kind: 'client-directive', fixture: 'map-array-builder-body-client' }],
})
