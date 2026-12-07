/** @jsxImportSource @barefootjs/hono/jsx */
/**
 * Ownership across units (spec/scope-ids.md "Ownership across units"), as the
 * Hono reference renders it.
 *
 * An interactive instance keeps its host link (`bf-h` / `bf-m`) only when its
 * host is in the same unit. Every other one is an independent root: no host
 * link, its own `bf-p`, serializable props only. A function, a signal or a
 * memo handed to an independent root is a render-time error that names the
 * component, the prop and the unit.
 *
 * Every case compiles real source with the adapter and renders it, so the
 * markers asserted are the ones a page ships.
 */

import { afterAll, describe, expect, test } from 'bun:test'
import { compileFixtureJSX } from '@barefootjs/adapter-tests/harness-program'
import { mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { HonoAdapter } from '../adapter/index.ts'
import { renderToHtml } from '../render'
import { jsx } from 'hono/jsx'
import { bfPermanentUnit, bfRegionUnit, bfScope, BfUnit } from '../scope-ids'

const TEMP_DIR = resolve(import.meta.dir, '../../.render-temp')
const written: string[] = []

afterAll(async () => {
  await Promise.all(written.map(file => rm(file, { force: true }).catch(() => {})))
})

/** Compile `source` with the Hono adapter and load the module. `imports` rewrites an import specifier to another module. */
async function load(source: string, imports: Record<string, string> = {}): Promise<Record<string, (props: object) => unknown>> {
  const result = compileFixtureJSX(source, 'component.tsx', { adapter: new HonoAdapter() })
  const errors = result.errors.filter(e => e.severity === 'error')
  if (errors.length > 0) throw new Error(`Compilation errors:\n${errors.map(e => `${e.code}: ${e.message}`).join('\n')}`)
  let code = result.files.find(f => f.type === 'markedTemplate')!.content
  for (const [specifier, path] of Object.entries(imports)) code = code.replaceAll(`'${specifier}'`, JSON.stringify(path))
  await mkdir(TEMP_DIR, { recursive: true })
  const file = resolve(TEMP_DIR, `ownership-${Date.now()}-${Math.random().toString(36).slice(2)}.tsx`)
  written.push(file)
  await Bun.write(file, `/** @jsxImportSource hono/jsx */\n${code}`)
  return await import(file)
}

async function render(source: string, name: string, props: object = {}): Promise<string> {
  const mod = await load(source)
  return await renderToHtml(jsx(mod[name] as never, props as never))
}

/** The opening tag of the element whose `bf-s` starts with `prefix`. */
function tagOf(html: string, prefix: string): string {
  const match = html.match(new RegExp(`<[a-z0-9-]+\\s[^>]*bf-s="${prefix}[^"]*"[^>]*>`))
  if (!match) throw new Error(`no element with bf-s starting ${prefix} in:\n${html}`)
  return match[0]
}

/** The opening tag of the first `<button>`: what `Child` renders. A linked child's id is its host's plus the slot, so its name is not in it. */
function buttonTag(html: string): string {
  const match = html.match(/<button\s[^>]*>/)
  if (!match) throw new Error(`no button in:\n${html}`)
  return match[0]
}

const attr = (tag: string, name: string): string | undefined => tag.match(new RegExp(`\\s${name}(?:="([^"]*)")?(?=[\\s>/])`))?.[1] ?? (new RegExp(`\\s${name}(?=[\\s>/])`).test(tag) ? '' : undefined)

/** A client child that takes a label (data), and the same with a handler. */
const CHILD = `
function Child(props: { label: string }) {
  const [n, setN] = createSignal(0)
  return <button onClick={() => setN(n() + 1)}>{props.label}{n()}</button>
}`

const HEAD = `'use client'
import { createSignal, createMemo, createContext, useContext, Region } from '@barefootjs/client'
`

/** Asserts the child element is an independent root: no host link, a root marker and its own payload. */
function expectIndependent(tag: string, label: string): void {
  expect(attr(tag, 'bf-h')).toBeUndefined()
  expect(attr(tag, 'bf-m')).toBeUndefined()
  expect(attr(tag, 'bf-r')).toBe('')
  expect(attr(tag, 'bf-p')).toContain(label)
}

describe('each row of the ownership table renders the child as an independent root', () => {
  test('a child in a region, its host in the shell', async () => {
    const html = await render(`${HEAD}${CHILD}
export function Shell() {
  const [open, setOpen] = createSignal(false)
  return <div onClick={() => setOpen(!open())}><Region id="main"><Child label="in-region" /></Region></div>
}`, 'Shell')
    const tag = tagOf(html, 'Child_')
    expectIndependent(tag, 'in-region')
    expect(attr(tag, 'bf-s')).toMatch(/^Child_[a-z0-9]{6}\.main$/)
  })

  test('a permanent node in a region, its host in the shell: the child written inside it', async () => {
    const html = await render(`${HEAD}${CHILD}
export function Shell() {
  const [open, setOpen] = createSignal(false)
  return <div onClick={() => setOpen(!open())}><Region id="main"><div data-bf-permanent="player"><Child label="in-node" /></div></Region></div>
}`, 'Shell')
    const tag = tagOf(html, 'Child_')
    expectIndependent(tag, 'in-node')
    expect(attr(tag, 'bf-s')).toMatch(/\.main~player$|~player$/)
  })

  test('a permanent node in a region, its host in the shell: the node is the call', async () => {
    const html = await render(`${HEAD}${CHILD}
export function Shell() {
  const [open, setOpen] = createSignal(false)
  return <div onClick={() => setOpen(!open())}><Region id="main"><Child data-bf-permanent="player" label="the-call" /></Region></div>
}`, 'Shell')
    expectIndependent(tagOf(html, 'Child_'), 'the-call')
  })

  test('a permanent node in a region, its host in the same region outside the node', async () => {
    const html = await render(`${HEAD}${CHILD}
function Panel() {
  const [open, setOpen] = createSignal(false)
  return <section onClick={() => setOpen(!open())}><Child data-bf-permanent="player" label="beside-host" /></section>
}
export function Shell() {
  const [open, setOpen] = createSignal(false)
  return <div onClick={() => setOpen(!open())}><Region id="main"><Panel /></Region></div>
}`, 'Shell')
    expectIndependent(tagOf(html, 'Child_'), 'beside-host')
    // The panel is in the region and its host is the shell: an independent root too.
    expect(attr(tagOf(html, 'Panel_'), 'bf-h')).toBeUndefined()
  })

  test('a permanent node in the shell, its host in the shell outside the node', async () => {
    const html = await render(`${HEAD}${CHILD}
export function Shell() {
  const [open, setOpen] = createSignal(false)
  return <div onClick={() => setOpen(!open())}><Child data-bf-permanent="player" label="shell-node" /></div>
}`, 'Shell')
    expectIndependent(tagOf(html, 'Child_'), 'shell-node')
  })

  test('a component whose own root is the permanent node, called from the shell', async () => {
    const html = await render(`${HEAD}
function Player(props: { track: string }) {
  const [n, setN] = createSignal(0)
  return <div data-bf-permanent="player" onClick={() => setN(n() + 1)}>{props.track}{n()}</div>
}
export function Shell() {
  const [open, setOpen] = createSignal(false)
  return <div onClick={() => setOpen(!open())}><Player track="song" /></div>
}`, 'Shell')
    expectIndependent(tagOf(html, 'Player_'), 'song')
  })

  test('a layout of the same file that places the page inside its region', async () => {
    const html = await render(`${HEAD}${CHILD}
function Layout(props: { children?: unknown }) {
  const [open, setOpen] = createSignal(false)
  return <div onClick={() => setOpen(!open())}><Region id="main">{props.children}</Region></div>
}
export function Page() {
  const [open, setOpen] = createSignal(false)
  return <Layout><Child label="via-layout" /></Layout>
}`, 'Page')
    const tag = tagOf(html, 'Child_')
    expectIndependent(tag, 'via-layout')
    expect(attr(tag, 'bf-s')).toMatch(/\.main$/)
  })
})

describe('an independent root says which call of its host it was written at', () => {
  test('bf-call is the id the host gives the call: the host\'s scope id and the call\'s slot', async () => {
    const html = await render(`${HEAD}${CHILD}
export function Shell() {
  const [open, setOpen] = createSignal(false)
  return <div onClick={() => setOpen(!open())}><Child label="hosted" /><div data-bf-permanent="held"><Child label="held" /></div></div>
}`, 'Shell')
    const shell = attr(tagOf(html, 'Shell_[a-z0-9]{6}"'), 'bf-s')!
    const tags = [...html.matchAll(/<button[^>]*>/g)].map(m => m[0])
    const independent = tags.find(t => attr(t, 'bf-p')?.includes('held'))!
    const hosted = tags.find(t => attr(t, 'bf-p') === undefined)!
    expect(attr(independent, 'bf-call')).toMatch(new RegExp(`^${shell}_s\\d+$`))
    // The hosted call kept its link and names nothing else: its call site is its `bf-h` and `bf-m`.
    expect(attr(hosted, 'bf-call')).toBeUndefined()
    expect(attr(hosted, 'bf-h')).toBe(shell)
    // The two calls are two call sites.
    expect(attr(independent, 'bf-call')).not.toBe(`${attr(hosted, 'bf-h')}_${attr(hosted, 'bf-m')}`)
  })
})

describe('the root of a keyed loop row says its call site and its key', () => {
  test('rows of one call share bf-call and are told apart by data-key', async () => {
    const html = await render(`${HEAD}
function Player(props: { track: string }) {
  const [n, setN] = createSignal(0)
  return <div data-bf-permanent={props.track} onClick={() => setN(n() + 1)}>{props.track}{n()}</div>
}
export function List() {
  const [open, setOpen] = createSignal(false)
  const ids = ['one', 'two']
  return <section onClick={() => setOpen(!open())}>{ids.map(id => <Player key={id} track={id} />)}</section>
}`, 'List')
    const list = attr(tagOf(html, 'List_[a-z0-9]{6}"'), 'bf-s')!
    const rows = [...html.matchAll(/<div[^>]*Player_[^>]*>/g)].map(m => m[0])
    expect(rows.length).toBe(2)
    expect(attr(rows[1], 'bf-call')).toBe(attr(rows[0], 'bf-call'))
    expect(attr(rows[0], 'bf-call')).toMatch(new RegExp(`^${list}_s\\d+$`))
    expect(rows.map(r => attr(r, 'data-key'))).toEqual(['one', 'two'])
  })
})

describe('a host and a child in the same unit keep the link', () => {
  test('both in the document: bf-h and bf-m, no payload of its own', async () => {
    const html = await render(`${HEAD}${CHILD}
export function Host() {
  const [open, setOpen] = createSignal(false)
  return <div onClick={() => setOpen(!open())}><Child label="same-unit" /></div>
}`, 'Host')
    const tag = tagOf(html, 'Host_[a-z0-9]{6}"')
    const child = buttonTag(html)
    expect(attr(tag, 'bf-h')).toBeUndefined()
    expect(attr(child, 'bf-h')).toMatch(/^Host_[a-z0-9]{6}$/)
    expect(attr(child, 'bf-m')).toMatch(/^s\d+$/)
    expect(attr(child, 'bf-p')).toBeUndefined()
  })

  test('both in one region: the link stays', async () => {
    const html = await render(`${HEAD}${CHILD}
function Panel() {
  const [open, setOpen] = createSignal(false)
  return <section onClick={() => setOpen(!open())}><Child label="in-panel" /></section>
}
export function Shell() {
  const [open, setOpen] = createSignal(false)
  return <div onClick={() => setOpen(!open())}><Region id="main"><Panel /></Region></div>
}`, 'Shell')
    const panel = tagOf(html, 'Panel_')
    const child = buttonTag(html)
    expect(attr(panel, 'bf-h')).toBeUndefined()
    expect(attr(child, 'bf-h')).toBe(attr(panel, 'bf-s'))
    expect(attr(child, 'bf-p')).toBeUndefined()
  })

  test('an independent root hosts its own same-unit children: the link stays below it', async () => {
    const html = await render(`${HEAD}${CHILD}
function Panel() {
  const [open, setOpen] = createSignal(false)
  return <section onClick={() => setOpen(!open())}><Child label="below-root" /></section>
}
export function Shell() {
  const [open, setOpen] = createSignal(false)
  return <div onClick={() => setOpen(!open())}><Region id="main"><Panel /></Region></div>
}`, 'Shell')
    expect(attr(tagOf(html, 'Panel_'), 'bf-r')).toBe('')
    expect(attr(buttonTag(html), 'bf-r')).toBeUndefined()
  })
})

describe('a function, a signal or a memo handed to an independent root is a render-time error', () => {
  const shell = (call: string, extra = '') => `${HEAD}
function Child(props: { onLike?: () => void; count?: () => number; label?: string }) {
  const [n, setN] = createSignal(0)
  return <button onClick={() => { setN(n() + 1); props.onLike?.() }}>{props.label}{n()}</button>
}
export function Shell() {
  const [open, setOpen] = createSignal(false)
  const [likes, setLikes] = createSignal(0)
  const total = createMemo(() => likes() * 2)
  const like = () => setLikes(likes() + 1)
  ${extra}
  return <div onClick={() => setOpen(!open())}>${call}</div>
}`

  /** Source whose call the compiler cannot prove (a callee from another build), so only the render sees it. */
  async function renderUnproven(callee: string, call: string): Promise<string> {
    await mkdir(TEMP_DIR, { recursive: true })
    const calleeFile = resolve(TEMP_DIR, `ownership-callee-${Date.now()}-${Math.random().toString(36).slice(2)}.tsx`)
    written.push(calleeFile)
    const compiled = compileFixtureJSX(callee, 'callee.tsx', { adapter: new HonoAdapter() })
    await Bun.write(calleeFile, `/** @jsxImportSource hono/jsx */\n${compiled.files.find(f => f.type === 'markedTemplate')!.content}`)
    const host = `${HEAD}
import { Child } from '@/child'
export function Shell() {
  const [open, setOpen] = createSignal(false)
  const [likes, setLikes] = createSignal(0)
  const total = createMemo(() => likes() * 2)
  const like = () => setLikes(likes() + 1)
  return <div onClick={() => setOpen(!open())}>${call}</div>
}`
    const mod = await load(host, { '@/child': calleeFile })
    return await renderToHtml(jsx(mod.Shell as never, {} as never))
  }

  const CALLEE = `'use client'
import { createSignal } from '@barefootjs/client'
export function Child(props: { onLike?: () => void; label?: string; count?: number }) {
  const [n, setN] = createSignal(0)
  return <button onClick={() => { setN(n() + 1); props.onLike?.() }}>{props.label}{n()}</button>
}`

  test('a function prop: refused, naming the component, the prop and the unit (the compiler proves it, BF121)', async () => {
    await expect(render(shell('<Region id="main"><Child onLike={like} /></Region>'), 'Shell')).rejects.toThrow(/BF121/)
  })

  test('a function prop through a callee the compiler cannot see: the render throws', async () => {
    const error = await renderUnproven(CALLEE, '<Region id="main"><Child onLike={like} label="x" /></Region>').catch(e => e)
    expect(error).toBeInstanceOf(TypeError)
    expect(error.message).toContain('[barefootjs]')
    expect(error.message).toContain('<Child>')
    expect(error.message).toContain("'onLike' (function)")
    expect(error.message).toContain('the region "main"')
    expect(error.message).toContain("'Shell'")
    // The way out.
    expect(error.message).toContain('provideContext')
    expect(error.message).toContain('module scope')
  })

  test('a signal getter prop: refused', async () => {
    const error = await renderUnproven(CALLEE, '<Region id="main"><Child count={likes} /></Region>').catch(e => e)
    expect(error).toBeInstanceOf(TypeError)
    expect(error.message).toContain("'count' (signal)")
  })

  test('a memo prop: refused', async () => {
    const error = await renderUnproven(CALLEE, '<Region id="main"><Child count={total} /></Region>').catch(e => e)
    expect(error).toBeInstanceOf(TypeError)
    expect(error.message).toContain("'count' (memo)")
  })

  test('a value read from a signal: refused, because the page would freeze it', async () => {
    const error = await renderUnproven(CALLEE, '<Region id="main"><Child count={likes()} /></Region>').catch(e => e)
    expect(error).toBeInstanceOf(TypeError)
    expect(error.message).toContain("'count' (reactive-read)")
  })

  test('a data-only prop renders', async () => {
    const html = await renderUnproven(CALLEE, '<Region id="main"><Child label="data" count={3} /></Region>')
    expectIndependent(tagOf(html, 'Child_'), 'data')
  })

  test('a permanent node in the shell: the call that opens it carries the check', async () => {
    const error = await renderUnproven(CALLEE, '<Child data-bf-permanent="p" onLike={like} />').catch(e => e)
    expect(error).toBeInstanceOf(TypeError)
    expect(error.message).toContain('the permanent node "p"')
  })

  test('a callee whose own root opens the unit, called from where nothing marks it: the callee refuses the function it received', async () => {
    const callee = `'use client'
import { createSignal } from '@barefootjs/client'
export function Child(props: { onLike?: () => void; label?: string }) {
  const [n, setN] = createSignal(0)
  return <div data-bf-permanent="player" onClick={() => { setN(n() + 1); props.onLike?.() }}>{props.label}{n()}</div>
}`
    const error = await renderUnproven(callee, '<Child onLike={like} label="x" />').catch(e => e)
    expect(error).toBeInstanceOf(TypeError)
    expect(error.message).toContain("'onLike' (function)")
    expect(error.message).toContain('the permanent node "player"')
    // The same callee given data only renders, and its link is gone.
    const html = await renderUnproven(callee, '<Child label="x" />')
    expectIndependent(tagOf(html, 'Child_'), 'x')
  })

  test('a function prop to a prop the callee gives a default: the callee sees what the caller passed, not the default', async () => {
    const callee = `'use client'
import { createSignal } from '@barefootjs/client'
export function Child({ onLike = () => {}, label }: { onLike?: () => void; label?: string }) {
  const [n, setN] = createSignal(0)
  return <div data-bf-permanent="player" onClick={() => { setN(n() + 1); onLike() }}>{label}{n()}</div>
}`
    const error = await renderUnproven(callee, '<Child onLike={like} label="x" />').catch(e => e)
    expect(error).toBeInstanceOf(TypeError)
    expect(error.message).toContain("'onLike' (function)")
    // The default alone is not the caller's: nothing passed, nothing refused.
    expectIndependent(tagOf(await renderUnproven(callee, '<Child label="x" />'), 'Child_'), 'x')
  })

  test('a handler the compiler marked by name that holds nothing: nothing crosses, so the callee renders', async () => {
    // `onLike` is marked as a function by its name, but the caller passed `undefined`:
    // the mark names a prop, and only the value says whether something unsendable crosses.
    const html = await renderUnproven(CALLEE, '<Region id="main"><Child onLike={undefined} label="x" /></Region>')
    expectIndependent(tagOf(html, 'Child_'), 'x')
  })

  test('a function that arrives through a spread, to a callee whose own root opens no unit: refused', async () => {
    // Nothing in the call names `onLike`: the compiler cannot mark it, the callee sees it arrive.
    const error = await renderUnproven(
      CALLEE,
      '<Region id="main"><Child {...{ onLike: like }} label="x" /></Region>',
    ).catch(e => e)
    expect(error).toBeInstanceOf(TypeError)
    expect(error.message).toContain("'onLike' (function)")
    expect(error.message).toContain('the region "main"')
  })

  test('the child of a layout whose children land in a region: refused; without the region it renders with a host link', async () => {
    const layout = (region: boolean) => `'use client'
import { createSignal, Region } from '@barefootjs/client'
export function Layout(props: { children?: unknown }) {
  const [open, setOpen] = createSignal(false)
  return <div onClick={() => setOpen(!open())}>${region ? '<Region id="main">{props.children}</Region>' : '<main>{props.children}</main>'}</div>
}`
    const page = `${HEAD}
import { Layout } from '@/layout'
import { Child } from '@/child'
export function Page() {
  const [likes, setLikes] = createSignal(0)
  const like = () => setLikes(likes() + 1)
  return <Layout><Child onLike={like} label="x" /></Layout>
}`
    const build = async (region: boolean) => {
      await mkdir(TEMP_DIR, { recursive: true })
      const files: Record<string, string> = {}
      for (const [key, source] of Object.entries({ '@/layout': layout(region), '@/child': CALLEE })) {
        const file = resolve(TEMP_DIR, `ownership-layout-${Date.now()}-${Math.random().toString(36).slice(2)}.tsx`)
        written.push(file)
        const compiled = compileFixtureJSX(source, `${key.slice(2)}.tsx`, { adapter: new HonoAdapter() })
        await Bun.write(file, `/** @jsxImportSource hono/jsx */\n${compiled.files.find(f => f.type === 'markedTemplate')!.content}`)
        files[key] = file
      }
      const mod = await load(page, files)
      return await renderToHtml(jsx(mod.Page as never, {} as never))
    }
    const refused = await build(true).catch(e => e)
    expect(refused).toBeInstanceOf(TypeError)
    expect(refused.message).toContain('<Child>')
    expect(refused.message).toContain("'onLike' (function)")
    expect(refused.message).toContain('the region "main"')
    expect(refused.message).toContain("'Page'")

    const html = await build(false)
    const tag = buttonTag(html)
    expect(attr(tag, 'bf-h')).toMatch(/^Page_[a-z0-9]{6}$/)
    expect(attr(tag, 'bf-p')).toBeUndefined()
  })

  test('an unmarked same-unit child with a function prop renders as it did before: linked, live, no payload', async () => {
    const html = await render(shell('<Child onLike={like} label="x" />'), 'Shell')
    const tag = buttonTag(html)
    expect(attr(tag, 'bf-h')).toMatch(/^Shell_[a-z0-9]{6}$/)
    expect(attr(tag, 'bf-p')).toBeUndefined()
    expect(html).not.toContain('onLike')
  })
})

describe('the instance a call that does not cross renders is the instance it was before', () => {
  test('the emitted component code states nothing about ownership at a call that cannot cross', async () => {
    const result = compileFixtureJSX(`${HEAD}${CHILD}
export function Host() {
  const [open, setOpen] = createSignal(false)
  return <div onClick={() => setOpen(!open())}><Child label="x" /></div>
}`, 'component.tsx', { adapter: new HonoAdapter() })
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).not.toContain('__bfUnsendable={')
  })

  test('a call the compiler marks passes the props it could not prove', async () => {
    const result = compileFixtureJSX(`${HEAD}
import { Child } from '@/child'
export function Host() {
  const [open, setOpen] = createSignal(false)
  const like = () => setOpen(true)
  return <div onClick={() => setOpen(!open())}><Region id="main"><Child onLike={like} /></Region></div>
}`, 'component.tsx', { adapter: new HonoAdapter() })
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).toContain('__bfUnsendable={{ "onLike": "function" }}')
  })
})

describe('a component whose root branches open different units', () => {
  const source = (pinned: boolean) => `${HEAD}
function Page(props: { pinned: boolean; label: string }) {
  const [n, setN] = createSignal(0)
  if (props.pinned) return <button data-bf-permanent="active" onClick={() => setN(n() + 1)}>{props.label}{n()}</button>
  return <button onClick={() => setN(n() + 1)}>{props.label}{n()}</button>
}
export function Shell() {
  const [open, setOpen] = createSignal(false)
  return <div onClick={() => setOpen(!open())}><Page pinned={${pinned}} label="rv" /></div>
}`

  test('the branch that opens a unit is an independent root: no link, its own payload', async () => {
    const html = await render(source(true), 'Shell')
    const tag = buttonTag(html)
    expectIndependent(tag, 'rv')
    expect(attr(tag, 'bf-s')).toMatch(/~active$/)
  })

  test('the branch that opens none keeps the link and sends no payload', async () => {
    const tag = buttonTag(await render(source(false), 'Shell'))
    expect(attr(tag, 'bf-h')).toMatch(/^Shell_[a-z0-9]{6}$/)
    expect(attr(tag, 'bf-p')).toBeUndefined()
  })
})

describe('bfScope: who owns an instance', () => {
  const link = { child: true, host: 'Host_aaaaaa', mount: 's0' }
  const mint = (input: Parameters<typeof bfScope>[1]) => {
    let scope!: ReturnType<typeof bfScope>
    const Probe = () => {
      scope = bfScope('Probe', input)
      return <i />
    }
    return renderToHtml(jsx(Probe as never, {})).then(() => scope)
  }

  test('in the unit of its host it keeps the host link and is no independent root', async () => {
    const scope = await mint({ instance: 'Host_aaaaaa_s0', unit: '', link })
    expect(scope.independent).toBe(false)
    expect(scope.link).toEqual(link)
    expect(scope.callSite).toBe('')
    expect(scope.id).toBe('Host_aaaaaa_s0')
  })

  test('in another unit it is an independent root with no link at all', async () => {
    const scope = await mint({ instance: 'Host_aaaaaa_s0', unit: '', link, own: bfRegionUnit('main') })
    expect(scope.independent).toBe(true)
    expect(scope.link).toEqual({})
    expect(scope.callSite).toBe('Host_aaaaaa_s0')
    expect(scope.id).toMatch(/^Probe_[a-z0-9]{6}\.main$/)
  })

  test('a call no compiled parent made has no host to be independent of', async () => {
    const scope = await mint({ link, own: bfPermanentUnit('p') })
    expect(scope.independent).toBe(false)
    expect(scope.link).toEqual(link)
  })

  test('the unit a BfUnit sets is the unit it is compared in', async () => {
    let inside!: ReturnType<typeof bfScope>
    const Probe = () => {
      inside = bfScope('Probe', { instance: 'Host_aaaaaa_s0', unit: '', link })
      return <i />
    }
    await renderToHtml(<BfUnit unit={bfPermanentUnit('p')}>{jsx(Probe as never, {})}</BfUnit>)
    expect(inside.independent).toBe(true)
    expect(inside.link).toEqual({})
  })

  test('a server component (it takes its host\'s scope) is not refused for a function and loses its link when it crosses', async () => {
    const scope = await mint({
      scope: 'Host_aaaaaa_s0', unit: '', hostScope: true, own: bfRegionUnit('main'),
      link: { host: 'Host_aaaaaa', mount: 's0' }, unsendable: { onLike: 'function' },
    })
    expect(scope.independent).toBe(true)
    expect(scope.link).toEqual({})
  })
})
