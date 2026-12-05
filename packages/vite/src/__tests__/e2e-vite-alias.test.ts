/**
 * Real `vite build` coverage for BF003 across an alias. The check asks Vite
 * where each aliased specifier lands, so these cases are Vite's own
 * resolution rules seen through the check: which alias applies, the
 * `resolve.extensions` order, and the `.js` → `.tsx` fallback for an
 * import written in a TypeScript file.
 *
 * Each project is written under this package so `@barefootjs/client`
 * resolves the way it does for `../../e2e-fixture`.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { build } from 'vite'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { GoTemplateAdapter } from '@barefootjs/go-template/adapter'
import { barefoot } from '../plugin.ts'

const PACKAGE_ROOT = resolve(import.meta.dirname, '../..')

const SERVER_CARD = 'export function Card(props: { text: string }) { return <p>{props.text}</p> }'
const CLIENT_CARD = `'use client'\n${SERVER_CARD}`
const PLAIN_CARD = 'export function Card() { return null }'

function form(specifier: string): string {
  return [
    "'use client'",
    "import { createSignal } from '@barefootjs/client'",
    `import { Card } from '${specifier}'`,
    'export function Form() {',
    "  const [name] = createSignal('a')",
    '  return <Card text={name()} />',
    '}',
  ].join('\n')
}

interface Project {
  /** Files under `src/components`. */
  files: Record<string, string>
  /** What `@` points at, relative to the project root. */
  alias: string
  extensions?: string[]
  preserveSymlinks?: boolean
  /** Symlinks under `src/components`: link → target, both relative to the project root. */
  links?: Record<string, string>
  /** Files outside `src/components`, relative to the project root. */
  outside?: Record<string, string>
}

describe('e2e: vite build, BF003 follows the file Vite resolves', () => {
  let root: string

  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true })
  })

  async function buildProject(project: Project): Promise<void> {
    root = await mkdtemp(join(PACKAGE_ROOT, '.e2e-alias-'))
    for (const [rel, content] of Object.entries(project.files)) {
      const file = join(root, 'src/components', rel)
      await mkdir(join(file, '..'), { recursive: true })
      await writeFile(file, content)
    }
    for (const [rel, content] of Object.entries(project.outside ?? {})) {
      const file = join(root, rel)
      await mkdir(join(file, '..'), { recursive: true })
      await writeFile(file, content)
    }
    for (const [link, target] of Object.entries(project.links ?? {})) {
      const file = join(root, 'src/components', link)
      await mkdir(join(file, '..'), { recursive: true })
      await symlink(join(root, target), file)
    }
    await build({
      configFile: false,
      root,
      logLevel: 'silent',
      resolve: {
        alias: [{ find: '@', replacement: join(root, project.alias) }],
        ...(project.extensions ? { extensions: project.extensions } : {}),
        ...(project.preserveSymlinks ? { preserveSymlinks: true } : {}),
      },
      build: { outDir: join(root, 'dist'), emptyOutDir: true },
      plugins: [
        barefoot({
          adapter: new GoTemplateAdapter({ packageName: 'main' }),
          components: ['src/components'],
          templates: join(root, 'views'),
        }),
      ],
    })
  }

  const BF003 = /BF003[\s\S]*'Card' from '@\/card/

  test('an alias to a server component is refused', async () => {
    await expect(
      buildProject({ files: { 'card.tsx': SERVER_CARD, 'Form.tsx': form('@/card') }, alias: 'src/components' }),
    ).rejects.toThrow(BF003)
  }, 60_000)

  test('the same import builds once the target has "use client"', async () => {
    await expect(
      buildProject({ files: { 'card.tsx': CLIENT_CARD, 'Form.tsx': form('@/card') }, alias: 'src/components' }),
    ).resolves.toBeUndefined()
  }, 60_000)

  // Two discovered files export `Card` under the same path suffix. Only the
  // alias says which one the import means.
  const twoCards = (alias: string): Project => ({
    files: { 'client/card.tsx': CLIENT_CARD, 'server/card.tsx': SERVER_CARD, 'Form.tsx': form('@/card') },
    alias,
  })

  test('an alias that targets the client file builds beside an unrelated server file of the same name', async () => {
    await expect(buildProject(twoCards('src/components/client'))).resolves.toBeUndefined()
  }, 60_000)

  test('the same alias pointed at the server file is refused, naming that file', async () => {
    await expect(buildProject(twoCards('src/components/server'))).rejects.toThrow(/BF003[\s\S]*server\/card\.tsx/)
  }, 60_000)

  const jsBesideTsx = (extensions?: string[]): Project => ({
    files: { 'card.js': PLAIN_CARD, 'card.tsx': SERVER_CARD, 'Form.tsx': form('@/card') },
    alias: 'src/components',
    extensions,
  })

  test('a plain module ahead of a same-named server component in the default extension order builds', async () => {
    await expect(buildProject(jsBesideTsx())).resolves.toBeUndefined()
  }, 60_000)

  test('with `.tsx` first, the server component is the target and the build is refused', async () => {
    await expect(buildProject(jsBesideTsx(['.tsx', '.js']))).rejects.toThrow(BF003)
  }, 60_000)

  // Vite resolves a `.js` specifier written in a TypeScript file to the
  // `.tsx` beside it when no `.js` file is there.
  test('an explicit `.js` specifier that Vite resolves to a server `.tsx` is refused', async () => {
    await expect(
      buildProject({ files: { 'card.tsx': SERVER_CARD, 'Form.tsx': form('@/card.js') }, alias: 'src/components' }),
    ).rejects.toThrow(BF003)
  }, 60_000)

  test('an explicit `.js` specifier whose `.js` file exists builds', async () => {
    await expect(
      buildProject({
        files: { 'card.js': PLAIN_CARD, 'card.tsx': SERVER_CARD, 'Form.tsx': form('@/card.js') },
        alias: 'src/components',
      }),
    ).resolves.toBeUndefined()
  }, 60_000)
  // Vite resolves a symlinked file to its real path; the corpus lists the link.
  test('an alias to a symlinked server component is refused', async () => {
    await expect(
      buildProject({
        files: { 'Form.tsx': form('@/card') },
        links: { 'card.tsx': 'shared/card.tsx' },
        outside: { 'shared/card.tsx': SERVER_CARD },
        alias: 'src/components',
      }),
    ).rejects.toThrow(BF003)
  }, 60_000)

  test('the same symlink to a client component builds', async () => {
    await expect(
      buildProject({
        files: { 'Form.tsx': form('@/card') },
        links: { 'card.tsx': 'shared/card.tsx' },
        outside: { 'shared/card.tsx': CLIENT_CARD },
        alias: 'src/components',
      }),
    ).resolves.toBeUndefined()
  }, 60_000)

  // With `preserveSymlinks`, Vite keeps the path as written: `@/card` is
  // `shared/card.tsx`, a file outside the corpus, and the link to it under
  // `src/components` is another module.
  test('with preserveSymlinks, an import of a file outside the corpus is not matched to a link to it', async () => {
    await expect(
      buildProject({
        files: { 'Form.tsx': form('@/card') },
        links: { 'card.tsx': 'shared/card.tsx' },
        outside: { 'shared/card.tsx': SERVER_CARD },
        alias: 'shared',
        preserveSymlinks: true,
      }),
    ).resolves.toBeUndefined()
  }, 60_000)

  test('with preserveSymlinks, an alias to the link itself is still refused', async () => {
    await expect(
      buildProject({
        files: { 'Form.tsx': form('@/card') },
        links: { 'card.tsx': 'shared/card.tsx' },
        outside: { 'shared/card.tsx': SERVER_CARD },
        alias: 'src/components',
        preserveSymlinks: true,
      }),
    ).rejects.toThrow(BF003)
  }, 60_000)
})
