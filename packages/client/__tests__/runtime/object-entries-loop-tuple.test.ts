/**
 * `Object.entries(o).map(([k, v]) => …)` rows in client rendering: each row
 * item is the `[key, value]` tuple, so the emitted row code must destructure
 * it. Compiles real client JS, mounts it, clicks, and updates the source.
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

async function load(source: string, filename: string): Promise<void> {
  const result = compileJSX(source, filename, { adapter })
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  const clientJs = result.files.find(f => f.type === 'clientJs')!.content
  const runtimePath = join(__dirname, '../../src/runtime/index.ts')
  const dir = mkdtempSync(join(tmpdir(), 'bf-tuple-'))
  const file = join(dir, `${filename}.mjs`)
  writeFileSync(file, rewriteImports(clientJs))
  try {
    await import(file)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

let seq = 0

/** Mounts a component whose JSX is `body`, over signal `o` = {a:'x', b:'X'}. */
async function mount(body: string): Promise<HTMLElement> {
  const name = `T${seq++}`
  await load(`
    'use client'
    import { createSignal } from '@barefootjs/client'
    import { Row } from './Row'
    import { Badge } from './Badge'
    const FIXED = { a: 'x', b: 'X' }
    const SECTIONS = [{ id: 'g', fields: FIXED, list: ['x', 'X'] }]
    export function ${name}() {
      const [o, setO] = createSignal<Record<string, string>>({ a: 'x', b: 'X' })
      const [s, setS] = createSignal('-')
      const [groups] = createSignal(['g'])
      const [on, setOn] = createSignal(true)
      return (
        <div>
          <button class="set" onClick={() => setO({ b: 'Y', c: 'z' })}>set</button>
          <button class="toggle" onClick={() => setOn(!on())}>toggle</button>
          <p>{s()}</p>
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

const rows = (el: HTMLElement) => [...el.querySelectorAll('li')].map(li => li.textContent)
const click = (el: HTMLElement, sel: string) => (el.querySelector(sel) as HTMLElement).click()
const status = (el: HTMLElement) => el.querySelector('p')!.textContent

const li = `<li key={k} onClick={() => setS(k + v)}>{k}={v}:{s()}</li>`

const shapes: Record<string, string> = {
  'plain element row': `<ul>{Object.entries(o()).map(([k, v]) => ${li})}</ul>`,
  'component row': `<ul>{Object.entries(o()).map(([k, v]) => <Row key={k} k={k} v={v} s={s()} pick={() => setS(k + v)} />)}</ul>`,
  'element row holding a component': `<ul>{Object.entries(o()).map(([k, v]) => <li key={k} onClick={() => setS(k + v)}>{k}={v}:{s()}<Badge k={k} v={v} /></li>)}</ul>`,
  'nested in a loop': `<div>{groups().map(g => <ul key={g}>{Object.entries(o()).map(([k, v]) => ${li})}</ul>)}</div>`,
  'nested in a conditional in a loop': `<div>{groups().map(g => <div key={g}>{on() ? <ul>{Object.entries(o()).map(([k, v]) => ${li})}</ul> : null}</div>)}</div>`,
  'inside a conditional': `<div>{on() ? <ul>{Object.entries(o()).map(([k, v]) => ${li})}</ul> : null}</div>`,
}

describe('Object.entries().map(([k, v]) => …) client rows', () => {
  beforeAll(async () => {
    await load(`
      'use client'
      export function Row(props: { k: string; v: string; s: string; pick: () => void }) {
        return <li onClick={() => props.pick()}>{props.k}={props.v}:{props.s}</li>
      }
    `, 'Row.tsx')
    await load(`
      'use client'
      export function Badge(props: { k: string; v: string }) {
        return <b>({props.k}{props.v})</b>
      }
    `, 'Badge.tsx')
  })
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  for (const [label, body] of Object.entries(shapes)) {
    test(label, async () => {
      const el = await mount(body)
      // The registered child, where the row holds one, renders after the row text.
      const badges = body.includes('<Badge')
      const want = (...list: string[]) => list.map((r) => {
        const [k, v] = r.split(':')[0].split('=')
        return badges ? `${r}(${k}${v})` : r
      })
      expect(rows(el)).toEqual(want('a=x:-', 'b=X:-'))
      click(el, 'li:nth-of-type(2)')
      expect(status(el)).toBe('bX')
      expect(rows(el)).toEqual(want('a=x:bX', 'b=X:bX'))
      click(el, '.set')
      expect(rows(el)).toEqual(want('b=Y:bX', 'c=z:bX'))
      click(el, 'li:nth-of-type(2)')
      expect(rows(el)).toEqual(want('b=Y:cz', 'c=z:cz'))
    })
  }

  // No key change here: a nested loop with component-root rows does not append
  // new rows whatever its source is.
  test('component row nested in a loop', async () => {
    const el = await mount(`<div>{groups().map(g => <ul key={g}>{Object.entries(o()).map(([k, v]) => <Row key={k} k={k} v={v} s={s()} pick={() => setS(k + v)} />)}</ul>)}</div>`)
    expect(rows(el)).toEqual(['a=x:-', 'b=X:-'])
    click(el, 'li:nth-of-type(2)')
    expect(rows(el)).toEqual(['a=x:bX', 'b=X:bX'])
  })

  test('array entries()', async () => {
    const el = await mount(`<ul>{Object.values(o()).entries().map(([k, v]) => <li key={v} onClick={() => setS(k + v)}>{k}={v}:{s()}</li>)}</ul>`)
    expect(rows(el)).toEqual(['0=x:-', '1=X:-'])
    click(el, 'li:nth-of-type(2)')
    expect(rows(el)).toEqual(['0=x:1X', '1=X:1X'])
    click(el, '.set')
    expect(rows(el)).toEqual(['0=Y:1X', '1=z:1X'])
  })

  test('static source', async () => {
    const el = await mount(`<ul>{Object.entries(FIXED).map(([k, v]) => ${li})}</ul>`)
    expect(rows(el)).toEqual(['a=x:-', 'b=X:-'])
    click(el, 'li:nth-of-type(2)')
    expect(rows(el)).toEqual(['a=x:bX', 'b=X:bX'])
  })

  // The outer array never changes, so the inner rows are initialized (and
  // their delegated events looked up) through the static-loop paths.
  test('nested in a static outer array', async () => {
    const el = await mount(`<div>{SECTIONS.map(g => <ul key={g.id}>{Object.entries(g.fields).map(([k, v]) => <li key={k} onClick={() => setS(k + v)}>{k}={v}</li>)}</ul>)}</div>`)
    expect(rows(el)).toEqual(['a=x', 'b=X'])
    click(el, 'li:nth-of-type(2)')
    expect(status(el)).toBe('bX')
  })

  // The wrapped source starts with `[`, at the head of a statement.
  test('array entries() nested in a static outer array', async () => {
    const el = await mount(`<div>{SECTIONS.map(g => <ul key={g.id}>{g.list.entries().map(pair => <li key={pair[1]} onClick={() => setS(pair[0] + pair[1])}>{pair[0] + pair[1]}</li>)}</ul>)}</div>`)
    click(el, 'li:nth-of-type(2)')
    expect(status(el)).toBe('1X')
  })
})
