/**
 * The server/client boundary of a component without `"use client"` (#4100).
 *
 * On an adapter that keeps server components on the server
 * (`serverComponentsStayOnServer`), such a component ships no client JS, so
 * the constructs that only work in the browser are refused with the way out
 * in the message: BF004 (function prop to a client child), BF005 (event
 * handler / ref), BF006 (`/* @client *\/`), BF007 (context provider).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { TestAdapter } from '../adapters/test-adapter'
import { compileJSX } from '../compiler'
import { ErrorCodes } from '../errors'
import { isServerComponent, isServerOnlyComponent } from '../server-component'
import type { CompilerError } from '../types'

const serverOnlyAdapter = () => Object.assign(new TestAdapter(), { serverComponentsStayOnServer: true })

let dir: string
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'bf-server-boundary-'))
})
afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

function write(name: string, content: string): string {
  const file = path.join(dir, name)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content, 'utf8')
  return file
}

function compile(source: string, file = 'component.tsx', adapter = serverOnlyAdapter()) {
  return compileJSX(source, file, { adapter })
}

function errorsOf(source: string, file?: string): CompilerError[] {
  return compile(source, file).errors.filter(e => e.severity === 'error')
}

function boundaryCodes(errors: CompilerError[]): string[] {
  const codes: string[] = [
    ErrorCodes.SERVER_COMPONENT_FUNCTION_PROP,
    ErrorCodes.SERVER_COMPONENT_EVENT_HANDLER,
    ErrorCodes.SERVER_COMPONENT_CLIENT_MARKER,
    ErrorCodes.SERVER_COMPONENT_CONTEXT_PROVIDER,
  ]
  return errors.map(e => e.code).filter(code => codes.includes(code))
}

const USE_CLIENT_FILE = 'add "use client" to this file'

describe('isServerOnlyComponent', () => {
  const server = { metadata: { isClientComponent: false } } as never
  const client = { metadata: { isClientComponent: true } } as never

  test('a no-directive component on an adapter that keeps it on the server', () => {
    expect(isServerComponent(server)).toBe(true)
    expect(isServerOnlyComponent(server, { serverComponentsStayOnServer: true })).toBe(true)
  })

  test('not a "use client" component', () => {
    expect(isServerOnlyComponent(client, { serverComponentsStayOnServer: true })).toBe(false)
  })

  test('not on CSR, where the client JS builds every component', () => {
    expect(isServerOnlyComponent(server, { emitsTemplates: false, serverComponentsStayOnServer: true })).toBe(false)
  })

  test('not on an adapter that has not taken up the rendering yet', () => {
    expect(isServerOnlyComponent(server, {})).toBe(false)
  })
})

describe('a server component ships no client JS', () => {
  const source = `
    type User = { name: string; email: string }
    export function Row({ token, user, debug }: { token: string; user: User; debug?: boolean }) {
      const sig = token.length
      if (debug) console.log(user)
      return <p data-sig={sig}>{user.name}</p>
    }
  `

  test('no clientJs file, and no error', () => {
    const result = compile(source)
    expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
    expect(result.files.map(f => f.type)).not.toContain('clientJs')
    expect(result.files.map(f => f.type)).toContain('markedTemplate')
  })

  test('the same source with "use client" keeps its client JS', () => {
    const result = compile(`'use client'\n${source}`)
    expect(result.files.map(f => f.type)).toContain('clientJs')
  })

  test('an adapter that has not taken up the rendering keeps the client JS and raises none of the errors', () => {
    const withHandler = `
      export function Row() {
        return <button onClick={() => console.log('x')}>x</button>
      }
    `
    const result = compile(withHandler, 'component.tsx', new TestAdapter())
    expect(boundaryCodes(result.errors)).toEqual([])
    expect(result.files.map(f => f.type)).toContain('clientJs')
  })
})

describe('BF004 — function prop to a client child', () => {
  let page: string
  beforeAll(() => {
    write('counter.tsx', `
      'use client'
      import { createSignal } from '@barefootjs/client'
      export function Counter(props: { initial: number; format?: (n: number) => string; onChange?: (n: number) => void }) {
        const [count, setCount] = createSignal(props.initial)
        return <button onClick={() => setCount(n => n + 1)}>{count()}</button>
      }
    `)
    write('label.tsx', `
      export function Label(props: { format?: (n: number) => string }) {
        return <span>label</span>
      }
    `)
    page = write('page.tsx', '')
  })

  const pageSource = (jsx: string, body = '') => `
    import { Counter } from './counter'
    import { Label } from './label'
    export function Page({ limit }: { limit: number }) {
      ${body}
      return <main>${jsx}</main>
    }
  `

  test('an arrow written in place', () => {
    const errors = errorsOf(pageSource('<Counter initial={1} format={(n) => String(n + limit)} />'), page)
    expect(boundaryCodes(errors)).toEqual([ErrorCodes.SERVER_COMPONENT_FUNCTION_PROP])
    const [error] = errors
    expect(error.message).toContain("'format'")
    expect(error.message).toContain('<Counter>')
    expect(error.suggestion?.message).toContain('Pass the values the function needs as props')
    expect(error.suggestion?.message).toContain('"use client" component that defines it')
    expect(error.suggestion?.message).toContain(USE_CLIENT_FILE)
  })

  test('an on* prop and a local function passed by name', () => {
    const errors = errorsOf(
      pageSource(
        '<Counter initial={1} onChange={log} format={fmt} />',
        'const fmt = (n: number) => String(n); function log(n: number) { console.log(n) }',
      ),
      page,
    )
    expect(boundaryCodes(errors)).toEqual([
      ErrorCodes.SERVER_COMPONENT_FUNCTION_PROP,
      ErrorCodes.SERVER_COMPONENT_FUNCTION_PROP,
    ])
  })

  test('a value prop to a client child is fine', () => {
    expect(boundaryCodes(errorsOf(pageSource('<Counter initial={limit} />'), page))).toEqual([])
  })

  test('a function prop to a server child is fine: both stay on the server', () => {
    expect(boundaryCodes(errorsOf(pageSource('<Label format={(n) => String(n)} />'), page))).toEqual([])
  })
})

describe('BF005 — event handler or ref on an element', () => {
  test('an event handler', () => {
    const errors = errorsOf(`
      export function Row({ id }: { id: string }) {
        return <button onClick={() => console.log(id)}>x</button>
      }
    `)
    expect(boundaryCodes(errors)).toEqual([ErrorCodes.SERVER_COMPONENT_EVENT_HANDLER])
    expect(errors[0].message).toContain("'onClick' handler on <button>")
    expect(errors[0].suggestion?.message).toContain('into a "use client" component')
    expect(errors[0].suggestion?.message).toContain(USE_CLIENT_FILE)
  })

  test('a ref', () => {
    const errors = errorsOf(`
      export function Row() {
        return <input ref={(el) => el.focus()} />
      }
    `)
    expect(boundaryCodes(errors)).toEqual([ErrorCodes.SERVER_COMPONENT_EVENT_HANDLER])
    expect(errors[0].message).toContain("'ref' on <input>")
    expect(errors[0].suggestion?.message).toContain('into a "use client" component')
    expect(errors[0].suggestion?.message).toContain(USE_CLIENT_FILE)
  })

  test('the same element in a "use client" file compiles', () => {
    const errors = errorsOf(`
      'use client'
      export function Row({ id }: { id: string }) {
        return <button onClick={() => console.log(id)}>x</button>
      }
    `)
    expect(boundaryCodes(errors)).toEqual([])
  })
})

describe('BF006 — /* @client */', () => {
  test('a marked expression', () => {
    const errors = errorsOf(`
      export function Row({ items }: { items: string[] }) {
        return <p>{/* @client */ items.filter(x => x.length > 1).length}</p>
      }
    `)
    expect(boundaryCodes(errors)).toEqual([ErrorCodes.SERVER_COMPONENT_CLIENT_MARKER])
    expect(errors[0].message).toContain('/* @client */')
    expect(errors[0].suggestion?.message).toContain('into a "use client" component')
    expect(errors[0].suggestion?.message).toContain(USE_CLIENT_FILE)
  })

  test('a marked attribute', () => {
    const errors = errorsOf(`
      export function Row({ items }: { items: string[] }) {
        return <p title={/* @client */ items.join(',')}>x</p>
      }
    `)
    expect(boundaryCodes(errors)).toEqual([ErrorCodes.SERVER_COMPONENT_CLIENT_MARKER])
  })

  // The form-control lowering defers `value` itself and renders it as SSR
  // content. The author wrote no marker, so there is nothing to refuse.
  test('a <textarea> / <select> value the compiler lowers is not a marker', () => {
    const errors = errorsOf(`
      export function Form({ text, choice }: { text: string; choice: string }) {
        return (
          <form>
            <textarea value={text} />
            <select value={choice}><option value="a">A</option><option value="b">B</option></select>
          </form>
        )
      }
    `)
    expect(errors).toEqual([])
  })

  test('a marker on a <textarea> value is still refused', () => {
    const errors = errorsOf(`
      export function Form({ text }: { text: string }) {
        return <textarea value={/* @client */ text} />
      }
    `)
    expect(boundaryCodes(errors)).toEqual([ErrorCodes.SERVER_COMPONENT_CLIENT_MARKER])
  })
})

describe('BF007 — context provider', () => {
  test('a provider in a server component', () => {
    const errors = errorsOf(`
      import { createContext } from '@barefootjs/client'
      const Theme = createContext('light')
      export function Page({ theme }: { theme: string }) {
        return <Theme.Provider value={theme}><p>x</p></Theme.Provider>
      }
    `)
    expect(boundaryCodes(errors)).toEqual([ErrorCodes.SERVER_COMPONENT_CONTEXT_PROVIDER])
    expect(errors[0].message).toContain('<Theme.Provider>')
    expect(errors[0].suggestion?.message).toContain('"use client" component that takes the value as a prop')
    expect(errors[0].suggestion?.message).toContain(USE_CLIENT_FILE)
  })
})
