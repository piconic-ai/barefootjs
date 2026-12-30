/**
 * A string or number passed as a component's children keeps updating in a row
 * the client creates. The server and the client template mark each such slot
 * (`<!--bf:^sN-->`), which the parent's effect writes through; a
 * `createComponent`-built child carries the same marks when the types prove
 * every slot among its children plain text.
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
import { createComponent, flushHydration, rehydrateAll, spreadChildProps } from '../../src/runtime'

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
const host = (body: string) => `type Item = { id: number; label: string }
${ROW}
export function Host() {
  const [items, setItems] = createSignal<Item[]>([{ id: 1, label: 'a' }])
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
    body: `<Row key={it.id}><><>{it.label}</>,</></Row>`,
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

/**
 * Only a slot the types prove to be a string or a number is marked. These
 * shapes keep the DOM and the component instances they had without marks: an
 * added row does not follow later writes.
 */
const unmarked: { name: string; body: string; rows: [string[], string[]]; boxes: [number, number] }[] = [
  {
    name: 'an array',
    body: `<Row key={it.id}>{it.tags}</Row>`,
    rows: [['pq', 'pq'], ['PQ', 'pq']],
    boxes: [0, 0],
  },
  {
    name: 'a value of unknown type',
    body: `<Row key={it.id}>{it.extra}</Row>`,
    rows: [['a', 'b'], ['A', 'b']],
    boxes: [0, 0],
  },
  {
    name: 'an element among the children',
    body: `<Row key={it.id}>{it.label}<i>,</i></Row>`,
    rows: [['a,', 'b,'], ['A,', 'b,']],
    boxes: [0, 0],
  },
  {
    name: 'an optional field a row leaves out',
    body: `<Row key={it.id}>{it.note}</Row>`,
    rows: [['n', ''], ['N', '']],
    boxes: [0, 0],
  },
  {
    name: 'a nullable field',
    body: `<Row key={it.id}>{it.hint}</Row>`,
    rows: [['h', ''], ['H', '']],
    boxes: [0, 0],
  },
  {
    name: 'a signal declared wider than its seed',
    body: `<Row key={it.id}>{wide()}</Row>`,
    rows: [['a', 'a'], ['pq', 'a']],
    boxes: [0, 0],
  },
  {
    name: 'a conditional holding a component',
    body: `<Row key={it.id}>{mark() !== '?' ? <Box>{it.label}</Box> : 'x'}</Row>`,
    rows: [['a', 'b'], ['A', 'b']],
    boxes: [1, 1],
  },
]

describe('children that are not proven text are inserted unmarked', () => {
  for (const [i, c] of unmarked.entries()) {
    test(c.name, async () => {
      const name = `Plain${i}`
      const source = `'use client'
import { createSignal } from '@barefootjs/client'
type Item = { id: number; label: string; tags: string[]; extra: unknown; note?: string; hint: string | null }
function Row(p: { children?: any }) { return <li>{p.children}</li> }
function Box(p: { children?: any }) {
  ;(globalThis as any).__boxInits++
  return <em>{p.children}</em>
}
const item = (id: number, label: string): Item => ({ id, label, tags: ['p', 'q'], extra: label, note: id === 1 ? 'n' : undefined, hint: id === 1 ? 'h' : null })
export function ${name}() {
  const [items, setItems] = createSignal<Item[]>([item(1, 'a')])
  const [mark] = createSignal('.')
  const [wide, setWide] = createSignal<unknown>('a')
  return <section>
    <button className="add" onClick={() => setItems([...items(), item(2, 'b')])}>add</button>
    <button className="edit" onClick={() => { setWide(['p', 'q']); setItems(items().map(it => ({ ...it, label: it.label.toUpperCase(), extra: it.label.toUpperCase(), tags: ['P', 'Q'], note: it.note?.toUpperCase(), hint: it.hint && it.hint.toUpperCase() }))) }}>edit</button>
    <ul>{items().map(it => ${c.body})}</ul>
  </section>
}`
      const { files, errors } = compileJSX(source, `${name}.tsx`, { adapter: new HonoAdapter() })
      expect(errors.filter(e => e.severity === 'error')).toEqual([])
      const file = join(dir, `${name}.mjs`)
      writeFileSync(file, useRuntimeSource(files.find(f => f.type === 'clientJs')!.content))
      await import(file)

      document.body.innerHTML = ''
      document.body.append(createComponent(name, {}))
      ;(globalThis as any).__boxInits = 0
      click('add')
      expect(rows()).toEqual(c.rows[0])
      const added = (globalThis as any).__boxInits
      click('edit')
      expect(rows()).toEqual(c.rows[1])
      expect([added, (globalThis as any).__boxInits]).toEqual(c.boxes)
    })
  }

  test('the insertion getter comes from the layer that supplies children', () => {
    const file = `'use client'\nexport function Holder(props: { children?: any }) { return <p>{props.children}</p> }`
    const { files } = compileJSX(file, 'Holder.tsx', { adapter: new HonoAdapter() })
    const path = join(dir, 'Holder.mjs')
    writeFileSync(path, useRuntimeSource(files.find(f => f.type === 'clientJs')!.content))
    return import(path).then(() => {
      const forwarded = Object.defineProperty(
        { get children() { return 'OLD' } },
        Symbol.for('bf.mountChildren'),
        { get: () => 'OLD' },
      )
      const overridden = [
        spreadChildProps(() => forwarded, { get children() { return 'NEW' } }),
        // A spread copies the getter's value, not the getter.
        spreadChildProps(() => ({ ...forwarded, children: 'NEW' })),
        { ...forwarded, get children() { return 'NEW' } },
      ]
      document.body.innerHTML = ''
      for (const props of overridden) document.body.append(createComponent('Holder', props))
      expect(document.body.textContent).toBe('NEWNEWNEW')
      document.body.innerHTML = ''
      document.body.append(createComponent('Holder', spreadChildProps(() => forwarded)))
      expect(document.body.textContent).toBe('OLD')
    })
  })
})

describe('the insertion getter', () => {
  async function load(name: string, source: string) {
    const { files, errors } = compileJSX(source, `${name}.tsx`, { adapter: new HonoAdapter() })
    expect(errors.filter(e => e.severity === 'error')).toEqual([])
    const file = join(dir, `${name}.mjs`)
    writeFileSync(file, useRuntimeSource(files.find(f => f.type === 'clientJs')!.content))
    await import(file)
  }

  test('a spread of the props does not copy it', async () => {
    await load('Copied', `'use client'
import { createSignal } from '@barefootjs/client'
function Row(p: { children?: any; id?: number }) {
  const copy = { ...p }
  ;(globalThis as any).__symbols.push(Object.getOwnPropertySymbols(copy).length)
  return <li>{p.children}</li>
}
export function Copied(props: { rows: { id: number; label: string }[] }) {
  const [items, setItems] = createSignal<{ id: number; label: string }[]>([])
  return <section>
    <button className="add" onClick={() => setItems(props.rows)}>add</button>
    <ul>{items().map(it => <Row key={it.id} {...it}>{it.label}</Row>)}</ul>
  </section>
}`)
    ;(globalThis as any).__symbols = []
    document.body.innerHTML = ''
    document.body.append(createComponent('Copied', { rows: [{ id: 1, label: 'a' }] }))
    click('add')
    expect(rows()).toEqual(['a'])
    expect((globalThis as any).__symbols).toEqual([0])
  })

  test('deeply nested components compile once per level', () => {
    const depth = 24
    const tree = `${'<Box>'.repeat(depth)}{it}${'</Box>'.repeat(depth)}`
    const { errors } = compileJSX(`'use client'
import { createSignal } from '@barefootjs/client'
function Box(p: { children?: any }) { return <em>{p.children}</em> }
export function Deep() {
  const [items] = createSignal<string[]>([])
  return <ul>{items().map(it => <li key={it}>${tree}</li>)}</ul>
}`, 'Deep.tsx', { adapter: new HonoAdapter() })
    expect(errors.filter(e => e.severity === 'error')).toEqual([])
  }, 10_000)
})

describe('static text beside a marked slot is literal', () => {
  // `&lt;` decodes to `<`; the rest is as typed. U+2028 is a JSX text character.
  const typed = `it label "d" 's' \\n \\\\ \` \$& &lt;/script&gt; &lt;!-- \u2028 `
  const literal = `it label "d" 's' \\n \\\\ \` \$& </script> <!-- \u2028 `

  for (const [i, [shape, param, body]] of ([
    ['a plain row binding', 'it', `<Row key={it.id}>${typed}{it.label}</Row>`],
    ['a destructured row binding', '{ id, label }', `<Row key={id}>${typed}{label}</Row>`],
    ['a fragment', 'it', `<Row key={it.id}><>${typed}{it.label}</></Row>`],
  ] as const).entries()) {
    test(shape, async () => {
      const name = `Literal${i}`
      const source = `'use client'
import { createSignal } from '@barefootjs/client'
type Item = { id: number; label: string }
function Row(p: { children?: any }) { return <li>{p.children}</li> }
export function ${name}() {
  const [items, setItems] = createSignal<Item[]>([])
  return <section>
    <button className="add" onClick={() => setItems([{ id: 1, label: 'a' }])}>add</button>
    <button className="edit" onClick={() => setItems([{ id: 1, label: 'A' }])}>edit</button>
    <ul>{items().map((${param}) => ${body})}</ul>
  </section>
}`
      const { files, errors } = compileJSX(source, `${name}.tsx`, { adapter: new HonoAdapter() })
      expect(errors.filter(e => e.severity === 'error')).toEqual([])
      const clientJs = files.find(f => f.type === 'clientJs')!.content
      expect(clientJs).toContain('bf.mountChildren')
      const parsed = ts.transpileModule(clientJs, { reportDiagnostics: true, fileName: 'x.js', compilerOptions: { allowJs: true } })
      expect(parsed.diagnostics).toEqual([])
      const file = join(dir, `${name}.mjs`)
      writeFileSync(file, useRuntimeSource(clientJs))
      await import(file)

      document.body.innerHTML = ''
      document.body.append(createComponent(name, {}))
      click('add')
      expect(rows()).toEqual([`${literal}a`])
      click('edit')
      expect(rows()).toEqual([`${literal}A`])
    })
  }
})
