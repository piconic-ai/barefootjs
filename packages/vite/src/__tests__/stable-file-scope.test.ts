/**
 * The same source tree built from two different checkout paths writes the same
 * bytes: the compiler's file scope (a `<Region>`'s `bf-region` id, a private
 * component's registry key) is taken relative to Vite's `config.root`, not from
 * the absolute path the build ran at. A committed generated file (the Go
 * integrations' `components.go`) depends on this: a drift check on another
 * machine must see the same text.
 */
import { describe, test, expect, afterEach } from 'bun:test'
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GoTemplateAdapter } from '@barefootjs/go-template/adapter'
import { barefoot } from '../plugin.ts'

// biome-ignore lint: hooks are called directly, bypassing Vite's own dispatch/typing.
type AnyPlugin = any

const LAYOUT = `
import { Region } from '@barefootjs/client'
export function Layout({ children }: { children?: unknown }) {
  return <main><Region>{children}</Region></main>
}
`

async function buildAt(parent: string): Promise<string> {
  const root = join(parent, 'checkout', 'app')
  await mkdir(join(root, 'src/components'), { recursive: true })
  await writeFile(join(root, 'src/components/Layout.tsx'), LAYOUT)
  const plugin: AnyPlugin = barefoot({ adapter: new GoTemplateAdapter(), components: ['src/components'], templates: 'dist/templates' })
  await plugin.config({ root }, { command: 'build', mode: 'production' })
  plugin.configResolved({ root, base: '/', build: { outDir: 'dist', manifest: true } })
  await mkdir(join(root, 'dist/.vite'), { recursive: true })
  await writeFile(join(root, 'dist/.vite/manifest.json'), '{}')
  await plugin.writeBundle()
  const dir = join(root, 'dist/templates')
  const names = (await readdir(dir)).filter(n => n.endsWith('.tmpl')).sort()
  return (await Promise.all(names.map(async n => `${n}\n${await readFile(join(dir, n), 'utf8')}`))).join('\n----\n')
}

describe('a build does not depend on where the checkout lives', () => {
  const dirs: string[] = []
  afterEach(async () => {
    for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true })
  })

  test('two checkouts at different absolute paths emit the same templates, region id included', async () => {
    const a = await mkdtemp(join(tmpdir(), 'bf-file-scope-a-'))
    const b = await mkdtemp(join(tmpdir(), 'bf-file-scope-longer-name-b-'))
    dirs.push(a, b)
    const first = await buildAt(a)
    const second = await buildAt(b)
    expect(first).toMatch(/bf-region="[0-9a-f]{8}:0"/)
    expect(second).toBe(first)
  })
})
