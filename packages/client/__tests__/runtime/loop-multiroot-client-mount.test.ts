/**
 * A list whose rows are multi-root fragments, mounted on the client.
 *
 * `mapArray` pairs each key with its sibling roots by the per-item
 * `<!--bf-loop-i-->` marker. SSR writes it; the client template did not, so a
 * `render()` adopted every element as a row of its own and removed the rows
 * past the item count (`a, -` instead of `a, -, b, -`).
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import ts from 'typescript'
import { compileJSX } from '../../../jsx/src/compiler'
import { TestAdapter } from '../../../jsx/src/adapters/test-adapter'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/hono-adapter'
import { writeFileSync, mkdtempSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})

const runtimePath = join(__dirname, '../../src/runtime/index.ts')

/** Buttons that add, reorder and remove the items of the list under test. */
const controls = `
      <button className="add" onClick={() => setItems([...items(), 'c'])}>add</button>
      <button className="reverse" onClick={() => setItems([...items()].reverse())}>reverse</button>
      <button className="remove" onClick={() => setItems(items().filter(i => i !== 'b'))}>remove</button>
      <button className="toggle" onClick={() => setShow(!show())}>toggle</button>
      <button className="group" onClick={() => setGroups([...groups(), 'h'])}>group</button>`

function component(name: string, list: string, extra = ''): string {
  return `'use client'
import { createSignal } from '@barefootjs/client'
${extra}
export function ${name}() {
  const [items, setItems] = createSignal(['a', 'b'])
  const [show, setShow] = createSignal(true)
  const [groups, setGroups] = createSignal(['g'])
  return (
    <div>${controls}
      ${list}
    </div>
  )
}`
}

const CASES: Record<string, string> = {
  Unkeyed: component('Unkeyed', `<ul>{items().map(x => <><li>{x}</li><li>-</li></>)}</ul>`),
  Keyed: component('Keyed', `<ul>{items().map(x => <><li key={x}>{x}</li><li>-</li></>)}</ul>`),
  Indexed: component('Indexed', `<ul>{items().map((x, i) => <><li key={x}>{x}</li><li data-i={i}>-</li></>)}</ul>`),
  Preamble: component('Preamble', `<ul>{items().map(x => { const label = x; return <><li key={x}>{label}</li><li>-</li></> })}</ul>`),
  Nested: component('Nested', `<section>{groups().map(g => <ul key={g}>{items().map(x => <><li key={x}>{x}</li><li>-</li></>)}</ul>)}</section>`),
  NestedMultiRoot: component('NestedMultiRoot', `<ul>{groups().map(g => <><li key={g}>{g}</li>{items().map(x => <><li key={x}>{x}</li><li>-</li></>)}</>)}</ul>`),
  Branch: component('Branch', `<section>{show() ? <ul>{items().map(x => <><li key={x}>{x}</li><li>-</li></>)}</ul> : null}</section>`),
  Composite: component(
    'Composite',
    `<ul>{items().map(x => <><Cell key={x} text={x} /><li>-</li></>)}</ul>`,
    `function Cell(props: { text: string }) { return <li>{props.text}</li> }`,
  ),
  Static: component('Static', `<ul>{FIXED.map(x => <><li key={x}>{x}</li><li>-</li></>)}</ul>`, `const FIXED = ['a', 'b']`),
}

/** Point the compiled module's runtime import at the runtime source. */
function relinkRuntime(clientJs: string): string {
  const sf = ts.createSourceFile('client.mjs', clientJs, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const edits = sf.statements.filter(ts.isImportDeclaration).flatMap(stmt => {
    const spec = stmt.moduleSpecifier as ts.StringLiteral
    if (!stmt.importClause) return [{ node: stmt as ts.Node, text: '' }]
    if (spec.text !== '@barefootjs/client/runtime') return []
    return [{ node: spec as ts.Node, text: JSON.stringify(runtimePath) }]
  })
  return edits.reverse().reduce(
    (out, { node, text }) => out.slice(0, node.getStart(sf)) + text + out.slice(node.getEnd()),
    clientJs,
  )
}

const loaded = new Set<string>()
async function load(name: string): Promise<void> {
  if (loaded.has(name)) return
  const result = compileJSX(CASES[name], `${name}.tsx`, { adapter: new TestAdapter() })
  const errors = result.errors.filter(e => e.severity === 'error')
  if (errors.length > 0) throw new Error(errors.map(e => `${e.code}: ${e.message}`).join('\n'))
  const file = join(mkdtempSync(join(tmpdir(), 'bf-multiroot-')), `${name}.mjs`)
  writeFileSync(file, relinkRuntime(result.files.find(f => f.type === 'clientJs')!.content))
  await import(file)
  loaded.add(name)
}

const rows = (name: string) =>
  Array.from(document.querySelectorAll('li'), li => li.textContent).slice(name === 'NestedMultiRoot' ? 1 : 0).join(',')
const click = (selector: string) =>
  document.querySelector(selector)!.dispatchEvent(new window.Event('click', { bubbles: true }))

function exercise(name: string) {
  expect(rows(name)).toBe('a,-,b,-')
  // A static array never changes: the mount is all there is to check.
  if (name === 'Static') return
  click('.add')
  expect(rows(name)).toBe('a,-,b,-,c,-')
  click('.reverse')
  expect(rows(name)).toBe('c,-,b,-,a,-')
  click('.remove')
  expect(rows(name)).toBe('c,-,a,-')
}

describe('multi-root loop rows', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  for (const name of Object.keys(CASES)) {
    test(`${name}: CSR render()`, async () => {
      await load(name)
      const container = document.createElement('div')
      document.body.appendChild(container)
      const { render } = await import(runtimePath)
      render(container, name)
      exercise(name)
    })

    test(`${name}: SSR + hydration`, { timeout: 30_000 }, async () => {
      await load(name)
      document.body.innerHTML = await renderHonoComponent({
        adapter: new HonoAdapter(),
        source: CASES[name],
        props: { __instanceId: `${name}_test` },
      })
      const { rehydrateAll, flushHydration } = await import(runtimePath)
      rehydrateAll()
      flushHydration()
      exercise(name)
    })
  }
  async function mount(name: string) {
    await load(name)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const { render } = await import(runtimePath)
    render(container, name)
  }

  test('a row created after the mount keeps its own inner multi-root rows', async () => {
    await mount('Nested')
    click('.group')
    click('.add')
    expect(rows('Nested')).toBe('a,-,b,-,c,-,a,-,b,-,c,-')
  })

  test('a branch loop mounted again by its conditional', async () => {
    await mount('Branch')
    click('.toggle')
    expect(rows('Branch')).toBe('')
    click('.toggle')
    click('.reverse')
    expect(rows('Branch')).toBe('b,-,a,-')
  })
})
