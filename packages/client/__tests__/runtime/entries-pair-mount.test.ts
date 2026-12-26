/**
 * `entries()` pair patterns, mounted from the real compiled client JS: a
 * delegated click on a row keyed by the index, and defaults beside a hole.
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { compileJSX } from '../../../jsx/src/compiler'
import { TestAdapter } from '../../../jsx/src/adapters/test-adapter'
import { writeFileSync, mkdtempSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})

const adapter = new TestAdapter()

async function mount(source: string, filename: string, name: string): Promise<HTMLElement> {
  const result = compileJSX(source, filename, { adapter })
  const errors = result.errors.filter((e) => e.severity === 'error')
  if (errors.length > 0) {
    throw new Error(`Compile errors in ${filename}:\n${errors.map((e) => `${e.code}: ${e.message}`).join('\n')}`)
  }
  const clientJs = result.files.find((f) => f.type === 'clientJs')?.content
  if (!clientJs) throw new Error('No client JS emitted')
  const runtimePath = join(__dirname, '../../src/runtime/index.ts')
  const rewritten = clientJs
    .replace(/from\s+['"]@barefootjs\/client\/runtime['"]/g, `from '${runtimePath}'`)
    .replace(/^import '\/\* @bf-child:\w+ \*\/'\n/gm, '')
  const dir = mkdtempSync(join(tmpdir(), 'bf-entries-pair-'))
  const file = join(dir, `${filename.replace(/\W/g, '_')}.mjs`)
  writeFileSync(file, rewritten)
  await import(file)
  const { createComponent } = await import(runtimePath)
  const el = createComponent(name, {}) as HTMLElement
  document.body.appendChild(el)
  return el
}

describe('entries() pair patterns: mount and click', () => {
  beforeEach(() => { document.body.innerHTML = '' })

  const click = (el: Element) => el.dispatchEvent(new window.Event('click', { bubbles: true }))

  for (const [name, pattern, key] of [
    ['EntriesIndexOnly', '([i])', 'i'],
    ['EntriesIndexAndValue', '([i, v])', 'i'],
    ['EntriesIndexDerivedKey', '([i])', '`row-${i}`'],
  ]) {
    test(`a delegated handler on a row keyed by the index: ${pattern} key={${key}}`, async () => {
      const el = await mount(`
        'use client'
        import { createSignal } from '@barefootjs/client'
        export function ${name}() {
          const [items] = createSignal<string[]>(['x', 'y'])
          const [picked, setPicked] = createSignal(-1)
          return (
            <div>
              <ul>{items().entries().map(${pattern} => <li key={${key}} onClick={() => setPicked(i)}>{i}</li>)}</ul>
              <pre>{picked()}</pre>
            </div>
          )
        }
      `, `${name}.tsx`, name!)
      click(el.querySelectorAll('li')[1]!)
      expect(el.querySelector('pre')!.textContent).toBe('1')
    })
  }

  test('a default beside a hole or a missing slot still applies', async () => {
    const el = await mount(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      export function EntriesDefaults() {
        const [counts] = createSignal<Record<string, string | undefined>>({ a: undefined })
        const [items] = createSignal<(string | undefined)[]>([undefined])
        return (
          <div>
            <ul>{Object.entries(counts()).map(([, v = 'none']) => <li key={v}>{v}</li>)}</ul>
            <ol>{items().entries().map(([, v = 'empty']) => <li key={v}>{v}</li>)}</ol>
            <p>{Object.entries(counts()).map(([k = 'd']) => <b key={k}>{k}</b>)}</p>
          </div>
        )
      }
    `, 'EntriesDefaults.tsx', 'EntriesDefaults')
    expect(el.querySelector('ul')!.textContent).toBe('none')
    expect(el.querySelector('ol')!.textContent).toBe('empty')
    expect(el.querySelector('p')!.textContent).toBe('a')
  })
})
