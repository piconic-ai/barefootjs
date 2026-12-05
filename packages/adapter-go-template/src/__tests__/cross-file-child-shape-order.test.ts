/**
 * A parent's Go output must not depend on which of a build's files compiled
 * first (#3753).
 *
 * `@barefootjs/vite` compiles every discovered component onto ONE adapter,
 * in file-name order, with real absolute paths and no shape pre-pass. This
 * compiles files on disk the same way, in every order, and compares each
 * file's output. Before the fix, `<CheckIcon data-slot=...>` lost its
 * `data-slot` whenever `icon.tsx` compiled after its parent (always, for an
 * icon file declaring one component), and a parent wrote a child's Input
 * field through `bf.Coerce` or not depending on the order.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'

const root = mkdtempSync(join(tmpdir(), 'bf-go-shape-order-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

let projectCount = 0
/** Write `files` (name → source) into a fresh directory; returns name → absolute path. */
function project(files: Record<string, string>): Record<string, string> {
  const dir = join(root, String(projectCount++))
  mkdirSync(dir)
  const paths: Record<string, string> = {}
  for (const [name, source] of Object.entries(files)) {
    paths[name] = join(dir, name)
    writeFileSync(paths[name], source)
  }
  return paths
}

/** Template, types and diagnostics of every file, compiled in `order` on one adapter. */
function compileInOrder(files: Record<string, string>, paths: Record<string, string>, order: string[]): Record<string, string> {
  const adapter = new GoTemplateAdapter()
  const out: Record<string, string> = {}
  for (const name of order) {
    const result = compileJSX(files[name], paths[name], { adapter, siblingTemplatesRegistered: true })
    const emitted = result.files.filter(f => f.type === 'markedTemplate' || f.type === 'types').map(f => f.content)
    // A random scope-id suffix differs from run to run.
    out[name] = [...emitted, ...result.errors.map(e => `${e.code} ${e.message}`)].join('\n').replace(/_[A-Za-z0-9]{6}"/g, '_RAND"')
  }
  return out
}

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items]
  return items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map(rest => [item, ...rest]))
}

/** Compile `files` in every order; assert each file's output is the same, and return it. */
function expectOrderIndependent(files: Record<string, string>): Record<string, string> {
  const paths = project(files)
  const [first, ...rest] = permutations(Object.keys(files)).map(order => compileInOrder(files, paths, order))
  for (const other of rest) expect(other).toEqual(first)
  return first
}

const box = `
import { CheckIcon } from './icon'
export function Box() {
  return <span><CheckIcon data-slot="indicator" /></span>
}
`
const checkIcon = `
type IconProps = { size?: string; [key: string]: unknown }
export function CheckIcon({ size, ...props }: IconProps) {
  return <svg data-size={size} {...props}><path d="M0" /></svg>
}
`
const plusIcon = `
export function PlusIcon({ size, ...props }: { size?: string; [key: string]: unknown }) {
  return <svg data-size={size} {...props}><path d="M1" /></svg>
}
`

describe('a cross-file child shape does not depend on compile order (#3753)', () => {
  test('an attribute a child collects in its rest bag reaches the bag, from a one-component file', () => {
    const out = expectOrderIndependent({ 'box.tsx': box, 'icon.tsx': checkIcon })
    expect(out['box.tsx']).toContain('Props: map[string]any{"data-slot": "indicator"},')
  })

  test('an attribute a child collects in its rest bag reaches the bag, from a two-component file', () => {
    const out = expectOrderIndependent({ 'box.tsx': box, 'icon.tsx': checkIcon + plusIcon })
    expect(out['box.tsx']).toContain('Props: map[string]any{"data-slot": "indicator"},')
  })

  test('a props spread forwarded through a middle child compiles the same in every order', () => {
    const out = expectOrderIndependent({
      'root.tsx': `
import { Mid } from './mid'
export function Root(props: { label?: string | null; tone?: string }) {
  return <div><Mid {...props} /></div>
}
`,
      'mid.tsx': `
import { Tag } from './tag'
export function Mid(props: { label?: string | null; tone?: string }) {
  return <p><Tag label="first" {...props} /></p>
}
`,
      'tag.tsx': `
export function Tag(props: { label?: string | null; tone?: string }) {
  return <b data-tone={props.tone}>{props.label ?? 'fallback'}</b>
}
`,
    })
    for (const name of ['root.tsx', 'mid.tsx', 'tag.tsx']) expect(out[name]).not.toContain('BF101')
    expect(out['mid.tsx']).toContain('if input.Label.Passed() { return input.Label }; return "first"')
  })

  test('a plain child field is written as it is in every order', () => {
    const out = expectOrderIndependent({
      'middle.tsx': `
import { Leaf } from './leaf'
export function Middle(props: { label: string }) {
  return <div><Leaf text={props.label} /></div>
}
`,
      'leaf.tsx': `
export function Leaf(props: { text: string }) {
  return <span>{props.text}</span>
}
`,
    })
    expect(out['middle.tsx']).toContain('Text: in.Label,')
  })

  // A row component rendered from an already-built instance is rebuilt per
  // row (`bf_reprops`) when a per-row prop feeds something only its
  // constructor computes. Whether it has a rebuilder used to be known only
  // once its own types had been generated on the same adapter after its
  // shape was registered, which no order of a cross-file build provides.
  const rowPage = `
'use client'
import { Row } from './row'
type Item = { id: string; label: string; n: number }
export function Page({ items }: { items: Item[] }) {
  return <ul>{items.map(item => <Row key={item.id} n={item.n}><b>{item.label}</b></Row>)}</ul>
}
`
  const row = `
'use client'
import { RowCounter } from './row-counter'
export function Row({ n, children }: { n: number; children?: any }) {
  return <li>{children}<RowCounter initial={n} /></li>
}
`
  const rowCounter = `
'use client'
import { createSignal } from '@barefootjs/client'
export function RowCounter(props: { initial: number }) {
  const [count, setCount] = createSignal(props.initial)
  return <button onClick={() => setCount(c => c + 1)}>{count()}</button>
}
`

  test('a row component that hands a per-row prop to its own child is rebuilt per row in every order', () => {
    const out = expectOrderIndependent({ 'page.tsx': rowPage, 'row.tsx': row, 'row-counter.tsx': rowCounter })
    for (const name of ['page.tsx', 'row.tsx', 'row-counter.tsx']) expect(out[name]).not.toContain('BF101')
    expect(out['page.tsx']).toContain('(bf_reprops "Row" .RowProps "N" .N)')
    expect(out['page.tsx']).toContain('bf.RegisterReprops("Row", ')
    // Six orders of three client components.
  }, 30_000)

  test('a component in an element row that seeds a signal from a per-row prop is rebuilt per row in every order', () => {
    const out = expectOrderIndependent({
      'list.tsx': `
'use client'
import { RowCounter } from './row-counter'
type Item = { id: string; n: number }
export function List({ items }: { items: Item[] }) {
  return <ul>{items.map(item => <li key={item.id}><RowCounter initial={item.n} /></li>)}</ul>
}
`,
      'row-counter.tsx': rowCounter,
    })
    expect(out['list.tsx']).not.toContain('BF101')
    expect(out['list.tsx']).toContain('(bf_reprops "RowCounter" $.RowCounterSlot0 "Initial" .N)')
  })

  test('a same-file row component declared after its parent is rebuilt per row too', () => {
    const source = `
'use client'
import { createSignal } from '@barefootjs/client'
type Item = { id: string; n: number }
export function List({ items }: { items: Item[] }) {
  return <ul>{items.map(item => <li key={item.id}><Counter initial={item.n} /></li>)}</ul>
}
function Counter(props: { initial: number }) {
  const [count, setCount] = createSignal(props.initial)
  return <button onClick={() => setCount(c => c + 1)}>{count()}</button>
}
`
    const result = compileJSX(source, project({ 'list.tsx': source })['list.tsx'], { adapter: new GoTemplateAdapter() })
    expect(result.errors).toEqual([])
    const template = result.files.find(f => f.type === 'markedTemplate')?.content ?? ''
    expect(template).toContain('(bf_reprops "Counter" ')
  })

  test('a parent compiled again reads the child as it is now, not as it was first read', () => {
    const files = { 'box.tsx': box, 'icon.tsx': checkIcon }
    const paths = project(files)
    const adapter = new GoTemplateAdapter()
    const compileBox = () =>
      compileJSX(box, paths['box.tsx'], { adapter, siblingTemplatesRegistered: true }).files.find(f => f.type === 'types')?.content ?? ''
    expect(compileBox()).toContain('"data-slot": "indicator"')
    // The child no longer collects undeclared props.
    writeFileSync(paths['icon.tsx'], `
export function CheckIcon({ size }: { size?: string }) {
  return <svg data-size={size}><path d="M0" /></svg>
}
`)
    expect(compileBox()).not.toContain('"data-slot": "indicator"')
  })

  test('a parent compiled again reads whether a row component can still be rebuilt per row', () => {
    const files = { 'page.tsx': rowPage, 'row.tsx': row, 'row-counter.tsx': rowCounter }
    const paths = project(files)
    const compilePage = (adapter: GoTemplateAdapter) => {
      const result = compileJSX(rowPage, paths['page.tsx'], { adapter, siblingTemplatesRegistered: true })
      const template = result.files.find(f => f.type === 'markedTemplate')?.content ?? ''
      return { rebuilt: template.includes('bf_reprops "Row"'), codes: result.errors.map(e => e.code) }
    }
    const adapter = new GoTemplateAdapter()
    expect(compilePage(adapter)).toEqual({ rebuilt: true, codes: [] })
    // The row component now collects undeclared props, which a rebuilder
    // can't carry.
    writeFileSync(paths['row.tsx'], `
'use client'
import { RowCounter } from './row-counter'
export function Row({ n, children, ...rest }: { n: number; children?: any; [key: string]: unknown }) {
  return <li {...rest}>{children}<RowCounter initial={n} /></li>
}
`)
    const fresh = compilePage(new GoTemplateAdapter())
    expect(fresh).toEqual({ rebuilt: false, codes: ['BF101'] })
    expect(compilePage(adapter)).toEqual(fresh)
  })

  test('a parent compiled again no longer sees a dependency the row component dropped', () => {
    const page = `
import { Row } from './row'
type Item = { id: string; n: number }
export function Page({ items }: { items: Item[] }) {
  return <ul>{items.map(item => <li key={item.id}><Row n={item.n} /></li>)}</ul>
}
`
    const rowWith = (second: string) => `
export function Row({ n, second = ${second}, ...rest }: { n: number; second?: number; [key: string]: unknown }) {
  return <p {...rest}>{n}/{second}</p>
}
`
    const paths = project({ 'page.tsx': page, 'row.tsx': rowWith('n') })
    const codes = (adapter: GoTemplateAdapter) =>
      compileJSX(page, paths['page.tsx'], { adapter, siblingTemplatesRegistered: true }).errors.map(e => e.code)
    const adapter = new GoTemplateAdapter()
    // The default reads the per-row `n`, and a rest object rules out a rebuild.
    expect(codes(adapter)).toEqual(['BF101'])
    writeFileSync(paths['row.tsx'], rowWith('9'))
    expect(codes(new GoTemplateAdapter())).toEqual([])
    expect(codes(adapter)).toEqual([])
  })

  test("reading a child's shape keeps the parent's private-component registry keys file-scoped", () => {
    // The parent's non-exported `Helper` is registered under a file-scoped
    // key. Reading `icon.tsx` from inside the parent's `generate()` compiles
    // that file; the parent's client JS, emitted afterwards, must still see
    // the parent's scope, whether the child's shape is cached or not.
    const files = {
      'icon.tsx': `'use client'\nexport function Icon() { return <svg /> }\n`,
      'page.tsx': `'use client'
import { Icon } from './icon'
function Helper() { return <b>private</b> }
export function Page() { return <div><Helper /><Icon /></div> }
`,
    }
    const paths = project(files)
    const adapter = new GoTemplateAdapter()
    const clientJs = () => {
      const result = compileJSX(files['page.tsx'], paths['page.tsx'], { adapter, siblingTemplatesRegistered: true })
      expect(result.errors).toEqual([])
      return result.files.filter(f => f.type === 'clientJs').map(f => f.content).join('\n')
    }
    const cold = clientJs()
    const warm = clientJs()
    expect(cold).toBe(warm)
    expect(cold).toContain('Helper__')
    expect(cold).not.toContain("hydrate('Helper',")
    expect(cold).not.toContain("renderChild('Helper',")
  })
})

// A child in another file whose constructor derives a field from a prop the
// parent overrides per loop row: the parent calls its props rebuilder
// (`bf_reprops`). Whether the child has one used to be recorded only when its
// types were generated with its shape already registered, which a file-by-file
// build never did for a child in another file, so the parent was refused
// (BF101) in every order.
const rowCounter = `
'use client'
import { createSignal } from '@barefootjs/client'
export function RowCounter(props: { label: string; initial?: number }) {
  const [count, setCount] = createSignal(props.initial ?? 0)
  return <button onClick={() => setCount(n => n + 1)}>{props.label}:{count()}</button>
}
`
const rowList = `
'use client'
import { createSignal } from '@barefootjs/client'
import { RowCounter } from './row-counter'
type Row = { id: string; label: string; n: number }
export function RowList(props: { rows: Row[] }) {
  const [rows] = createSignal<Row[]>(props.rows)
  return <ul>{rows().map(row => <li key={row.id}><RowCounter label={row.label} initial={row.n} /></li>)}</ul>
}
`

describe('a cross-file child rebuilt per loop row', () => {
  test('the parent calls its rebuilder in every compile order', () => {
    const out = expectOrderIndependent({ 'row-list.tsx': rowList, 'row-counter.tsx': rowCounter })
    expect(out['row-list.tsx']).not.toContain('BF101')
    expect(out['row-list.tsx']).toContain('(bf_reprops "RowCounter" $.RowCounterSlot')
    // The rebuilder lands in the parent's type block, as for a same-file child.
    expect(out['row-list.tsx']).toContain('bf.RegisterReprops("RowCounter"')
  })

  test('a parent compiled again takes the rebuilder of the child as it is now', () => {
    // One adapter for the whole build, as in a dev server: the child's prop
    // is renamed, then the parent is compiled again.
    const before = { 'row-list.tsx': rowList, 'row-counter.tsx': rowCounter }
    const after = {
      'row-list.tsx': rowList.replace('initial={row.n}', 'start={row.n}'),
      'row-counter.tsx': rowCounter.replaceAll('initial', 'start'),
    }
    const paths = project(before)
    const adapter = new GoTemplateAdapter()
    const compile = (on: GoTemplateAdapter, files: Record<string, string>) => {
      const result = compileJSX(files['row-list.tsx'], paths['row-list.tsx'], { adapter: on, siblingTemplatesRegistered: true })
      expect(result.errors).toEqual([])
      return result.files.filter(f => f.type === 'types').map(f => f.content).join('\n').replace(/_[A-Za-z0-9]{6}"/g, '_RAND"')
    }
    expect(compile(adapter, before)).toContain('in.Initial')
    for (const [name, source] of Object.entries(after)) writeFileSync(paths[name], source)
    const again = compile(adapter, after)
    expect(again).toContain('in.Start')
    expect(again).not.toContain('Initial')
    expect(again).toBe(compile(new GoTemplateAdapter(), after))
  })

  test('a child that stops being rebuildable loses its rebuilder on the next compile', () => {
    const before = { 'row-list.tsx': rowList, 'row-counter.tsx': rowCounter }
    // A rest bag makes the child ineligible (`recordRepropsSpec`).
    const restCounter = rowCounter
      .replace('props: { label: string; initial?: number }', '{ label, initial, ...rest }: { label: string; initial?: number; title?: string }')
      .replace('props.initial ?? 0', 'initial ?? 0')
      .replace('<button onClick', '<button {...rest} onClick')
      .replace('{props.label}', '{label}')
    const paths = project(before)
    const adapter = new GoTemplateAdapter()
    const compile = (on: GoTemplateAdapter) => {
      const result = compileJSX(rowList, paths['row-list.tsx'], { adapter: on, siblingTemplatesRegistered: true })
      const emitted = result.files.filter(f => f.type === 'markedTemplate' || f.type === 'types').map(f => f.content)
      return [...emitted, ...result.errors.map(e => `${e.code} ${e.message}`)].join('\n').replace(/_[A-Za-z0-9]{6}"/g, '_RAND"')
    }
    expect(compile(adapter)).toContain('bf.RegisterReprops("RowCounter"')
    writeFileSync(paths['row-counter.tsx'], restCounter)
    const again = compile(adapter)
    expect(again).not.toContain('bf.RegisterReprops("RowCounter"')
    expect(again).toBe(compile(new GoTemplateAdapter()))
  })
})
