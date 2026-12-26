/**
 * A string passed as the `children` attribute (`<Box children={s} />`)
 * renders as text on every client path, and JSX children render as markup on
 * the same paths, as the server renders both.
 *
 * Each case compiles a `Host`, then checks three DOMs built by the real
 * runtime: a client mount, the server's HTML after hydration, and both again
 * after the `.go` buttons are clicked. An element marked `text` must hold
 * exactly the string and no element; one marked `jsx` must hold its `<i>`.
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
const S = '<b>x</b> & y'
const NEXT = '<u>n</u>'
const dir = mkdtempSync(join(tmpdir(), 'bf-children-text-'))

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** `Text` / `Jsx` are the same component, told apart by what the caller passes. */
const BOXES = `
function Text(props: { children?: any }) { return <div className="text">{props.children}</div> }
function Jsx(props: { children?: any }) { return <div className="jsx">{props.children}</div> }
`
interface Case {
  name: string
  source: string
  /** What the `text` elements hold after a mount, and after the click. */
  text: string[]
  after?: string[]
  /** How many `jsx` elements there are after a mount, and after the click. */
  jsx: number
  jsxAfter?: number
}

const cases: Case[] = [
  {
    name: 'the initial template',
    source: `${BOXES}
      export function Host(props: { s: string }) {
        return <section><Text children={props.s} /><Text children="${S}" /><Jsx><i>j</i></Jsx><Jsx><i>{props.s}</i> t</Jsx></section>
      }`,
    text: [S, S], jsx: 2,
  },
  {
    name: 'an array',
    source: `${BOXES}
      export function Host(props: { s: string }) {
        return <section><Text children={[props.s, 1, null, false, ['y']]} /><Jsx>{props.s}<i>j</i></Jsx></section>
      }`,
    text: [`${S}1y`], jsx: 1,
  },
  {
    name: 'a wrapper that forwards its children',
    source: `${BOXES}
      function AsAttr(props: { children?: any }) { return <Text children={props.children} /> }
      function AsJsx(props: { children?: any }) { return <Text>{props.children}</Text> }
      function Spread(props: { children?: any }) { return <Text {...props} /> }
      function Twice(props: { children?: any }) { return <AsAttr><>{props.children}</></AsAttr> }
      function JAttr(props: { children?: any }) { return <Jsx children={props.children} /> }
      function JJsx(props: { children?: any }) { return <Jsx>{props.children}</Jsx> }
      function JSpread(props: { children?: any }) { return <Jsx {...props} /> }
      export function Host(props: { s: string }) {
        return <section>
          <AsAttr children={props.s} /><AsJsx children={props.s} /><Spread children={props.s} /><Twice children={props.s} />
          <JAttr><i>1</i></JAttr><JJsx><i>2</i></JJsx><JSpread><i>3</i></JSpread>
        </section>
      }`,
    text: [S, S, S, S], jsx: 3,
  },
  {
    name: 'a fallback read and a renamed binding',
    source: `
      function Or(props: { children?: any }) { return <div className="text">{props.children ?? 'none'}{props.children || 'none'}</div> }
      function Kids({ children: kids }: { children?: any }) { return <div className="text">{kids}</div> }
      function JOr(props: { children?: any }) { return <div className="jsx">{props.children ?? 'none'}</div> }
      function JKids({ children: kids }: { children?: any }) { return <div className="jsx">{kids}</div> }
      export function Host(props: { s: string }) {
        return <section><Or children={props.s} /><Kids children={props.s} /><Or /><JOr><i>1</i></JOr><JKids><i>2</i></JKids></section>
      }`,
    text: [S + S, S, 'nonenone'], jsx: 2,
  },
  {
    name: 'a signal and a memo that hold the string',
    source: `
      function Sig(props: { children?: any }) { const [v] = createSignal(props.children); return <div className="text">{v()}</div> }
      function Mem(props: { children?: any }) { const v = createMemo(() => props.children ?? 'none'); return <div className="text">{v()}</div> }
      export function Host(props: { s: string }) { return <section><Sig children={props.s} /><Mem children={props.s} /></section> }`,
    text: [S, S], jsx: 0,
  },
  {
    name: 'an arm the caller opens',
    source: `${BOXES}
      export function Host(props: { s: string }) {
        const [open, setOpen] = createSignal(false)
        return <section>
          <button className="go" onClick={() => setOpen(true)}>open</button>
          {open() ? <Text children={props.s} /> : null}
          {open() ? <Jsx>{props.s}<i>j</i></Jsx> : null}
        </section>
      }`,
    text: [], after: [S], jsx: 0, jsxAfter: 1,
  },
  {
    name: 'an arm the component itself opens',
    source: `
      function Panel(props: { children?: any }) {
        const [open, setOpen] = createSignal(false)
        return <section><button className="go" onClick={() => setOpen(true)}>open</button>{open() ? <div className="text">{props.children}</div> : null}</section>
      }
      export function Host(props: { s: string }) { return <section><Panel children={props.s} /></section> }`,
    text: [], after: [S], jsx: 0,
  },
  {
    name: 'a loop row that is the component',
    source: `${BOXES}
      export function Host(props: { s: string }) {
        const [rows, setRows] = createSignal([props.s])
        return <section>
          <button className="go" onClick={() => setRows([...rows(), '${NEXT}'])}>add</button>
          <div>{rows().map(row => <Text key={row} children={row} />)}</div>
          <div>{rows().map(row => <Text key={row}>{row}</Text>)}</div>
          <div>{rows().map(row => <Jsx key={row}><i>j</i> {row}</Jsx>)}</div>
        </section>
      }`,
    text: [S, S], after: [S, NEXT, S, NEXT], jsx: 1, jsxAfter: 2,
  },
  {
    name: 'a loop row that holds the component',
    source: `${BOXES}
      export function Host(props: { s: string }) {
        const [rows, setRows] = createSignal([props.s])
        return <section>
          <button className="go" onClick={() => setRows([...rows(), '${NEXT}'])}>add</button>
          <ul>{rows().map(row => <li key={row}><Text children={row} /><Text>{row}</Text><Jsx><i>{row}</i></Jsx></li>)}</ul>
        </section>
      }`,
    text: [S, S], after: [S, S, NEXT, NEXT], jsx: 1, jsxAfter: 2,
  },
  {
    name: 'a JSX-valued prop that mixes text and an element',
    source: `
      function Card(props: { header?: any }) { return <div className="jsx">{props.header}</div> }
      function Plain(props: { header?: any }) { return <div className="text">{props.header}</div> }
      export function Host(props: { s: string }) {
        return <section><Plain header={props.s} /><Card header={<>{props.s}<i>j</i></>} /></section>
      }`,
    text: [S], jsx: 1,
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

async function register(name: string, source: string): Promise<string> {
  const full = `'use client'\nimport { createSignal, createMemo } from '@barefootjs/client'\n${source}`
  const { files, errors } = compileJSX(full, `${name}.tsx`, { adapter: new HonoAdapter() })
  expect(errors.filter(e => e.severity === 'error')).toEqual([])
  const clientJs = files.find(f => f.type === 'clientJs')!.content
  const file = join(dir, `${name}.mjs`)
  writeFileSync(file, useRuntimeSource(clientJs))
  await import(file)
  return full
}

const texts = () => [...document.querySelectorAll('.text')].map(el => {
  expect(el.children.length).toBe(0)
  return el.textContent ?? ''
})
const jsx = () => [...document.querySelectorAll('.jsx')].map(el => el.querySelectorAll('i').length)

function check(c: Case): void {
  expect(texts()).toEqual(c.text)
  expect(jsx()).toEqual(Array(c.jsx).fill(1))
  if (c.after === undefined) return
  for (const button of document.querySelectorAll<HTMLButtonElement>('button.go')) button.click()
  expect(texts()).toEqual(c.after)
  expect(jsx()).toEqual(Array(c.jsxAfter ?? c.jsx).fill(1))
  // A string beside an element in JSX children is text too.
  expect(document.querySelectorAll('.jsx b, .jsx u').length).toBe(0)
}

describe('a string passed as children is text, JSX children are markup', () => {
  for (const [i, c] of cases.entries()) {
    test(c.name, async () => {
      const name = `Host${i}`
      const source = await register(name, c.source.replace('function Host(', `function ${name}(`))

      document.body.innerHTML = ''
      document.body.append(createComponent(name, { s: S }))
      check(c)

      document.body.innerHTML = await renderHonoComponent({
        adapter: new HonoAdapter(), source, componentName: name, props: { s: S, __instanceId: `${name}_test` },
      })
      rehydrateAll()
      flushHydration()
      check(c)
    })
  }

  test('elements a .map() preamble builds stay markup as the children of a new row', async () => {
    await register('Built', `${BOXES}
      export function Built(props: { s: string }) {
        const [rows, setRows] = createSignal<string[]>([])
        return <section>
          <button className="go" onClick={() => setRows([props.s])}>add</button>
          <ul>{rows().map(row => {
            const cells = []
            for (const c of ['1', '2']) cells.push(<i>{row}{c}</i>)
            return <li key={row}><Jsx>{cells}</Jsx></li>
          })}</ul>
        </section>
      }`)
    document.body.innerHTML = ''
    document.body.append(createComponent('Built', { s: S }))
    document.querySelector<HTMLButtonElement>('button.go')!.click()
    expect([...document.querySelectorAll('.jsx > i')].map(el => el.textContent)).toEqual([`${S}1`, `${S}2`])
  })

  test('children that are only text are the string the component compares', async () => {
    const source = await register('Same', `
      const LABEL = 'Save'
      function Is(props: { children?: any }) { return <p>{props.children === 'Save' ? 'same' : 'different'}</p> }
      function Wrap(props: { children?: any }) { return <Is>{props.children}</Is> }
      function Less(props: { children?: any }) { return <p>{props.children === 'a < b' ? 'same' : 'different'}</p> }
      export function Same() {
        return <section><Is>Save</Is><Is>{LABEL}</Is><Is children="Save" /><Wrap>Save</Wrap><Wrap children="Save" /><Less>a &lt; b</Less></section>
      }`)
    const results = () => [...document.querySelectorAll('p')].map(p => p.textContent)
    document.body.innerHTML = ''
    document.body.append(createComponent('Same', {}))
    expect(results()).toEqual(Array(6).fill('same'))
    document.body.innerHTML = await renderHonoComponent({ adapter: new HonoAdapter(), source, componentName: 'Same' })
    expect(results()).toEqual(Array(6).fill('same'))
  })

  test('hand-written children: a string is text', async () => {
    await register('Hand', `export function Hand(props: { children?: any }) { return <div className="text">{props.children}</div> }`)
    document.body.innerHTML = ''
    document.body.append(createComponent('Hand', { children: S }))
    document.body.append(createComponent('Hand', { get children() { return S } }))
    document.body.append(createComponent('Hand', { get children() { return [S, 1] } }))
    expect(texts()).toEqual([S, S, `${S}1`])
  })
})
