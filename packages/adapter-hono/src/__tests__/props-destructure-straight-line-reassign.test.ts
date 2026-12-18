import { expect, test } from 'bun:test'
import { renderHonoComponent } from '../test-render'
import { HonoAdapter } from '../adapter/hono-adapter'

const source = `
'use client'
export function C(props: { b?: string }) {
  let { b: local = 'x' } = props
  local = local + '!'
  return <p>{local}</p>
}
`

for (const [props, value] of [[{}, 'x!'], [{ b: 'y' }, 'y!']] as const) {
  test(`#3590 renders ${value} in Hono with props ${JSON.stringify(props)}`, async () => {
    const html = await renderHonoComponent({ adapter: new HonoAdapter(), source, props })
    expect(html).toContain(`<!--bf:s0-->${value}<!--/-->`)
  })
}

test('post-write constants, signal seeds, and memo reads use the final version', async () => {
  const html = await renderHonoComponent({
    adapter: new HonoAdapter(),
    source: `
      'use client'
      import { createMemo, createSignal } from '@barefootjs/client'
      export function C({ b = 'x' }: { b?: string }) {
        b += '!'
        b += '?'
        const later = b
        const [seed] = createSignal(b)
        const memo = createMemo(() => b)
        return <p>{later}/{seed()}/{memo()}</p>
      }
    `,
    props: { b: 'y' },
  })

  expect(html).toContain('<!--bf:s0-->y!?<!--/-->/<!--bf:s1-->y!?<!--/-->/<!--bf:s2-->y!?<!--/-->')
})

test.each([
  ['', 'old'],
  ['b = props.other', 'new'],
  ["b = props.other + '!'", 'new!'],
])('renders declared and versioned props in the same read positions (%s)', async (write, value) => {
  const html = await renderHonoComponent({
    adapter: new HonoAdapter(),
    source: `
      'use client'
      import { createMemo, createSignal } from '@barefootjs/client'
      import { Child } from './child'
      function f(value: unknown) { return value }
      export function C(props: { b: string; other: string }) {
        let { b } = props
        ${write}
        const [seed] = createSignal(b)
        const memo = createMemo(() => b)
        const result = f(b)
        return <div><Child v={b} /><p>{seed()}/{memo()}/{result}/{b}/{\`\${b}!\`}/{b + '!'}</p></div>
      }
    `,
    components: { './child.tsx': 'export function Child({ v }: { v: string }) { return <span>{v}</span> }' },
    props: { b: 'old', other: 'new' },
  })

  expect(html.replace(/<!--.*?-->/g, '')).toMatch(
    new RegExp(`<span[^>]*>${value}</span><p[^>]*>${value}/${value}/${value}/${value}/${value}!/${value}!</p>`),
  )
})
