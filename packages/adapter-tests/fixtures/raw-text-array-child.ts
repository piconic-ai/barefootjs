import { createFixture } from '../src/types'

/** An array as the text of a `<style>`: its items one after another, as in any other child position. */
export const fixture = createFixture({
  id: 'raw-text-array-child',
  description: 'An array inside a <style> prints its items one after another',
  source: `
'use client'
export function RawTextArrayChild({ rules }: { rules: string[] }) {
  return <div><style>{rules}</style></div>
}
`,
  props: { rules: ['a > b { color: red }', 'i { color: blue }'] },
  expectedHtml: `
    <div bf-s="test"><style bf="s1">a> b { color: red }i { color: blue }</style></div>
  `,
})
