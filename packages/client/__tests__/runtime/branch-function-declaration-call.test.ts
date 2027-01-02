/**
 * A call of a `function` declaration standing bare as one side of a
 * condition follows the signals and props the function reads (#4373).
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { compileJSX } from '../../../jsx/src/compiler'
import { TestAdapter } from '../../../jsx/src/adapters/test-adapter'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/hono-adapter'
import { writeFileSync, mkdtempSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { useRuntimeSource } from './use-runtime-source'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})

const runtimePath = join(__dirname, '../../src/runtime/index.ts')

const SHAPES: Record<string, string> = {
  'ternary with an element': `<p>{n() < 0 ? <b>none</b> : say()}</p>`,
  'ternary with a string': `<p>{n() < 0 ? 'none' : say()}</p>`,
  'true arm': `<p>{n() >= 0 ? say() : 'none'}</p>`,
  and: `<p>{n() >= 0 && say()}</p>`,
  nullish: `<p>{props.missing ?? say()}</p>`,
  'list rows': `<ul>{['x'].map((k, i) => <li key={k}>{n() < 0 ? 'none' : say()}</li>)}</ul>`,
  'list rows with an argument': `<ul>{['x'].map((k, i) => <li key={k}>{n() < 0 ? 'none' : say(i)}</li>)}</ul>`,
}
const BODIES: Record<string, string> = {
  'function declaration': 'function say(_?: number) { return `count ${n()}` }',
  'through another function': 'function inner() { return `count ${n()}` }\n function say(_?: number) { return inner() }',
  'through an arrow const': 'function inner() { return `count ${n()}` }\n const say = (_?: number) => inner()',
}

// Each case gets its own component name: the runtime registry is global.
let seq = 0
async function load(jsx: string, body: string) {
  const name = `Say${++seq}`
  const src = `'use client'
import { createSignal } from '@barefootjs/client'

export function ${name}(props: { missing?: string }) {
  const [n, setN] = createSignal(0)
  ;(globalThis as any).__setN = setN
  ${body}
  return ${jsx}
}`
  const result = compileJSX(src, `${name}.tsx`, { adapter: new TestAdapter() })
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  const js = useRuntimeSource(result.files.find(f => f.type === 'clientJs')!.content)
  const file = join(mkdtempSync(join(tmpdir(), 'bf-branch-call-')), `${name}.mjs`)
  writeFileSync(file, js)
  await import(file)
  return { src, name }
}

const text = () => document.body.textContent

function exercise() {
  expect(text()).toBe('count 0')
  ;(globalThis as any).__setN(1)
  expect(text()).toBe('count 1')
}

describe('a call of a function declaration as one side of a condition', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  for (const [shape, jsx] of Object.entries(SHAPES)) {
    for (const [bodyName, body] of Object.entries(BODIES)) {
      test(`hydration: ${shape}, ${bodyName}`, async () => {
        const { src, name } = await load(jsx, body)
        document.body.innerHTML = await renderHonoComponent({
          adapter: new HonoAdapter(),
          source: src,
          componentName: name,
          props: { __instanceId: `${name}_test` },
        })
        const { rehydrateAll, flushHydration } = await import(runtimePath)
        rehydrateAll()
        flushHydration()
        exercise()
      })

      test(`client mount: ${shape}, ${bodyName}`, async () => {
        const { name } = await load(jsx, body)
        const { render } = await import(runtimePath)
        render(document.body, name, {})
        exercise()
      })
    }
  }
})
