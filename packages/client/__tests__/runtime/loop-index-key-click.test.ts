/**
 * A delegated click on a row whose `key` reads the loop index: the handler
 * rebuilds the key to find the row. Mounts real compiled client JS and clicks.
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
  const dir = mkdtempSync(join(tmpdir(), 'bf-index-key-'))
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
    import { createSignal } from '@barefootjs/client'
    export function ${name}() {
      const [items] = createSignal<(string | undefined)[]>(['x', 'y'])
      const [holes] = createSignal<(string | undefined)[]>([undefined, undefined])
      const [groups] = createSignal(['g', 'h'])
      const OPTS = ['o', 'p']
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

const shapes: [label: string, body: string, want: string, selector?: string][] = [
  ['entries() pair', `<ul>{items().entries().map(([i, v]) => <li key={i} onClick={() => pick(i)}>{v}</li>)}</ul>`, '1'],
  ['entries() index slot only', `<ul>{items().entries().map(([i]) => <li key={i} onClick={() => pick(i)}>{i}</li>)}</ul>`, '1'],
  ['key literal holding the param name', '<ul>{items().map((item, i) => <li key={`item-${i}`} onClick={() => pick(item! + i)}>{item}</li>)}</ul>', 'y1'],
  ['param named key', '<ul>{items().map((key, i) => <li key={`key-${key}-${i}`} onClick={() => pick(key! + i)}>{key}</li>)}</ul>', 'y1'],
  ['index parameter', `<ul>{items().map((v, i) => <li key={i} onClick={() => pick(i)}>{v}</li>)}</ul>`, '1'],
  ['key from item and index', '<ul>{items().map((v, i) => <li key={`${v}-${i}`} onClick={() => pick(v + i)}>{v}</li>)}</ul>', 'y1'],
  ['names item / index', `<ul>{items().map((item, index) => <li key={index} onClick={() => pick(item! + index)}>{item}</li>)}</ul>`, 'y1'],
  ['index named item', `<ul>{items().map((v, item) => <li key={item} onClick={() => pick(v! + item)}>{v}</li>)}</ul>`, 'y1'],
  ['index named key', `<ul>{items().map((v, key) => <li key={key} onClick={() => pick(v! + key)}>{v}</li>)}</ul>`, 'y1'],
  ['index named outerKey', `<ul>{items().map((v, outerKey) => <li key={outerKey} onClick={() => pick(v! + outerKey)}>{v}</li>)}</ul>`, 'y1'],
  ['undefined items', `<ul>{holes().map((v, i) => <li key={i} onClick={() => pick(i)}>{i}</li>)}</ul>`, '1'],
  ['destructured item', `<ul>{groups().map((g) => [g]).map(([g], i) => <li key={i} onClick={() => pick(g + i)}>{g}</li>)}</ul>`, 'h1'],
  ['local statement reading the index', '<ul>{items().map((v, i) => { const label = `${v}${i}`; return <li key={i} onClick={() => pick(label)}>{v}</li> })}</ul>', 'y1'],
  ['nested loop, outer key', `<ul>{groups().map((g, i) => <li key={i}>{OPTS.map(o => <b key={o} onClick={() => pick(g + i + o)}>{o}</b>)}</li>)}</ul>`, 'h1p', 'li:nth-of-type(2) b:nth-of-type(2)'],
  ['nested loop, inner key', `<ul>{groups().map(g => <li key={g}>{OPTS.map((o, j) => <b key={j} onClick={() => pick(g + o + j)}>{o}</b>)}</li>)}</ul>`, 'hp1', 'li:nth-of-type(2) b:nth-of-type(2)'],
]

describe('delegated click on a row keyed by the loop index', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  for (const [label, body, want, selector = 'li:nth-of-type(2)'] of shapes) {
    test(label, async () => {
      const el = await mount(body)
      ;(el.querySelector(selector) as HTMLElement).click()
      expect(el.querySelector('p')!.textContent).toBe(want)
    })
  }
})
