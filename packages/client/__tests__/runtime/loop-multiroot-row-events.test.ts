/**
 * Events in a list whose rows are multi-root fragments.
 *
 * The delegated listener has to find the row from whichever root the event
 * came from: only the first root carries `data-key`, and a row's position is
 * not its element's position. A row's roots follow its `<!--bf-loop-i-->`
 * marker. Every button must pick its own row.
 *
 * Buttons are matched by their place in the DOM, not by their label.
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

/** A second root holding a button that picks `value`. */
const pick = (value: string) =>
  `<li><button className="pick" onClick={() => setPicked(String(${value}))}>{${value}}</button></li>`
/** A keyed two-root row, the button in the second root. */
const keyedRow = `<><li key={x}>{x}</li>${pick('x')}</>`

function component(name: string, list: string, extra = '', body = ''): string {
  return `'use client'
import { createSignal } from '@barefootjs/client'
${extra}
export function ${name}() {
  const [items, setItems] = createSignal(['a', 'b'])
  const [picked, setPicked] = createSignal('')
  ${body}
  return (
    <div>
      <button className="add" onClick={() => setItems([...items(), 'c'])}>add</button>
      <button className="reverse" onClick={() => setItems([...items()].reverse())}>reverse</button>
      <button className="remove" onClick={() => setItems(items().filter(i => i !== 'b'))}>remove</button>
      <output>{picked()}</output>
      ${list}
    </div>
  )
}`
}

const FIXED = `const FIXED = ['a', 'b']`

const CASES: Record<string, string> = {
  Keyed: component('Keyed', `<ul>{items().map(x => ${keyedRow})}</ul>`),
  Unkeyed: component('Unkeyed', `<ul>{items().map(x => <><li>{x}</li>${pick('x')}</>)}</ul>`),
  UnkeyedDivs: component('UnkeyedDivs', `<section>{items().map(x => <><h2>{x}</h2><p><button className="pick" onClick={() => setPicked(x)}>{x}</button></p></>)}</section>`),
  Indexed: component('Indexed', `<ul>{items().map((x, i) => <><li>{x}</li>${pick("x + ':' + i")}</>)}</ul>`),
  KeyedIndexed: component('KeyedIndexed', `<ul>{items().map((x, i) => <><li key={x}>{x}</li>${pick("x + ':' + i")}</>)}</ul>`),
  IndexKey: component('IndexKey', `<ul>{items().map((x, i) => <><li key={i}>{x}</li>${pick('x')}</>)}</ul>`),
  ThreeRoots: component('ThreeRoots', `<ul>{items().map(x => <><li key={x}>{x}</li><li>-</li>${pick('x')}</>)}</ul>`),
  Preamble: component('Preamble', `<ul>{items().map(x => { const label = x + '!'; return <><li key={x}>{x}</li>${pick('label')}</> })}</ul>`),
  Siblings: component('Siblings', `<ul><li>head</li>{items().map(x => <><li>{'1' + x}</li>${pick("'1' + x")}</>)}{items().map(x => <><li>{'2' + x}</li>${pick("'2' + x")}</>)}<li>foot</li></ul>`),
  Branch: component('Branch', `<section>{show() ? <ul>{items().map(x => ${keyedRow})}</ul> : null}</section>`, '', `const [show] = createSignal(true)`),
  BranchUnkeyed: component('BranchUnkeyed', `<section>{show() ? <ul>{items().map(x => <><li>{x}</li>${pick('x')}</>)}</ul> : null}</section>`, '', `const [show] = createSignal(true)`),
  Nested: component('Nested', `<section>{outer().map(g => <ul key={g}>{items().map(x => <><li key={x}>{x}</li>${pick('g + x')}</>)}</ul>)}</section>`, '', `const [outer] = createSignal(['g', 'h'])`),
  // The enclosing row's key equals one of the inner keys: the inner row must win.
  Enclosed: component('Enclosed', `<div data-key="b"><ul>{items().map(x => ${keyedRow})}</ul></div>`),
  StaticNestedMultiRoot: component('StaticNestedMultiRoot', `<ul>{['g', 'h'].map(g => <><li key={g}>{g}</li>{items().map(x => <><li key={x}>{x}</li>${pick('g + x')}</>)}${pick('g')}</>)}</ul>`),
  Static: component('Static', `<ul>{FIXED.map(x => ${keyedRow})}</ul>`, FIXED),
  StaticOffset: component('StaticOffset', `<ul><li>head</li>{FIXED.map((x, i) => <><li>{x}</li>${pick("x + ':' + i")}</>)}</ul>`, FIXED),
  // A row with a child component binds its listeners per row, not by delegation.
  Filtered: component('Filtered', `<ul>{items().filter(x => x !== '').map(x => ${keyedRow})}</ul>`),
  // A row added later that renders one root only still has to start its own range.
  ShortRow: component('ShortRow', `<ul>{items().map(x => <><li key={x}><button className="pick" onClick={() => setPicked(x)}>{x}</button></li>{x === 'c' ? null : <li>-</li>}</>)}</ul>`),
  FirstRootUnkeyed: component('FirstRootUnkeyed', `<ul>{items().map(x => <><li><button className="pick" onClick={() => setPicked(x)}>{x}</button></li><li>-</li></>)}</ul>`),
  FirstRootKeyed: component('FirstRootKeyed', `<ul>{items().map(x => <><li key={x}><button className="pick" onClick={() => setPicked(x)}>{x}</button></li><li>-</li></>)}</ul>`),
  FirstRootStatic: component('FirstRootStatic', `<ul>{FIXED.map(x => <><li><button className="pick" onClick={() => setPicked(x)}>{x}</button></li><li>-</li></>)}</ul>`, FIXED),
  BareUnkeyed: component('BareUnkeyed', `<ul>{items().map(x => <><li><button className="pick" onClick={() => setPicked(x)}>{x}</button></li>{x === 'c' ? <li>-</li> : null}</>)}</ul>`),
  BareKeyed: component('BareKeyed', `<ul>{items().map(x => <><li key={x}><button className="pick" onClick={() => setPicked(x)}>{x}</button></li>{x === 'c' ? <li>-</li> : null}</>)}</ul>`),
  BareIndexKeyed: component('BareIndexKeyed', `<ul>{items().map((x, i) => <><li key={i}><button className="pick" onClick={() => setPicked(x)}>{x}</button></li>{x === 'c' ? <li>-</li> : null}</>)}</ul>`),
  BareIndexed: component('BareIndexed', `<ul>{items().map((x, i) => <><li><button className="pick" onClick={() => setPicked(x + ':' + i)}>{x}</button></li>{x === 'c' ? <li>-</li> : null}</>)}</ul>`),
  BareBranch: component('BareBranch', `<section>{show() ? <ul>{items().map(x => <><li><button className="pick" onClick={() => setPicked(x)}>{x}</button></li>{x === 'c' ? <li>-</li> : null}</>)}</ul> : null}</section>`, '', `const [show] = createSignal(true)`),
  Composite: component('Composite', `<ul>{items().map(x => <><Cell key={x} text={x} />${pick('x')}</>)}</ul>`, `function Cell(props: { text: string }) { return <li>{props.text}</li> }`),
  StaticInnerOnly: component('StaticInnerOnly', `<ul>{FIXED.map(g => <li key={g}><ul>{FIXED.map(x => <><li key={x}>{x}</li>${pick('g + x')}</>)}</ul></li>)}</ul>`, FIXED),
  StaticSingleAmongRoots: component('StaticSingleAmongRoots', `<ul>{FIXED.map(g => <><li key={g}>{g}</li>{FIXED.map(x => <li key={x}><button className="pick" onClick={() => setPicked(g + x)}>{x}</button></li>)}${pick('g')}</>)}</ul>`, FIXED),
  StaticNestedIndex: component('StaticNestedIndex', `<ul>{FIXED.map(g => <><li key={g}>{g}</li>{FIXED.map((x, i) => <><li key={x}>{x}</li><li><button className="pick" onClick={() => setPicked(g + x + i)}>{x}</button></li></>)}</>)}</ul>`, FIXED),
  StaticSameIndexName: component('StaticSameIndexName', `<ul>{FIXED.map((g, i) => <li key={g}><ul>{FIXED.map((x, i) => <><li key={x}>{x}</li><li><button className="pick" onClick={() => setPicked(g + x + i)}>{x}</button></li></>)}</ul></li>)}</ul>`, FIXED),
  StaticDeepParamOverIndex: component('StaticDeepParamOverIndex', `<ul>{FIXED.map(g => <li key={g}><ul>{FIXED.map((x, i) => <li key={x}><ul>{FIXED.map(i => <li key={i}><button className="pick" onClick={() => setPicked(g + x + i)}>p</button></li>)}</ul></li>)}</ul></li>)}</ul>`, FIXED),
  StaticDeepTwoIndices: component('StaticDeepTwoIndices', `<ul>{FIXED.map(g => <li key={g}><ul>{FIXED.map((x, i) => <li key={x}><ul>{FIXED.map((y, i) => <li key={y}><button className="pick" onClick={() => setPicked(g + x + y + i)}>p</button></li>)}</ul></li>)}</ul></li>)}</ul>`, FIXED),
  StaticDeepShadowedParam: component('StaticDeepShadowedParam', `<ul>{FIXED.map(g => <li key={g}><ul>{FIXED.map((x, i) => <li key={x}><ul>{FIXED.map(({ length: i }) => <li key={{ length: i }}><button className="pick" onClick={() => setPicked(g + x + i)}>p</button></li>)}</ul></li>)}</ul></li>)}</ul>`, FIXED),
  StaticNested: component('StaticNested', `<ul>{FIXED.map(g => <><li key={g}>{g}</li>{FIXED.map(x => <><li key={x}>{x}</li>${pick('g + x')}</>)}</>)}</ul>`, FIXED),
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
  const result = compileJSX(CASES[name], `Ev${name}.tsx`, { adapter: new TestAdapter() })
  const errors = result.errors.filter(e => e.severity === 'error')
  if (errors.length > 0) throw new Error(errors.map(e => `${e.code}: ${e.message}`).join('\n'))
  const file = join(mkdtempSync(join(tmpdir(), 'bf-multiroot-ev-')), `${name}.mjs`)
  writeFileSync(file, relinkRuntime(result.files.find(f => f.type === 'clientJs')!.content))
  await import(file)
  loaded.add(name)
}

/** What clicking each button, in DOM order, picked. */
function picks(): string {
  const output = document.querySelector('output')!
  return Array.from(document.querySelectorAll('button.pick'), button => {
    button.dispatchEvent(new window.Event('click', { bubbles: true }))
    return output.textContent
  }).join(' ')
}

const click = (selector: string) =>
  document.querySelector(selector)!.dispatchEvent(new window.Event('click', { bubbles: true }))

/** What `picks()` reads for a list of the items `xs`. */
function expected(name: string, xs: string[]): string {
  const each = (values: string[]) => values.join(' ')
  switch (name) {
    case 'Indexed':
    case 'KeyedIndexed':
    case 'StaticOffset':
      return each(xs.map((x, i) => `${x}:${i}`))
    case 'Preamble':
      return each(xs.map(x => `${x}!`))
    case 'Siblings':
      return each([...xs.map(x => `1${x}`), ...xs.map(x => `2${x}`)])
    case 'Nested':
    case 'StaticNestedMultiRoot':
      return each(['g', 'h'].flatMap(g => [...xs.map(x => g + x), ...(name === 'Nested' ? [] : [g])]))
    case 'StaticNested':
    case 'StaticInnerOnly':
      return each(xs.flatMap(g => xs.map(x => g + x)))
    case 'StaticNestedIndex':
    case 'StaticSameIndexName':
      return each(xs.flatMap(g => xs.map((x, i) => g + x + i)))
    case 'StaticDeepParamOverIndex':
      return each(xs.flatMap(g => xs.flatMap(x => xs.map(i => g + x + i))))
    case 'StaticDeepTwoIndices':
      return each(xs.flatMap(g => xs.flatMap(x => xs.map((y, i) => g + x + y + i))))
    case 'StaticDeepShadowedParam':
      return each(xs.flatMap(g => xs.flatMap(x => xs.map(v => g + x + v.length))))
    case 'StaticSingleAmongRoots':
      return each(xs.flatMap(g => [...xs.map(x => g + x), g]))
    default:
      return each(xs)
  }
}

function exercise(name: string) {
  expect(picks()).toBe(expected(name, ['a', 'b']))
  if (name.includes('Static')) return
  click('.add')
  expect(picks()).toBe(expected(name, ['a', 'b', 'c']))
  click('.reverse')
  expect(picks()).toBe(expected(name, ['c', 'b', 'a']))
  click('.remove')
  expect(picks()).toBe(expected(name, ['c', 'a']))
}

/** Hydrate `name`'s server output with the item comments taken out. */
async function hydrateBare(name: string): Promise<void> {
  const html = await renderHonoComponent({
    adapter: new HonoAdapter(),
    source: CASES[name],
    props: { __instanceId: `${name}_bare` },
  })
  document.body.innerHTML = html.replaceAll('<!--bf-loop-i-->', '')
  const { rehydrateAll, flushHydration } = await import(runtimePath)
  rehydrateAll()
  flushHydration()
}

describe('events from any root of a multi-root loop row', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  for (const name of Object.keys(CASES).filter(n => !n.startsWith('Bare'))) {
    test(`${name}: CSR render()`, async () => {
      await load(name)
      const container = document.createElement('div')
      document.body.appendChild(container)
      const { render } = await import(runtimePath)
      render(container, `${name}`)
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

  // Some SSR adapters write no `bf-loop-i` comments. There the lookup has no
  // range to read, and must do no less than it did: the first row's first root.
  for (const name of ['FirstRootUnkeyed', 'FirstRootStatic', 'FirstRootKeyed']) {
    test(`${name}: server output without item markers`, { timeout: 30_000 }, async () => {
      await load(name)
      await hydrateBare(name)
      click('button.pick')
      expect(document.querySelector('output')!.textContent).toBe('a')
    })
  }

  // Server output without item comments, with rows added on the client (which
  // do get one). The comments then do not say where the rows are, so the
  // listener must pick exactly what it picked before it read them.
  const appended: Record<string, string[]> = {
    BareUnkeyed: ['a b', 'a b c', 'c b a', 'c a'],
    BareKeyed: ['a b', 'a b c', 'c b a', 'c a'],
    BareIndexKeyed: ['a b', 'a b c', 'c b a', 'c a'],
    BareIndexed: ['a:0 b:1', 'a:0 b:1 c:2', 'c:0 b:1 a:2', 'c:0 a:1'],
    BareBranch: ['a b', 'a b c', 'c b a', 'c a'],
  }
  for (const [name, wanted] of Object.entries(appended)) {
    test(`${name}: add, reorder, remove without item markers`, { timeout: 30_000 }, async () => {
      await load(name)
      await hydrateBare(name)
      const seen = [picks()]
      for (const button of ['.add', '.reverse', '.remove']) {
        click(button)
        seen.push(picks())
      }
      expect(seen).toEqual(wanted)
    })
  }

  // Static rows stay as the server wrote them: these are the picks made
  // without the comments, right or wrong.
  const serverOnly: Record<string, string> = {
    Static: 'b b',
    StaticNested: '   ',
    StaticNestedMultiRoot: '     ',
    StaticSingleAmongRoots: '     ',
    StaticInnerOnly: 'ab aundefined bb bundefined',
  }
  for (const [name, wanted] of Object.entries(serverOnly)) {
    test(`${name}: static rows without item markers`, { timeout: 30_000 }, async () => {
      await load(name)
      await hydrateBare(name)
      expect(picks()).toBe(wanted)
    })
  }
})
