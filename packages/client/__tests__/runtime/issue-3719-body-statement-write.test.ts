/**
 * Runtime checks for #3719: the reads of a binding a component-body
 * statement writes that the compiler accepts show, on a client mount, what
 * JavaScript shows.
 *
 * - a `/* @client *\/` read (the escape `checkStatementWrites`'s BF101 names)
 *   and a value handed to a child component as a prop are read after init
 *   ran the statement: the written value;
 * - a memo declared before the statement keeps the value from before it;
 * - a read of another member of the props object than the written one.
 *
 * Compiles each component, registers it through the real runtime's
 * `hydrate`, mounts it with `createComponent` and reads the DOM.
 */

import { describe, test, expect, beforeAll, beforeEach, spyOn } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import ts from 'typescript'
import { compileJSX } from '../../../jsx/src/compiler'
import { TestAdapter } from '../../../jsx/src/adapters/test-adapter'
import type { TemplateAdapter } from '../../../jsx/src/adapters/interface'
import { CSRAdapter } from '../../src/csr-adapter'
import { writeFileSync, unlinkSync, mkdtempSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'

import { fixture as aliasClosure } from '../../../adapter-tests/fixtures/body-statement-write-aliased-closure-reassigned'
import { fixture as childProp } from '../../../adapter-tests/fixtures/body-statement-write-child-prop'
import { fixture as seedOrder } from '../../../adapter-tests/fixtures/body-statement-reassign-seed-order'

beforeAll(() => {
  if (typeof window === 'undefined') {
    GlobalRegistrator.register()
  }
})

const runtimePath = join(__dirname, '../../src/runtime/index.ts')

/**
 * Point the compiled module's runtime import at the runtime source and drop
 * its side-effect child-marker imports (`import '/* @bf-child:X *\/'`): a
 * walk of the module's top-level `ImportDeclaration`s, edited by span.
 */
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

async function mount(
  source: string, name: string, props: Record<string, unknown> = {}, adapter: TemplateAdapter = new TestAdapter(),
): Promise<Element> {
  const result = compileJSX(source, `${name}.tsx`, { adapter })
  const errors = result.errors.filter(e => e.severity === 'error')
  if (errors.length > 0) {
    throw new Error(`Compilation errors in ${name}:\n${errors.map(e => e.message).join('\n')}`)
  }
  const clientJs = result.files.find(f => f.type === 'clientJs')?.content
  if (!clientJs) throw new Error('No client JS emitted')

  const rewritten = relinkRuntime(clientJs)
  const dir = mkdtempSync(join(tmpdir(), 'bf-3719-'))
  const file = join(dir, `${name}.mjs`)
  writeFileSync(file, rewritten)
  try {
    await import(file)
  } finally {
    try { unlinkSync(file) } catch {}
  }
  const { createComponent } = await import('../../src/runtime')
  const el = createComponent(name, props) as Element
  document.body.appendChild(el)
  return el
}

describe('#3719: reads of a binding a body statement writes, on a client mount', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  test('[body-statement-write-aliased-closure-reassigned] a real client click reads 2', async () => {
    const el = await mount(aliasClosure.source, 'BodyStatementWriteAliasedClosureReassigned')
    expect(el.textContent).toBe('n')
    const log = spyOn(console, 'log').mockImplementation(() => {})
    try {
      ;(el as HTMLButtonElement).click()
      expect(log.mock.calls).toEqual([[2]])
    } finally {
      log.mockRestore()
    }
  })

  test('[body-statement-reassign-seed-order] a real client mount preserves both sets of snapshots', async () => {
    const el = await mount(seedOrder.source, 'BodyStatementReassignSeedOrder', { initial: 7 })
    expect(el.textContent).toBe('7/7/7/8/8/8')
  })

  test('a /* @client */ text and attribute read see the written value', async () => {
    const el = await mount(
      `
      'use client'
      export function StatementWriteClientRead() {
        const local = ['y']
        local.push('z')
        return <p data-n={/* @client */ local.length}>{/* @client */ local.length}</p>
      }
    `,
      'StatementWriteClientRead',
    )
    expect(el.textContent).toBe('2')
    expect(el.getAttribute('data-n')).toBe('2')
  })

  test('a memo declared before the statement keeps the value from before it', async () => {
    const el = await mount(
      `
      'use client'
      import { createMemo } from '@barefootjs/client'
      export function StatementWriteEarlierMemo(props: { b?: string[] }) {
        const { b: local = ['y'] } = props
        const n = createMemo(() => local.length)
        local.push('z')
        return <p>{n()}</p>
      }
    `,
      'StatementWriteEarlierMemo',
    )
    expect(el.textContent).toBe('1')
  })

  test('a read of another props member than the written one renders it', async () => {
    const el = await mount(
      `
      'use client'
      export function StatementWriteOtherMember(props: { items: string[]; title: string }) {
        props.items.push('z')
        return <p title={props.title}>{props.title}</p>
      }
    `,
      'StatementWriteOtherMember',
      { items: ['y'], title: 'T' },
    )
    expect(el.textContent).toBe('T')
    expect(el.getAttribute('title')).toBe('T')
  })

  test('a child handed the binding as a prop renders the written value', async () => {
    const el = await mount(
      `
      'use client'
      function StatementWriteKid(props: { items: string[] }) {
        return <i>{props.items.length}</i>
      }
      export function StatementWriteParent() {
        const items = ['y']
        items.push('z')
        return <div><StatementWriteKid items={items} /></div>
      }
    `,
      'StatementWriteParent',
      {},
      Object.assign(new TestAdapter(), { emitsTemplates: false }),
    )
    expect(el.querySelector('i')?.textContent).toBe('2')
  })

  test('[body-statement-write-child-prop] a production CSR compile mounts the written value', async () => {
    const el = await mount(childProp.source, 'BodyStatementWriteChildProp', {}, new CSRAdapter())
    expect(el.querySelector('i')?.textContent).toBe('2')
  })
})
