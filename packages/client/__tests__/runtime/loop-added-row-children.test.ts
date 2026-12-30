/**
 * Reactive content passed as a component's children keeps updating in a row
 * the client creates. The server and the client template mark each such slot
 * (`<!--bf:^sN-->`, `<!--bf-cond-start:^sN-->`), which the parent's effect
 * writes through; a `createComponent`-built child must carry the same marks.
 *
 * Each case compiles a `Host`, then mounts it on the client and hydrates the
 * server's HTML. It appends a row with `.add` and relabels every row under the
 * same keys with `.edit`.
 */

import { describe, test, expect, beforeAll, afterAll } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import ts from 'typescript'
import { compileJSX } from '../../../jsx/src/compiler'
import { HonoAdapter } from '../../../adapter-hono/src/adapter'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render'
import { createComponent, flushHydration, rehydrateAll } from '../../src/runtime'

const runtimePath = join(__dirname, '../../src/runtime/index.ts')
const dir = mkdtempSync(join(tmpdir(), 'bf-added-row-'))

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const ROW = `function Row(p: { children?: any }) { return <li>{p.children}</li> }
function Box(p: { children?: any }) { return <em>{p.children}</em> }
function Wrap(p: { children?: any }) { return <Row>{p.children}</Row> }
function Pass(p: { children?: any; 'data-n'?: string }) { return <Row {...p} /> }`

/** `body` is the row for `it`, a `{ id, label }`. */
const host = (body: string) => `${ROW}
export function Host() {
  const [items, setItems] = createSignal([{ id: 1, label: 'a' }])
  const [mark, setMark] = createSignal('.')
  return <section>
    <button className="add" onClick={() => setItems([...items(), { id: 2, label: 'b' }])}>add</button>
    <button className="edit" onClick={() => { setMark('!'); setItems(items().map(it => ({ ...it, label: it.label.toUpperCase() }))) }}>edit</button>
    <ul>{items().map(it => ${body})}</ul>
  </section>
}`

/** Text of each row after mount, after `.add`, and after `.edit`. */
const cases: { name: string; body: string; text: [string[], string[], string[]] }[] = [
  {
    name: 'a text expression',
    body: `<Row key={it.id}>{it.label}</Row>`,
    text: [['a'], ['a', 'b'], ['A', 'B']],
  },
  {
    name: 'expressions among literal text',
    body: `<Row key={it.id}>[{it.label}|{mark()}]</Row>`,
    text: [['[a|.]'], ['[a|.]', '[b|.]'], ['[A|!]', '[B|!]']],
  },
  {
    name: 'an outer signal alone',
    body: `<Row key={it.id}>{mark()}</Row>`,
    text: [['.'], ['.', '.'], ['!', '!']],
  },
  {
    name: 'a text conditional',
    body: `<Row key={it.id}>{mark() === '!' ? it.label : 'x'}</Row>`,
    text: [['x'], ['x', 'x'], ['A', 'B']],
  },
  {
    name: 'an element conditional',
    body: `<Row key={it.id}>{mark() === '!' ? <b>{it.label}</b> : <i>x</i>}</Row>`,
    text: [['x'], ['x', 'x'], ['A', 'B']],
  },
  {
    name: 'a conditional inside a conditional',
    body: `<Row key={it.id}>{mark() === '!' ? (it.id > 1 ? it.label : <b>{it.label}</b>) : null}</Row>`,
    text: [[''], ['', ''], ['A', 'B']],
  },
  {
    name: 'a conditional component child',
    body: `<Row key={it.id}>{mark() === '!' ? <Box>{it.label}</Box> : 'x'}</Row>`,
    text: [['x'], ['x', 'x'], ['A', 'B']],
  },
  {
    name: 'a wrapper that forwards its children',
    body: `<Wrap key={it.id}>{it.label}</Wrap>`,
    text: [['a'], ['a', 'b'], ['A', 'B']],
  },
  {
    name: 'a spread beside the children',
    body: `<Pass key={it.id} {...it}>{it.label}</Pass>`,
    text: [['a'], ['a', 'b'], ['A', 'B']],
  },
  {
    name: 'an element child',
    body: `<Row key={it.id}><b>{it.label}</b></Row>`,
    text: [['a'], ['a', 'b'], ['A', 'B']],
  },
  {
    name: 'a fragment of children',
    body: `<Row key={it.id}><>{it.label}<i>,</i></></Row>`,
    text: [['a,'], ['a,', 'b,'], ['A,', 'B,']],
  },
  {
    name: 'a component nested in a component row',
    body: `<Row key={it.id}><Box>{it.label}</Box></Row>`,
    text: [['a'], ['a', 'b'], ['A', 'B']],
  },
  {
    name: 'a component held by an element row',
    body: `<li key={it.id}><Box>{it.label}</Box></li>`,
    text: [['a'], ['a', 'b'], ['A', 'B']],
  },
  {
    name: 'a component with a component child in a conditional of an element row',
    body: `<li key={it.id}>{it.id > 0 && <Row><Box>{it.label}</Box></Row>}</li>`,
    text: [['a'], ['a', 'b'], ['A', 'B']],
  },
  {
    name: 'a conditional component held by an element row',
    body: `<li key={it.id}>{it.id > 0 && <Box>{it.label}</Box>}</li>`,
    text: [['a'], ['a', 'b'], ['A', 'B']],
  },
]

/** Point the compiled module's runtime import declarations at the runtime source. */
function useRuntimeSource(clientJs: string): string {
  const file = ts.createSourceFile('client.mjs', clientJs, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  let out = clientJs
  for (const statement of [...file.statements].reverse()) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
    const specifier = statement.moduleSpecifier
    if (specifier.text !== '@barefootjs/client/runtime') continue
    out = out.slice(0, specifier.getStart(file)) + JSON.stringify(runtimePath) + out.slice(specifier.getEnd())
  }
  return out
}

const rows = () => [...document.querySelectorAll('ul > li')].map(li => li.textContent)
const click = (name: string) => document.querySelector<HTMLButtonElement>(`button.${name}`)!.click()

function check([mounted, added, edited]: [string[], string[], string[]]): void {
  expect(rows()).toEqual(mounted)
  click('add')
  expect(rows()).toEqual(added)
  click('edit')
  expect(rows()).toEqual(edited)
}

describe('reactive children of a row added on the client', () => {
  for (const [i, c] of cases.entries()) {
    test(c.name, async () => {
      const name = `Added${i}`
      const source = `'use client'\nimport { createSignal } from '@barefootjs/client'\n${host(c.body).replace('function Host(', `function ${name}(`)}`
      const { files, errors } = compileJSX(source, `${name}.tsx`, { adapter: new HonoAdapter() })
      expect(errors.filter(e => e.severity === 'error')).toEqual([])
      const file = join(dir, `${name}.mjs`)
      writeFileSync(file, useRuntimeSource(files.find(f => f.type === 'clientJs')!.content))
      await import(file)

      document.body.innerHTML = ''
      document.body.append(createComponent(name, {}))
      check(c.text)

      document.body.innerHTML = await renderHonoComponent({
        adapter: new HonoAdapter(), source, componentName: name, props: { __instanceId: `${name}_test` },
      })
      rehydrateAll()
      flushHydration()
      check(c.text)
    })
  }
})
