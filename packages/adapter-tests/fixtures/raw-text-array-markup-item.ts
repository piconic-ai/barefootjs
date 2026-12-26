import { createFixture } from '../src/types'

/**
 * An array in the text of a `<style>` that holds nested children: the string
 * beside them prints as written, as it does without them.
 */
export const fixture = createFixture({
  id: 'raw-text-array-markup-item',
  description: 'A string beside markup in the text of a <style> prints as written',
  source: `
'use client'
import { Sheet } from './sheet'
export function RawTextArrayMarkupItem() {
  return <Sheet><b>x</b></Sheet>
}
`,
  components: {
    './sheet.tsx': `
'use client'
export function Sheet({ children }: { children?: any }) {
  return <div><style>{[children, 'c > d {}']}</style></div>
}
`,
  },
  expectedHtml: `
    <div bf-s="test_s0"><style>\\3c b>x\\3c /b>c> d {}</style></div>
  `,
})
