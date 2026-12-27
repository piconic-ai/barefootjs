/**
 * A delegated click runs user text (the handler, the key, the array) in the
 * same scope as the lookup's own locals, so no user name may collide with
 * them. Mounts real compiled client JS and clicks.
 */

import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { compileJSX } from '../../../jsx/src/compiler'
import { TestAdapter } from '../../../jsx/src/adapters/test-adapter'
import { writeFileSync, mkdtempSync, rmSync } from 'fs'
import { join } from 'path'
import ts from 'typescript'
import { tmpdir } from 'os'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})

const adapter = new TestAdapter()
const runtimePath = join(__dirname, '../../src/runtime/index.ts')

/**
 * Point the compiled module's runtime import at the runtime source and drop
 * the `/* @bf-child:… *\/` marker imports, by walking the module's top-level
 * import declarations (the AGENTS.md rule: no regex over JS syntax).
 */
function rewriteImports(clientJs: string): string {
  const sf = ts.createSourceFile('client.mjs', clientJs, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const edits: { start: number; end: number; text: string }[] = []
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue
    const spec = stmt.moduleSpecifier
    if (spec.text === '@barefootjs/client/runtime') {
      edits.push({ start: spec.getStart(sf), end: spec.getEnd(), text: JSON.stringify(runtimePath) })
    } else if (!stmt.importClause && spec.text.startsWith('/* @bf-child:')) {
      edits.push({ start: stmt.getStart(sf), end: stmt.getEnd(), text: '' })
    }
  }
  let out = clientJs
  for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)
  return out
}

// An unkeyed list is reported (BF023) but still emitted, with the positional
// lookup under test.
async function load(source: string, filename: string): Promise<void> {
  const result = compileJSX(source, filename, { adapter })
  expect(result.errors.filter(e => e.severity === 'error' && e.code !== 'BF023')).toEqual([])
  const clientJs = result.files.find(f => f.type === 'clientJs')!.content
  const dir = mkdtempSync(join(tmpdir(), 'bf-key-shadow-'))
  const file = join(dir, `${filename}.mjs`)
  writeFileSync(file, rewriteImports(clientJs))
  try {
    await import(file)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

let seq = 0

/** Mounts a component whose list is `body`; `pick(x)` shows `x` in the `<p>`. */
async function mount(body: string): Promise<HTMLElement> {
  const name = `K${seq++}`
  await load(`
    'use client'
    import { createSignal, createPortal } from '@barefootjs/client'
    export function ${name}() {
      const [items] = createSignal<(string | undefined)[]>(['x', 'y'])
      const OPTS = ['o', 'p']
      const [obj] = createSignal<Record<string, string>>({ a: 'x', b: 'y' })
      const [rows] = createSignal([{ id: 'a', n: 'x', kids: ['o', 'p'] }, { id: 'b', n: 'y', kids: ['o', 'p'] }])
      const key = 'K'
      const item = 'I'
      const li = 'L'
      const target = 'T'
      const idx = 'X'
      const [box] = createSignal({ kids: ['o', 'p'] })
      const LIST = ['o', 'p']
      const GROUPS = [{ id: 'a', kids: ['o', 'p'] }, { id: 'b', kids: ['o', 'p'] }]
      const [on] = createSignal(true)
      const moveOut = (el: HTMLElement) => {
        const ownerScope = el.closest('[bf-s]') ?? undefined
        createPortal(el, document.body, { ownerScope })
      }
      const [picked, setPicked] = createSignal('-')
      const pick = (v: unknown) => setPicked(String(v))
      return (
        <div>
          <p>{picked()}</p>
          ${body}
        </div>
      )
    }
  `, `${name}.tsx`)
  const { createComponent } = await import('../../src/runtime/index.ts')
  const el = createComponent(name, {}) as HTMLElement
  document.body.appendChild(el)
  return el
}

const shapes: [string, string, string, string?][] = [
  ['entries destructured key', `<ul>{Object.entries(obj()).map(([key, value]) => <li key={key} onClick={() => pick(value)}>{value}</li>)}</ul>`, 'y'],
  ['entries concat key', `<ul>{Object.entries(obj()).map(([key, value]) => <li key={"row-" + key} onClick={() => pick(value)}>{value}</li>)}</ul>`, 'y'],
  ['param key', `<ul>{items().map(key => <li key={key} onClick={() => pick(key)}>{key}</li>)}</ul>`, 'y'],
  ['param key concat', `<ul>{items().map(key => <li key={"row-" + key} onClick={() => pick(key)}>{key}</li>)}</ul>`, 'y'],
  ['param item concat', `<ul>{items().map(item => <li key={"row-" + item} onClick={() => pick(item)}>{item}</li>)}</ul>`, 'y'],
  ['param li', `<ul>{items().map(li => <li key={li} onClick={() => pick(li)}>{li}</li>)}</ul>`, 'y'],
  ['param target', `<ul>{items().map(target => <li key={target} onClick={() => pick(target)}>{target}</li>)}</ul>`, 'y'],
  ['param inside key literal', `<ul>{items().map(v => <li key={"v-" + v} onClick={() => pick(v)}>{v}</li>)}</ul>`, 'y'],
  ['index named key, plain key', `<ul>{items().map((v, key) => <li key={v} onClick={() => pick(v + key)}>{v}</li>)}</ul>`, 'y1'],
  ['index named li', `<ul>{items().map((v, li) => <li key={v} onClick={() => pick(v + li)}>{v}</li>)}</ul>`, 'y1'],
  ['handler reads outer key', `<ul>{items().map(v => <li key={v} onClick={() => pick(v + key)}>{v}</li>)}</ul>`, 'yK'],
  ['handler reads outer li', `<ul>{items().map(v => <li key={v} onClick={() => pick(v + li)}>{v}</li>)}</ul>`, 'yL'],
  ['handler reads outer target', `<ul>{items().map(v => <li key={v} onClick={() => pick(v + target)}>{v}</li>)}</ul>`, 'yT'],
  ['key reads outer key', `<ul>{items().map(v => <li key={key + v} onClick={() => pick(v)}>{v}</li>)}</ul>`, 'y'],
  ['key reads outer item', `<ul>{items().map(v => <li key={item + v} onClick={() => pick(v)}>{v}</li>)}</ul>`, 'y'],
  ['static array, handler reads outer target', `<ul>{OPTS.map(o => <li key={o} onClick={() => pick(o + target)}>{o}</li>)}</ul>`, 'pT'],
  ['static array, param target', `<ul>{OPTS.map(target => <li key={target} onClick={() => pick(target)}>{target}</li>)}</ul>`, 'p'],
  ['nested: outer item, inner key uses it', `<ul>{rows().map(item => <li key={item.id}>{item.kids.map(o => <b key={item.id + o} onClick={() => pick(item.n + o)}>{o}</b>)}</li>)}</ul>`, 'yp', 'li:nth-of-type(2) b:nth-of-type(2)'],
  ['nested: outer key', `<ul>{rows().map(key => <li key={key.id}>{key.kids.map(o => <b key={o} onClick={() => pick(key.n + o)}>{o}</b>)}</li>)}</ul>`, 'yp', 'li:nth-of-type(2) b:nth-of-type(2)'],
  ['nested: inner key param', `<ul>{rows().map(r => <li key={r.id}>{r.kids.map(key => <b key={"k-" + key} onClick={() => pick(r.n + key)}>{key}</b>)}</li>)}</ul>`, 'yp', 'li:nth-of-type(2) b:nth-of-type(2)'],
]

const row = 'li:nth-of-type(2)'
const inner = 'li:nth-of-type(2) b:nth-of-type(2)'
const indexShapes: [string, string, string, string?][] = [
  ['keyed, preamble reads index', `<ul>{items().map((v, i) => { const label = v! + i; return <li key={v} onClick={() => pick(label)}>{v}</li> })}</ul>`, 'y1'],
  ['keyed destructured, preamble reads index', `<ul>{rows().map(({ n }, i) => { const label = n + i; return <li key={n} onClick={() => pick(label)}>{n}</li> })}</ul>`, 'y1'],
  ['index-keyed, preamble reads index', `<ul>{items().map((v, i) => { const label = v! + i; return <li key={v! + i} onClick={() => pick(label)}>{v}</li> })}</ul>`, 'y1'],
  ['unkeyed, preamble reads index', `<ul>{items().map((v, i) => { const label = v! + i; return <li onClick={() => pick(label)}>{v}</li> })}</ul>`, 'y1'],
  ['unkeyed destructured, preamble reads index', `<ul>{rows().map(({ n }, i) => { const label = n + i; return <li onClick={() => pick(label)}>{n}</li> })}</ul>`, 'y1'],
  ['static, preamble reads index', `<ul>{OPTS.map((o, i) => { const label = o + i; return <li key={o} onClick={() => pick(label)}>{o}</li> })}</ul>`, 'p1'],
  ['branch loop, preamble reads index', `<div>{on() ? <ul>{items().map((v, i) => { const label = v! + i; return <li key={v} onClick={() => pick(label)}>{v}</li> })}</ul> : null}</div>`, 'y1'],
  ['static nested, outer preamble reads index', `<ul>{GROUPS.map((g, i) => { const label = g.id + i; return <li key={g.id}>{g.kids.map(k => <b key={k} onClick={() => pick(label + k)}>{k}</b>)}</li> })}</ul>`, 'b1p', inner],
  ['static nested, handler reads inner index', `<ul>{GROUPS.map(g => <li key={g.id}>{g.kids.map((k, j) => <b key={k} onClick={() => pick(k + j)}>{k}</b>)}</li>)}</ul>`, 'p1', inner],
  // A static array whose rows portal an element out takes the keyed lookup,
  // the one route to its nested-loop form.
  ['keyed nested, key and handler read inner index', `<ul>{GROUPS.map((g, i) => { const label = g.id + i; return <li key={g.id}><i ref={moveOut} />{g.kids.map((k, j) => <b key={k + j} onClick={() => pick(label + k + j)}>{k}</b>)}</li> })}</ul>`, 'b1p1', inner],
  ['keyed nested, inner index shadows the outer name', `<ul>{GROUPS.map((g, i) => { const label = g.id + i; return <li key={g.id}><i ref={moveOut} />{g.kids.map((k, i) => <b key={k} onClick={() => pick(label + k + i)}>{k}</b>)}</li> })}</ul>`, 'b1p1', inner],
  ['static nested, inner index shadows the outer name', `<ul>{GROUPS.map((g, i) => { const label = g.id + i; return <li key={g.id}>{g.kids.map((k, i) => <b key={k} onClick={() => pick(label + k + i)}>{k}</b>)}</li> })}</ul>`, 'b1p1', inner],
  // The preamble does not read the index, or the index cannot be declared
  // ahead of it: nothing is added, so these keep working.
  ['static nested, inner param named as the unread outer index', `<ul>{GROUPS.map((g, i) => { const label = g.id; return <li key={g.id}>{g.kids.map(i => <b key={i} onClick={() => pick(label)}>{i}</b>)}</li> })}</ul>`, 'b', inner],
  ['static nested, inner param named as the outer index the preamble reads', `<ul>{GROUPS.map((g, i) => { const label = g.id; const n = () => i; return <li key={g.id}>{g.kids.map(i => <b key={i} onClick={() => pick(label)}>{i}</b>)}</li> })}</ul>`, 'b', inner],
  ['static nested, inner pattern binds the outer index name the preamble reads', `<ul>{GROUPS.map((g, i) => { const label = g.id; const n = () => i; return <li key={g.id}>{g.kids.map(k => [k]).map(([i]) => <b key={i} onClick={() => pick(label)}>{i}</b>)}</li> })}</ul>`, 'b', inner],
  ['keyed, preamble local named as array source', `<ul>{items().map((v, i) => { const items = v + '!'; return <li key={v} onClick={() => pick(items)}>{v}</li> })}</ul>`, 'y!'],
  ['keyed, destructured alias named as array source', `<ul>{rows().map(({ n: rows }, i) => { const label = rows + '!'; return <li key={rows} onClick={() => pick(label)}>{rows}</li> })}</ul>`, 'y!'],
  ['keyed, param named as array source', `<ul>{box().kids.map(box => <li key={box} onClick={() => pick(box)}>{box}</li>)}</ul>`, 'p'],
  ['keyed, param named as array source, index', `<ul>{box().kids.map((box, i) => { const label = box + i; return <li key={box} onClick={() => pick(label + i)}>{box}</li> })}</ul>`, 'p11'],
  ['index-keyed, param named as array source', `<ul>{box().kids.map((box, i) => <li key={box + i} onClick={() => pick(box + i)}>{box}</li>)}</ul>`, 'p1'],
  ['unkeyed, param named as array source', `<ul>{box().kids.map(box => <li onClick={() => pick(box)}>{box}</li>)}</ul>`, 'p'],
  ['static, param named as array source', `<ul>{LIST.map(LIST => <li key={LIST} onClick={() => pick(LIST)}>{LIST}</li>)}</ul>`, 'p'],
  ['index named as array source, preamble', `<ul>{items().map((v, items) => { const label = v! + 'z'; return <li key={v} onClick={() => pick(label)}>{v}</li> })}</ul>`, 'yz'],
]

describe('delegated click where a user name matches a lookup local', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  for (const [label, body, want, selector = row] of [...shapes, ...indexShapes]) {
    test(label, async () => {
      const el = await mount(body)
      ;(el.querySelector(selector) as HTMLElement).click()
      expect(el.querySelector('p')!.textContent).toBe(want)
    })
  }
})
