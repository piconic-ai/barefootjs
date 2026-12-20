import { expect, test } from 'bun:test'
import { renderCsrComponent } from '../csr-render'

test('CSR template spreads use SVG XML and presentation attribute names', async () => {
  const source = `
export function Icon({ width }: { width?: number }) {
  const size = width ? { width } : {}
  return <svg {...size} viewBox="0 0 24 24" preserveAspectRatio="xMidYMid meet"
    strokeWidth={2} fillRule="evenodd" clipPath="url(#clip)" strokeLinecap="round">
    <path d="M0 0L24 24" />
  </svg>
}
`
  const html = await renderCsrComponent({
    source,
    props: { width: 24 },
  })

  expect(html).toContain('viewBox="0 0 24 24"')
  expect(html).toContain('preserveAspectRatio="xMidYMid meet"')
  expect(html).toContain('stroke-width="2"')
  expect(html).toContain('fill-rule="evenodd"')
  expect(html).toContain('clip-path="url(#clip)"')
  expect(html).toContain('stroke-linecap="round"')
})
