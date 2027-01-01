/**
 * `{cond ? props.children : null}` with no wrapper element keeps the children
 * the parent rendered when the client mounts.
 */
import { describe, test, expect } from 'bun:test'
import { renderMountedCsrComponent } from '../csr-render'

const box = (body: string) => `'use client'
export function Box(props: { open: boolean; children?: any }) {
  return <div>${body}</div>
}`

const app = `'use client'
import { Box } from './box'
export function App() {
  return <section><Box open={true}><span>hello</span></Box></section>
}`

describe('CSR mount: conditional children passthrough', () => {
  for (const body of ['{props.open ? props.children : null}', '{props.open && props.children}']) {
    test(body, async () => {
      const html = await renderMountedCsrComponent({ source: app, components: { './box.tsx': box(body) } })
      expect(html).toContain('<!--bf-cond-start:s0--><span>hello</span><!--bf-cond-end:s0-->')
    })
  }
})
