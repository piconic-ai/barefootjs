/**
 * Runtime checks for #4076: a `.map()` row preamble reading a component
 * binding, mounted from the client template (`createComponent`), not
 * hydrated from server HTML.
 *
 * The module-scope template runs the preamble's JS verbatim, so each binding
 * it reads is bound around the row. These mount the component through the
 * real runtime and read the DOM: the rows must exist after the mount, with
 * the values the server renders, whether the template builds them or leaves
 * them to init (a binding only init computes), for a prop array and a
 * literal array alike.
 */

import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import ts from 'typescript'
import { compileJSX } from '../../../jsx/src/compiler'
import { TestAdapter } from '../../../jsx/src/adapters/test-adapter'
import { writeFileSync, unlinkSync, mkdtempSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'

beforeAll(() => {
  if (typeof window === 'undefined') {
    GlobalRegistrator.register()
  }
})

const runtimePath = join(__dirname, '../../src/runtime/index.ts')

/** Point the compiled module's runtime import at the runtime source (a walk of its top-level imports). */
function relinkRuntime(clientJs: string): string {
  const sf = ts.createSourceFile('client.mjs', clientJs, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const edits: Array<{ start: number; end: number; text: string }> = []
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue
    if (!stmt.importClause) {
      edits.push({ start: stmt.getFullStart(), end: stmt.getEnd(), text: '' })
    } else if (stmt.moduleSpecifier.text === '@barefootjs/client/runtime') {
      const spec = stmt.moduleSpecifier
      edits.push({ start: spec.getStart(sf), end: spec.getEnd(), text: JSON.stringify(runtimePath) })
    }
  }
  let out = clientJs
  for (const edit of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, edit.start) + edit.text + out.slice(edit.end)
  return out
}

async function load(source: string, name: string): Promise<void> {
  const result = compileJSX(source, `${name}.tsx`, { adapter: new TestAdapter() })
  const errors = result.errors.filter(e => e.severity === 'error')
  if (errors.length > 0) throw new Error(`Compilation errors in ${name}:\n${errors.map(e => e.message).join('\n')}`)
  const clientJs = result.files.find(f => f.type === 'clientJs')?.content
  if (!clientJs) throw new Error('No client JS emitted')
  const dir = mkdtempSync(join(tmpdir(), 'bf-4076-'))
  const file = join(dir, `${name}.mjs`)
  writeFileSync(file, relinkRuntime(clientJs))
  try {
    await import(file)
  } finally {
    try { unlinkSync(file) } catch {}
  }
}

/** Mount `name` from its client template and return the row texts. */
async function mountRows(name: string, props: Record<string, unknown>): Promise<string[]> {
  const { createComponent } = await import('../../src/runtime')
  const el = createComponent(name, props) as HTMLElement
  document.body.appendChild(el)
  return [...el.querySelectorAll('li')].map(li => li.textContent ?? '')
}

/** A const only init can compute: its initializer calls a block-bodied local function. */
const INIT_ONLY = `
  function suffix() {
    const s = '!'
    return s
  }
  const mark = suffix()
`

describe('#4076 — loop row preamble reads, mounted from the client template', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  test('a module const read by the preamble renders each row', async () => {
    await load(`
      'use client'
      const o = { k: 1 }
      export function PreModuleConst4076({ rows }: { rows: string[] }) {
        return <ul>{rows.map((r) => { const x = { k: o.k, id: r }; return <li key={r}>{x.k}:{x.id}</li> })}</ul>
      }
    `, 'PreModuleConst4076')
    expect(await mountRows('PreModuleConst4076', { rows: ['a', 'b'] })).toEqual(['1:a', '1:b'])
  })

  test('an init-only const read in a closure the preamble calls at once renders each row', async () => {
    await load(`
      'use client'
      export function PreSyncIife4076({ rows }: { rows: string[] }) {
        ${INIT_ONLY}
        return <ul>{rows.map((r) => { const label = (() => r + mark)(); return <li key={r}>{label}</li> })}</ul>
      }
    `, 'PreSyncIife4076')
    expect(await mountRows('PreSyncIife4076', { rows: ['a', 'b'] })).toEqual(['a!', 'b!'])
  })

  test('an init-only const read in an inline callback the preamble runs renders each row', async () => {
    await load(`
      'use client'
      export function PreSyncCallback4076({ rows }: { rows: string[] }) {
        ${INIT_ONLY}
        return <ul>{rows.map((r) => { const label = [r].map((x) => x + mark)[0]; return <li key={r}>{label}</li> })}</ul>
      }
    `, 'PreSyncCallback4076')
    expect(await mountRows('PreSyncCallback4076', { rows: ['a'] })).toEqual(['a!'])
  })

  test('an init-only const read only in a click handler closure renders each row', async () => {
    await load(`
      'use client'
      export function PreHandler4076({ rows }: { rows: string[] }) {
        ${INIT_ONLY}
        return <ul>{rows.map((r) => { const pick = () => console.log(r + mark); return <li key={r} onClick={pick}>{r}</li> })}</ul>
      }
    `, 'PreHandler4076')
    expect(await mountRows('PreHandler4076', { rows: ['a', 'b'] })).toEqual(['a', 'b'])
  })

  test('an init-only const read by the preamble of a prop array loop renders each row', async () => {
    await load(`
      'use client'
      export function PreInitOnlyProp4076({ rows }: { rows: string[] }) {
        ${INIT_ONLY}
        return <ul>{rows.map((r) => { const label = r + mark; return <li key={r}>{label}</li> })}</ul>
      }
    `, 'PreInitOnlyProp4076')
    expect(await mountRows('PreInitOnlyProp4076', { rows: ['a', 'b'] })).toEqual(['a!', 'b!'])
  })

  test('an init-only const read by the preamble of a literal array loop renders each row', async () => {
    await load(`
      'use client'
      export function PreInitOnlyLiteral4076() {
        ${INIT_ONLY}
        return <ul>{['a', 'b'].map((r) => { const label = r + mark; return <li key={r}>{label}</li> })}</ul>
      }
    `, 'PreInitOnlyLiteral4076')
    expect(await mountRows('PreInitOnlyLiteral4076', {})).toEqual(['a!', 'b!'])
  })

  test('an object-valued signal read twice by the preamble is one value', async () => {
    await load(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      export function PreSignalIdentity4076() {
        const [value] = createSignal({ k: '!' })
        return <ul>{['a'].map((r) => { const label = value() === value() ? 'same' : 'different'; return <li key={r}>{label}</li> })}</ul>
      }
    `, 'PreSignalIdentity4076')
    expect(await mountRows('PreSignalIdentity4076', {})).toEqual(['same'])
  })

  test('an object-valued signal read twice by the preamble of a prop loop is one value', async () => {
    await load(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      export function PreSignalIdentityProp4076({ rows }: { rows: string[] }) {
        const [value] = createSignal({ k: '!' })
        return <ul>{rows.map((r) => { const label = value() === value() ? 'same' : 'different'; return <li key={r}>{label}</li> })}</ul>
      }
    `, 'PreSignalIdentityProp4076')
    expect(await mountRows('PreSignalIdentityProp4076', { rows: ['a'] })).toEqual(['same'])
  })

  test('an object-valued memo read twice by the preamble is one value', async () => {
    await load(`
      'use client'
      import { createMemo, createSignal } from '@barefootjs/client'
      export function PreMemoIdentity4076({ rows }: { rows: string[] }) {
        const [n] = createSignal(1)
        const box = createMemo(() => ({ k: n() }))
        return <ul>{rows.map((r) => { const label = box() === box() ? 'same' : 'different'; return <li key={r}>{label}</li> })}</ul>
      }
    `, 'PreMemoIdentity4076')
    expect(await mountRows('PreMemoIdentity4076', { rows: ['a'] })).toEqual(['same'])
  })

  test('a module const named like a runtime helper only the row markup calls renders each row', async () => {
    await load(`
      'use client'
      const renderChild = { k: '!' }
      function Tag4076(props: { label: string }) {
        return <b>{props.label}</b>
      }
      export function PreHelperNamed4076({ rows }: { rows: string[] }) {
        return <ul>{rows.map((r) => { const label = r + renderChild.k; return <li key={r}><Tag4076 label={label} /></li> })}</ul>
      }
    `, 'PreHelperNamed4076')
    expect(await mountRows('PreHelperNamed4076', { rows: ['a', 'b'] })).toEqual(['a!', 'b!'])
  })

  test('a module const named like the generated read parameter renders each row', async () => {
    await load(`
      'use client'
      const o = { k: '!' }
      const __bf_read_o = '?'
      export function PreReadNamed4076({ rows }: { rows: string[] }) {
        return <ul>{rows.map((r) => { const label = r + o.k + __bf_read_o; return <li key={r}>{label}</li> })}</ul>
      }
    `, 'PreReadNamed4076')
    expect(await mountRows('PreReadNamed4076', { rows: ['a'] })).toEqual(['a!?'])
  })

  test('an init-only const read by an inner loop preamble renders every inner row of a prop loop', async () => {
    await load(`
      'use client'
      export function PreNestedProp4076({ rows }: { rows: { id: string; ns: string[] }[] }) {
        ${INIT_ONLY}
        return <ul>{rows.map((row) => <li key={row.id}>{row.ns.map((n) => { const v = n + mark; return <b key={n}>{v}</b> })}</li>)}</ul>
      }
    `, 'PreNestedProp4076')
    expect(await mountRows('PreNestedProp4076', { rows: [{ id: 'a', ns: ['x', 'y'] }] })).toEqual(['x!y!'])
  })

  test('an init-only const read by an inner loop preamble renders every inner row of a literal loop', async () => {
    await load(`
      'use client'
      export function PreNestedLiteral4076() {
        ${INIT_ONLY}
        return <ul>{['a'].map((row) => <li key={row}>{['x', 'y'].map((n) => { const v = row + n + mark; return <b key={n}>{v}</b> })}</li>)}</ul>
      }
    `, 'PreNestedLiteral4076')
    expect(await mountRows('PreNestedLiteral4076', {})).toEqual(['ax!ay!'])
  })

  test('a module const read by a cell-building preamble renders every cell', async () => {
    await load(`
      'use client'
      const COLS = { n: 2 }
      export function PreBuilder4076({ rows }: { rows: string[] }) {
        return <ul>{rows.map((r) => { const cells = []; for (let i = 0; i < COLS.n; i++) cells.push(<b>c</b>); return <li key={r}>{cells}</li> })}</ul>
      }
    `, 'PreBuilder4076')
    expect(await mountRows('PreBuilder4076', { rows: ['a'] })).toEqual(['cc'])
  })

  test('a module const named like the generated key parameter renders each keyed row', async () => {
    await load(`
      'use client'
      const __bf_key = '!'
      export function PreKeyNamed4076({ rows }: { rows: string[] }) {
        return <ul>{rows.map((r) => { const label = r + __bf_key; return <li key={r}>{label}</li> })}</ul>
      }
    `, 'PreKeyNamed4076')
    expect(await mountRows('PreKeyNamed4076', { rows: ['a'] })).toEqual(['a!'])
  })
})
