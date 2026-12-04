/**
 * Unit tests calling the plugin's own hooks directly (no real Vite build —
 * see `e2e-vite-build.test.ts` for that). Each test targets one bullet
 * from the PR's testing requirements: config-hook output shape, the
 * resolveId mapping, transform returning compiled client JS, and the
 * writeBundle→manifest→scriptAssets resolution including the `[]`
 * server-only case.
 */
import { describe, test, expect, afterEach } from 'bun:test'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { testAdapter } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '@barefootjs/go-template/adapter'
import { barefoot, PLUGIN_NAME } from '../plugin.ts'
import type { BarefootPluginApi, BarefootViteOptions } from '../types.ts'

// biome-ignore lint: hooks are called directly, bypassing Vite's own
// dispatch/typing — casting to `any` is the standard way to unit-test a
// Vite plugin's hooks in isolation.
type AnyPlugin = any

function makePlugin(
  componentsDir: string,
  templatesDir: string,
  adapter: BarefootViteOptions['adapter'] = testAdapter,
): AnyPlugin {
  return barefoot({
    adapter,
    components: [componentsDir],
    templates: templatesDir,
  })
}

describe('plugin.api', () => {
  // Reconnaissance PR (bf#future-07a): `bf`'s CLI reads this to derive
  // `sourceDirs` from `vite.config.ts` without parsing it as text — see
  // `packages/cli/src/context.ts` and `BarefootPluginApi`'s docstring.
  test('exposes the exact options object under plugin.name === PLUGIN_NAME, with no Vite lifecycle hook run first', () => {
    const options: BarefootViteOptions = {
      adapter: testAdapter,
      components: ['src/components', '../shared/blog'],
      templates: 'internal/views',
    }
    const plugin = barefoot(options) as AnyPlugin

    expect(plugin.name).toBe(PLUGIN_NAME)
    expect(PLUGIN_NAME).toBe('barefoot')
    const api = plugin.api as BarefootPluginApi
    expect(api.options).toBe(options)
    expect(api.options.components).toEqual(['src/components', '../shared/blog'])
  })

  test('the `templates` option omitted (CSR degenerate case) still surfaces via api.options', () => {
    const plugin = barefoot({ adapter: testAdapter, components: ['src'] }) as AnyPlugin
    expect((plugin.api as BarefootPluginApi).options.templates).toBeUndefined()
  })
})

describe('config hook', () => {
  let dir: string

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  test('sets appType custom, forces build.manifest, and keys rollupOptions.input by "use client" files AND the server components that own them (#2767)', async () => {
    dir = await mkdtemp(join(tmpdir(), 'barefoot-plugin-config-'))
    await mkdir(join(dir, 'src/components'), { recursive: true })
    await writeFile(join(dir, 'src/components/Counter.tsx'), '\'use client\'\nexport function Counter() { return <div/> }')
    // Server component (no 'use client') that renders the client Counter —
    // it must ALSO become an entry, since its own compiled init is the only
    // place the `initChild('Counter', ...)` call reaching Counter lives.
    await writeFile(
      join(dir, 'src/components/Parent.tsx'),
      "import { Counter } from './Counter'\nexport function Parent() { return <div><Counter/></div> }",
    )
    // Plain server leaf with no client descendant anywhere — must stay OUT
    // of the entry list. This is the anti-regression: an all-server tree
    // must not start shipping spurious empty bundles.
    await writeFile(join(dir, 'src/components/Greeting.tsx'), 'export function Greeting() { return <div/> }')

    const plugin = makePlugin('src/components', 'internal/views')
    const result = await plugin.config({ root: dir }, { command: 'build', mode: 'production' })

    expect(result.appType).toBe('custom')
    expect(result.build.manifest).toBe(true)
    const inputPaths = Object.values(result.build.rollupOptions.input) as string[]
    expect(inputPaths.sort()).toEqual(
      [resolve(dir, 'src/components/Counter.tsx'), resolve(dir, 'src/components/Parent.tsx')].sort(),
    )
    expect(inputPaths).not.toContain(resolve(dir, 'src/components/Greeting.tsx'))
  })

  test('produces no entries when nothing under components has "use client"', async () => {
    dir = await mkdtemp(join(tmpdir(), 'barefoot-plugin-config-'))
    await mkdir(join(dir, 'src/components'), { recursive: true })
    await writeFile(join(dir, 'src/components/Greeting.tsx'), 'export function Greeting() { return <div/> }')

    const plugin = makePlugin('src/components', 'internal/views')
    const result = await plugin.config({ root: dir }, { command: 'build', mode: 'production' })

    expect(Object.keys(result.build.rollupOptions.input)).toEqual([])
  })

  test('fills in a localhost-only server.cors default when the user set none', async () => {
    dir = await mkdtemp(join(tmpdir(), 'barefoot-plugin-config-'))
    await mkdir(join(dir, 'src/components'), { recursive: true })

    const plugin = makePlugin('src/components', 'internal/views')
    const result = await plugin.config({ root: dir }, { command: 'serve', mode: 'development' })

    expect(result.server.cors).toBeDefined()
    expect(result.server.cors.origin.test('http://localhost:3010')).toBe(true)
    expect(result.server.cors.origin.test('https://evil.example.com')).toBe(false)
  })

  test('does NOT overwrite a user-supplied server.cors', async () => {
    dir = await mkdtemp(join(tmpdir(), 'barefoot-plugin-config-'))
    await mkdir(join(dir, 'src/components'), { recursive: true })

    const plugin = makePlugin('src/components', 'internal/views')
    const userCors = { origin: 'https://my-own-cors-policy.example.com' }
    const result = await plugin.config(
      { root: dir, server: { cors: userCors } },
      { command: 'serve', mode: 'development' },
    )

    // The plugin's `server` return has no `cors` key at all in this case —
    // Vite's config merge leaves the user's `server.cors` untouched only if
    // we don't hand it a competing value to merge in.
    expect(result.server.cors).toBeUndefined()
  })

  test('does NOT override an explicit server.cors: false (a falsy-but-set value)', async () => {
    dir = await mkdtemp(join(tmpdir(), 'barefoot-plugin-config-'))
    await mkdir(join(dir, 'src/components'), { recursive: true })

    const plugin = makePlugin('src/components', 'internal/views')
    const result = await plugin.config(
      { root: dir, server: { cors: false } },
      { command: 'serve', mode: 'development' },
    )

    // `server.cors = false` explicitly DISABLES cors — `!false` is `true`,
    // so a naive `if (!userConfig.server?.cors)` check would wrongly treat
    // this the same as "unset" and clobber it with the localhost default.
    // The fix checks `=== undefined` specifically; this pins that.
    expect(result.server.cors).toBeUndefined()
  })
})

describe('resolveId hook', () => {
  let dir: string

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  test('resolves the compiler\'s ./foo.client.js specifier back to ./foo.tsx', async () => {
    dir = await mkdtemp(join(tmpdir(), 'barefoot-plugin-resolveid-'))
    await mkdir(join(dir, 'src/components'), { recursive: true })
    await writeFile(join(dir, 'src/components/signals.tsx'), '\'use client\'\nexport const x = 1')

    const plugin = makePlugin('src/components', 'internal/views')
    const importer = join(dir, 'src/components/consumer.tsx')
    const resolved = plugin.resolveId('./signals.client.js', importer)

    expect(resolved).toBe(join(dir, 'src/components/signals.tsx'))
  })

  test('leaves a bare/alias specifier untouched (returns null)', () => {
    const plugin = makePlugin('src/components', 'internal/views')
    expect(plugin.resolveId('@/components/signals.client.js', '/a/consumer.tsx')).toBeNull()
  })

  test('resolves a @bf-child: marker to the named child\'s real absolute path once discovered', async () => {
    dir = await mkdtemp(join(tmpdir(), 'barefoot-plugin-resolveid-bfchild-'))
    await mkdir(join(dir, 'src/components'), { recursive: true })
    await writeFile(join(dir, 'src/components/Parent.tsx'), '\'use client\'\nexport function Parent() { return <div/> }')
    await writeFile(join(dir, 'src/components/Child.tsx'), '\'use client\'\nexport function Child() { return <div/> }')

    const plugin = makePlugin('src/components', 'internal/views')
    await plugin.config({ root: dir }, { command: 'build', mode: 'production' })
    await plugin.configResolved({ root: dir, base: '/', build: { outDir: 'dist', manifest: true } })

    const resolved = plugin.resolveId('/* @bf-child:Child */', join(dir, 'src/components/Parent.tsx'))
    expect(resolved).toBe(join(dir, 'src/components/Child.tsx'))
  })

  test('falls back to the shared no-op virtual module for an unresolvable @bf-child: name', async () => {
    dir = await mkdtemp(join(tmpdir(), 'barefoot-plugin-resolveid-bfchild-unknown-'))
    await mkdir(join(dir, 'src/components'), { recursive: true })

    const plugin = makePlugin('src/components', 'internal/views')
    await plugin.config({ root: dir }, { command: 'build', mode: 'production' })
    await plugin.configResolved({ root: dir, base: '/', build: { outDir: 'dist', manifest: true } })

    const resolved = plugin.resolveId('/* @bf-child:Nonexistent */', join(dir, 'src/components/Parent.tsx'))
    expect(resolved).toEqual({ id: '\0barefoot-bf-child-noop', moduleSideEffects: false })

    // `load` serves that id as an empty module — Rollup's own tree-shaking
    // (moduleSideEffects: false) then elides the bare import entirely.
    expect(plugin.load('\0barefoot-bf-child-noop')).toBe('')
    expect(plugin.load('/some/other/module.tsx')).toBeNull()
  })
})

describe('transform hook', () => {
  let dir: string

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  async function setup() {
    dir = await mkdtemp(join(tmpdir(), 'barefoot-plugin-transform-'))
    await mkdir(join(dir, 'src/components'), { recursive: true })
    const plugin = makePlugin('src/components', 'internal/views')
    await plugin.config({ root: dir }, { command: 'build', mode: 'production' })
    plugin.configResolved({
      root: dir,
      base: '/',
      build: { outDir: 'dist', manifest: true },
    })
    return plugin
  }

  test('returns compiled client JS (not raw JSX) for a "use client" .tsx under components', async () => {
    const plugin = await setup()
    const source = '\'use client\'\nimport { createSignal } from \'@barefootjs/client\'\nexport function Counter() {\n  const [count, setCount] = createSignal(0)\n  return <button onClick={() => setCount(count() + 1)}>{count()}</button>\n}\n'
    const id = join(dir, 'src/components/Counter.tsx')

    const out = plugin.transform(source, id)

    expect(out).not.toBeNull()
    expect(out.code).toContain('createSignal')
    expect(out.code).not.toContain('use client')
    // The compiled output is plain JS: any JSX syntax that remains only
    // does so as a quoted string inside the hydration template literal
    // (`template: (_p) => \`<button ...>\``), never as a live JSX
    // expression the browser would need a JSX transform to parse.
    expect(out.code).toContain('hydrate(')
    expect(out.code).toMatch(/template:\s*\(_p\) => `<button/)
  })

  test('returns null for a .tsx file outside the configured components dirs', async () => {
    const plugin = await setup()
    const out = plugin.transform('export function X() { return <div/> }', join(dir, 'Outside.tsx'))
    expect(out).toBeNull()
  })

  test('returns null for a non-.tsx file', async () => {
    const plugin = await setup()
    const out = plugin.transform('export const x = 1', join(dir, 'src/components/util.ts'))
    expect(out).toBeNull()
  })
})

describe('writeBundle: manifest → scriptAssets resolution', () => {
  let dir: string

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  test('bakes the manifest-resolved URL into the template for a "use client" component, and emits no script registration for a server-only one', async () => {
    dir = await mkdtemp(join(tmpdir(), 'barefoot-plugin-writebundle-'))
    await mkdir(join(dir, 'src/components'), { recursive: true })
    await writeFile(
      join(dir, 'src/components/Counter.tsx'),
      '\'use client\'\nimport { createSignal } from \'@barefootjs/client\'\nexport function Counter() {\n  const [count, setCount] = createSignal(0)\n  return <button onClick={() => setCount(count() + 1)}>{count()}</button>\n}\n',
    )
    // #2767: a plain server component that merely RENDERS Counter must get
    // its own script registration too — it owns the `initChild('Counter', ...)`
    // call, not Counter itself.
    await writeFile(
      join(dir, 'src/components/Parent.tsx'),
      "import { Counter } from './Counter'\nexport function Parent() { return <div><Counter/></div> }",
    )
    await writeFile(
      join(dir, 'src/components/Greeting.tsx'),
      'export function Greeting() { return <p>Hi</p> }',
    )

    const templatesDir = join(dir, 'internal/views')
    // GoTemplateAdapter, not testAdapter: script registration ({{.Scripts
    // .Register "..."}}}) is exactly the surface this test asserts on, and
    // testAdapter (used elsewhere in this file for cheap transform/resolveId
    // coverage) doesn't implement `scriptAssets` at all — see PR1's
    // changeset, which wires scriptAssets into every DSL-template adapter
    // but not the CSR-oriented test adapter.
    const adapter = new GoTemplateAdapter({ packageName: 'main' })
    const plugin = makePlugin('src/components', 'internal/views', adapter)
    await plugin.config({ root: dir }, { command: 'build', mode: 'production' })
    plugin.configResolved({
      root: dir,
      base: '/static/build/',
      build: { outDir: 'dist', manifest: true },
    })

    // Fabricate the manifest Vite would have written by the time
    // `writeBundle` fires — this test targets scriptAssets resolution in
    // isolation, without paying for a real Vite build (see
    // e2e-vite-build.test.ts for that).
    await mkdir(join(dir, 'dist/.vite'), { recursive: true })
    await writeFile(
      join(dir, 'dist/.vite/manifest.json'),
      JSON.stringify({
        'src/components/Counter.tsx': { file: 'assets/Counter-abc123.js', isEntry: true },
        'src/components/Parent.tsx': { file: 'assets/Parent-def456.js', isEntry: true },
      }),
    )

    await plugin.writeBundle()

    const counterTpl = await readFile(join(templatesDir, `Counter${adapter.extension}`), 'utf8')
    const parentTpl = await readFile(join(templatesDir, `Parent${adapter.extension}`), 'utf8')
    const greetingTpl = await readFile(join(templatesDir, `Greeting${adapter.extension}`), 'utf8')

    expect(counterTpl).toContain('{{.Scripts.Register "/static/build/assets/Counter-abc123.js"}}')
    // The server parent needed a bundle too (#2767) and gets its own
    // registration, from its OWN manifest entry — not Counter's.
    expect(parentTpl).toContain('{{.Scripts.Register "/static/build/assets/Parent-def456.js"}}')
    // Genuinely server-only, no client descendant: never in the manifest →
    // scriptAssets resolves to [] → no script registration text at all.
    expect(greetingTpl).not.toContain('Scripts.Register')
    expect(greetingTpl).toContain('Hi')
  })

  test('does not refuse (BF103) a sibling-imported child rendered inside a .map() loop — the eager pass always registers every template together', async () => {
    dir = await mkdtemp(join(tmpdir(), 'barefoot-plugin-writebundle-bf103-'))
    await mkdir(join(dir, 'src/components'), { recursive: true })
    await writeFile(join(dir, 'src/components/Row.tsx'), '\'use client\'\nexport function Row(props: { label: string }) { return <li>{props.label}</li> }')
    await writeFile(
      join(dir, 'src/components/List.tsx'),
      [
        '\'use client\'',
        'import { createSignal } from \'@barefootjs/client\'',
        'import { Row } from \'./Row\'',
        'export function List() {',
        '  const [items] = createSignal([{ id: 1, label: \'a\' }])',
        '  return <ul>{items().map(item => <Row key={item.id} label={item.label} />)}</ul>',
        '}',
      ].join('\n'),
    )

    const templatesDir = join(dir, 'internal/views')
    const adapter = new GoTemplateAdapter({ packageName: 'main' })
    const plugin = makePlugin('src/components', 'internal/views', adapter)
    await plugin.config({ root: dir }, { command: 'build', mode: 'production' })
    plugin.configResolved({ root: dir, base: '/', build: { outDir: 'dist', manifest: true } })
    await mkdir(join(dir, 'dist/.vite'), { recursive: true })
    await writeFile(join(dir, 'dist/.vite/manifest.json'), '{}')

    // Would throw `[barefoot] compile failed: ... BF103` without
    // `siblingTemplatesRegistered: true` on the compileJSX calls.
    await expect(plugin.writeBundle()).resolves.toBeUndefined()

    const listTpl = await readFile(join(templatesDir, `List${adapter.extension}`), 'utf8')
    expect(listTpl).toContain('{{template "Row"')
  })
})

describe('BF003 through an aliased import', () => {
  let dir: string

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  const SERVER_LABEL = 'export function Label(props: { text: string }) { return <label>{props.text}</label> }'
  const CLIENT_LABEL = `'use client'\n${SERVER_LABEL}`

  function formSource(importLine: string, tag = 'Label'): string {
    return [
      '\'use client\'',
      'import { createSignal } from \'@barefootjs/client\'',
      importLine,
      'export function Form() {',
      '  const [name] = createSignal(\'a\')',
      `  return <${tag} text={name()} />`,
      '}',
    ].join('\n')
  }

  interface Project {
    /** Files under the project root. */
    files: Record<string, string>
    /** `compilerOptions.paths` of the project `tsconfig.json`; omitted writes no tsconfig. */
    tsconfigPaths?: Record<string, string[]>
    /** Vite `resolve.alias`, replacements relative to the project root. */
    alias?: { find: string; replacement: string }[]
    /** Vite `resolve.extensions`; omitted leaves Vite's default order. */
    extensions?: string[]
  }

  async function buildWith(project: Project): Promise<AnyPlugin> {
    dir = await mkdtemp(join(tmpdir(), 'barefoot-plugin-bf003-alias-'))
    for (const [rel, content] of Object.entries(project.files)) {
      await mkdir(join(dir, rel, '..'), { recursive: true })
      await writeFile(join(dir, rel), content)
    }
    if (project.tsconfigPaths) {
      await writeFile(
        join(dir, 'tsconfig.json'),
        JSON.stringify({ compilerOptions: { baseUrl: '.', paths: project.tsconfigPaths } }),
      )
    }
    const plugin = makePlugin('src/components', 'internal/views', new GoTemplateAdapter({ packageName: 'main' }))
    await plugin.config({ root: dir }, { command: 'build', mode: 'production' })
    plugin.configResolved({
      root: dir,
      base: '/',
      build: { outDir: 'dist', manifest: true },
      resolve: {
        alias: (project.alias ?? []).map(a => ({ find: a.find, replacement: join(dir, a.replacement) })),
        extensions: project.extensions,
      },
    })
    await mkdir(join(dir, 'dist/.vite'), { recursive: true })
    await writeFile(join(dir, 'dist/.vite/manifest.json'), '{}')
    return plugin
  }

  const labelProject = (label: string, extra: Partial<Project>): Project => ({
    files: {
      'src/components/ui/label.tsx': label,
      'src/components/Form.tsx': formSource('import { Label } from \'@/components/ui/label\''),
    },
    ...extra,
  })

  // The per-file compile cannot resolve `@/…`, so before the corpus check
  // this built clean and `Label` never hydrated.
  test('the eager pass refuses a "use client" file importing a no-directive component (tsconfig paths to the sources)', async () => {
    const plugin = await buildWith(labelProject(SERVER_LABEL, { tsconfigPaths: { '@/*': ['./src/*'] } }))
    await expect(plugin.writeBundle()).rejects.toThrow(/BF003[\s\S]*'Label' from '@\/components\/ui\/label'/)
  })

  // This repo's apps map the alias to the compiled templates, which may not
  // exist yet when the check runs. The emitted path maps back to its source.
  test('tsconfig paths to the emitted templates resolve back to the source', async () => {
    const plugin = await buildWith(
      labelProject(SERVER_LABEL, { tsconfigPaths: { '@/components/*': ['./internal/views/*'] } }),
    )
    await expect(plugin.writeBundle()).rejects.toThrow(/BF003[\s\S]*'Label' from '@\/components\/ui\/label'/)
  })

  test('a Vite resolve.alias to the sources is honored', async () => {
    const plugin = await buildWith(labelProject(SERVER_LABEL, { alias: [{ find: '@', replacement: 'src' }] }))
    await expect(plugin.writeBundle()).rejects.toThrow(/BF003[\s\S]*'Label' from '@\/components\/ui\/label'/)
  })

  test('the same import builds once the target has "use client"', async () => {
    const plugin = await buildWith(labelProject(CLIENT_LABEL, { tsconfigPaths: { '@/*': ['./src/*'] } }))
    await expect(plugin.writeBundle()).resolves.toBeUndefined()
  })

  // Discovery and the per-file compile agree on what counts as the directive.
  test('a target whose "use client" follows another directive builds', async () => {
    const plugin = await buildWith(
      labelProject(`'use strict'\n${CLIENT_LABEL}`, { tsconfigPaths: { '@/*': ['./src/*'] } }),
    )
    await expect(plugin.writeBundle()).resolves.toBeUndefined()
  })

  // Without a configuration that says where `@/…` points, a file sharing
  // the name and the path suffix is not evidence of the import's target.
  test('an alias nobody configured is not reported', async () => {
    const plugin = await buildWith(labelProject(SERVER_LABEL, {}))
    await expect(plugin.writeBundle()).resolves.toBeUndefined()
  })

  const twoCards = (alias: string): Project => ({
    files: {
      'src/components/client/components/card.tsx':
        '\'use client\'\nexport function Card(props: { text: string }) { return <p>{props.text}</p> }',
      'src/components/server/components/card.tsx':
        'export function Card(props: { text: string }) { return <p>{props.text}</p> }',
      'src/components/Form.tsx': formSource('import { Card } from \'@/components/card\'', 'Card'),
    },
    alias: [{ find: '@', replacement: alias }],
  })

  // Two discovered files export `Card` under the same path suffix. Only the
  // alias says which one the import means.
  test('an alias that targets the client file builds beside an unrelated server file of the same name', async () => {
    const plugin = await buildWith(twoCards('src/components/client'))
    await expect(plugin.writeBundle()).resolves.toBeUndefined()
  })

  test('the same alias pointed at the server file is refused, naming that file', async () => {
    const plugin = await buildWith(twoCards('src/components/server'))
    await expect(plugin.writeBundle()).rejects.toThrow(/BF003[\s\S]*server\/components\/card\.tsx/)
  })

  // Vite tries `.js` before `.tsx` (`resolve.extensions`), so `@/card`
  // loads the plain module and the discovered server `card.tsx` beside it
  // is not the import's target.
  const jsBesideTsx = (extensions?: string[]): Project => ({
    files: {
      'src/components/card.js': 'export function Card() { return null }',
      'src/components/card.tsx': 'export function Card(props: { text: string }) { return <p>{props.text}</p> }',
      'src/components/Form.tsx': formSource('import { Card } from \'@/card\'', 'Card'),
    },
    alias: [{ find: '@', replacement: 'src/components' }],
    extensions,
  })

  test('a plain module Vite resolves ahead of a same-named server component is not reported', async () => {
    const plugin = await buildWith(jsBesideTsx())
    await expect(plugin.writeBundle()).resolves.toBeUndefined()
  })

  test('the configured resolve.extensions order decides which of the two files is the target', async () => {
    const plugin = await buildWith(jsBesideTsx(['.tsx', '.js']))
    await expect(plugin.writeBundle()).rejects.toThrow(/BF003[\s\S]*'Card' from '@\/card'/)
  })

  test('a default import is matched to the default export whatever its local name', async () => {
    const plugin = await buildWith({
      files: {
        'src/components/ui/label.tsx':
          'export default function Label(props: { text: string }) { return <label>{props.text}</label> }',
        'src/components/Form.tsx': formSource('import FieldLabel from \'@/components/ui/label\'', 'FieldLabel'),
      },
      tsconfigPaths: { '@/*': ['./src/*'] },
    })
    await expect(plugin.writeBundle()).rejects.toThrow(/BF003[\s\S]*'FieldLabel' from '@\/components\/ui\/label'/)
  })
})

describe('#2992: cross-file type resolution is independent of file discovery order', () => {
  let dir: string

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  // #2992 (fixed): `GoTemplateAdapter.buildLocalTypeTables` used to populate
  // its cross-file type registry (`crossFileTypeAliases` /
  // `crossFileStructFields` / `crossFileTypeDefinitions`, #2984) purely as a
  // side effect of compiling the type's DEFINING file — so a consumer only
  // resolved a borrowed type when the definer had already compiled first.
  // `discoverComponentFiles` (`packages/vite/src/discover.ts`) sorts
  // filenames alphabetically, not by import graph, so `App.tsx` (the
  // consumer here) compiles before `Zebra.tsx` (the definer of the
  // `Dashboard` type App imports) in the real `writeBundle` pass — the
  // unfavorable order this test exercises.
  //
  // `ensureCrossFileTypes` now resolves a not-yet-registered relative import
  // by reading and analyzing the definer file directly
  // (`resolveRelativeImportToFile` + `analyzeComponent`/`buildMetadata`,
  // `@barefootjs/jsx`) BEFORE a consumer's own resolution loop runs, so
  // `App.tsx` here resolves `Dashboard` correctly regardless of which file
  // this build happened to discover first.
  test('App.tsx (consumer, sorts first) importing a type from Zebra.tsx (definer, sorts second) resolves the real struct in the real writeBundle pass', async () => {
    dir = await mkdtemp(join(tmpdir(), 'barefoot-plugin-2992-'))
    await mkdir(join(dir, 'src/components'), { recursive: true })
    await writeFile(
      join(dir, 'src/components/Zebra.tsx'),
      [
        '\'use client\'',
        'export type Dashboard = {',
        '  title: string',
        '  items: { id: string; label: string }[]',
        '}',
        'export function Zebra({ data }: { data: Dashboard }) {',
        '  return (',
        '    <section>',
        '      <h1>{data.title}</h1>',
        '    </section>',
        '  )',
        '}',
        '',
      ].join('\n'),
    )
    await writeFile(
      join(dir, 'src/components/App.tsx'),
      [
        '\'use client\'',
        'import { createSignal } from \'@barefootjs/client\'',
        'import { Zebra, type Dashboard } from \'./Zebra\'',
        'export function App() {',
        '  const [data] = createSignal<Dashboard>({ title: \'hello\', items: [] })',
        '  return <Zebra data={data()} />',
        '}',
        '',
      ].join('\n'),
    )

    const templatesDir = join(dir, 'internal/views')
    const adapter = new GoTemplateAdapter({ packageName: 'main' })
    const plugin = makePlugin('src/components', 'internal/views', adapter)
    await plugin.config({ root: dir }, { command: 'build', mode: 'production' })
    plugin.configResolved({
      root: dir,
      base: '/',
      build: { outDir: 'dist', manifest: true },
    })
    await mkdir(join(dir, 'dist/.vite'), { recursive: true })
    await writeFile(
      join(dir, 'dist/.vite/manifest.json'),
      JSON.stringify({
        'src/components/App.tsx': { file: 'assets/App-abc123.js', isEntry: true },
        'src/components/Zebra.tsx': { file: 'assets/Zebra-def456.js', isEntry: true },
      }),
    )

    await plugin.writeBundle()

    // The adapter's generated Go struct/constructor output lands in the
    // per-component `.types` fragment next to the template (see
    // `packages/vite/src/emit.ts`), not inlined into the `.go` template
    // itself.
    const appTypes = await readFile(join(templatesDir, 'App.types'), 'utf8')

    // `App.tsx` compiles before `Zebra.tsx` in real alphabetical discovery
    // order, but `ensureCrossFileTypes` resolves `Dashboard` against
    // `Zebra.tsx` on disk before this assertion's data is generated — the
    // pre-#2984 `interface{}`/`nil` fallback no longer fires.
    expect(appTypes).not.toContain('Data interface{}')
    expect(appTypes).toMatch(/Data\s+Dashboard/)
    expect(appTypes).toMatch(/Data:\s*Dashboard\{/)

    // Zebra.tsx must still own its own `Dashboard` struct declaration —
    // `ensureCrossFileTypes`'s speculative scan of it must not ALSO emit a
    // duplicate declaration into App's own `.types` fragment.
    expect(appTypes).not.toContain('type Dashboard struct')
  })

  // Pullfrog's review of this PR caught a real gap the test above didn't
  // exercise: `Dashboard.items` is an ANONYMOUS nested object
  // (`{ id, label }[]`), covered by `ensureCrossFileTypes`'s
  // `synthObjectStructNames` seeding — but a field referencing ANOTHER
  // NAMED type the SAME definer file declares (`Dashboard.widget: Widget`)
  // resolves through `state.localStructFields`/`localTypeAliases`
  // (`typeInfoToGo`'s `'interface'` case, `type/type-codegen.ts`), which
  // `ensureCrossFileTypes` used to never seed for the scanned definer. That
  // silently fell back to `interface{}`/`map[string]interface{}` in the
  // unfavorable order — WORSE than the pre-#2992 fallback, because App's
  // baked composite-literal initial value then assigned a
  // `map[string]interface{}` to a field Zebra's own struct declares as the
  // named `Widget` type: a Go COMPILE error, not just a content divergence.
  test('a nested field referencing ANOTHER named type the definer also declares resolves correctly, not as map[string]interface{}', async () => {
    dir = await mkdtemp(join(tmpdir(), 'barefoot-plugin-2992-named-'))
    await mkdir(join(dir, 'src/components'), { recursive: true })
    await writeFile(
      join(dir, 'src/components/Zebra.tsx'),
      [
        '\'use client\'',
        'export type Widget = {',
        '  name: string',
        '}',
        'export type Dashboard = {',
        '  title: string',
        '  widget: Widget',
        '}',
        'export function Zebra({ data }: { data: Dashboard }) {',
        '  return (',
        '    <section>',
        '      <h1>{data.title}</h1>',
        '    </section>',
        '  )',
        '}',
        '',
      ].join('\n'),
    )
    await writeFile(
      join(dir, 'src/components/App.tsx'),
      [
        '\'use client\'',
        'import { createSignal } from \'@barefootjs/client\'',
        'import { Zebra, type Dashboard } from \'./Zebra\'',
        'export function App() {',
        '  const [data] = createSignal<Dashboard>({ title: \'hello\', widget: { name: \'w\' } })',
        '  return <Zebra data={data()} />',
        '}',
        '',
      ].join('\n'),
    )

    const templatesDir = join(dir, 'internal/views')
    const adapter = new GoTemplateAdapter({ packageName: 'main' })
    const plugin = makePlugin('src/components', 'internal/views', adapter)
    await plugin.config({ root: dir }, { command: 'build', mode: 'production' })
    plugin.configResolved({
      root: dir,
      base: '/',
      build: { outDir: 'dist', manifest: true },
    })
    await mkdir(join(dir, 'dist/.vite'), { recursive: true })
    await writeFile(
      join(dir, 'dist/.vite/manifest.json'),
      JSON.stringify({
        'src/components/App.tsx': { file: 'assets/App-abc123.js', isEntry: true },
        'src/components/Zebra.tsx': { file: 'assets/Zebra-def456.js', isEntry: true },
      }),
    )

    await plugin.writeBundle()

    const appTypes = await readFile(join(templatesDir, 'App.types'), 'utf8')

    // The composite-literal initial value's `widget` field must bake
    // against the real `Widget` struct type — not a `map[string]interface{}`
    // literal, which would be invalid Go when assigned to a field Zebra's
    // own struct (in Zebra.types, not here) declares as `Widget`.
    expect(appTypes).toMatch(/Widget:\s*Widget\{/)
    expect(appTypes).not.toMatch(/Widget:\s*map\[string\]interface\{\}/)
    // Neither Dashboard nor Widget's OWN struct declaration belongs here —
    // Zebra.tsx owns both; App.types must not duplicate them.
    expect(appTypes).not.toContain('type Widget struct')
    expect(appTypes).not.toContain('type Dashboard struct')
  })
})

describe('afterEmit', () => {
  let dir: string

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  test('writeBundle calls afterEmit once with mode "build", per-file types, and resolved dir paths', async () => {
    dir = await mkdtemp(join(tmpdir(), 'barefoot-plugin-aftertemit-build-'))
    await mkdir(join(dir, 'src/components'), { recursive: true })
    await writeFile(
      join(dir, 'src/components/Counter.tsx'),
      '\'use client\'\nimport { createSignal } from \'@barefootjs/client\'\nexport function Counter() {\n  const [count, setCount] = createSignal(0)\n  return <button onClick={() => setCount(count() + 1)}>{count()}</button>\n}\n',
    )

    const templatesDir = join(dir, 'internal/views')
    const adapter = new GoTemplateAdapter({ packageName: 'main' })
    const calls: unknown[] = []
    const plugin = barefoot({
      adapter,
      components: ['src/components'],
      templates: templatesDir,
      afterEmit: async ctx => { calls.push(ctx) },
    })
    await plugin.config({ root: dir }, { command: 'build', mode: 'production' })
    plugin.configResolved({
      root: dir,
      base: '/static/build/',
      build: { outDir: 'dist', manifest: true },
    })

    await mkdir(join(dir, 'dist/.vite'), { recursive: true })
    await writeFile(
      join(dir, 'dist/.vite/manifest.json'),
      JSON.stringify({
        'src/components/Counter.tsx': { file: 'assets/Counter-abc123.js', isEntry: true },
      }),
    )

    await plugin.writeBundle()

    expect(calls).toHaveLength(1)
    const ctx = calls[0] as {
      types: Map<string, string>
      projectDir: string
      templatesDir: string
      outDir: string
      mode: string
    }
    expect(ctx.mode).toBe('build')
    expect(ctx.projectDir).toBe(dir)
    expect(ctx.templatesDir).toBe(templatesDir)
    expect(ctx.outDir).toBe(join(dir, 'dist'))
    expect(ctx.types.size).toBe(1)
    const [[key, content]] = ctx.types
    expect(key).toBe(join(dir, 'src/components/Counter.tsx'))
    expect(content).toContain('CounterProps')
    // Never handed emitted client JS — narrow by construction, not just by
    // convention. `ctx` has no field that could carry it.
    expect(Object.keys(ctx).sort()).toEqual(['mode', 'outDir', 'projectDir', 'templatesDir', 'types'])
  })

  test('writeBundle does not call afterEmit when the option is omitted', async () => {
    dir = await mkdtemp(join(tmpdir(), 'barefoot-plugin-aftertemit-omitted-'))
    await mkdir(join(dir, 'src/components'), { recursive: true })
    await writeFile(join(dir, 'src/components/Greeting.tsx'), 'export function Greeting() { return <p>Hi</p> }')

    const plugin = makePlugin('src/components', join(dir, 'internal/views'), new GoTemplateAdapter({ packageName: 'main' }))
    await plugin.config({ root: dir }, { command: 'build', mode: 'production' })
    plugin.configResolved({ root: dir, base: '/', build: { outDir: 'dist', manifest: true } })
    await mkdir(join(dir, 'dist/.vite'), { recursive: true })
    await writeFile(join(dir, 'dist/.vite/manifest.json'), '{}')

    // Would throw if the plugin unconditionally called a non-existent
    // afterEmit — this just needs to not blow up.
    await expect(plugin.writeBundle()).resolves.toBeUndefined()
  })
})
