import { afterEach, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCorpusImportResolver } from '../corpus-import-resolver.ts'

// No tsconfig is reachable from this root, so only `resolve.alias` decides.
const ROOT = '/nonexistent-bf-root/app'
const CARD = `${ROOT}/src/components/card.tsx`
const PANEL = `${ROOT}/src/components/panel/index.tsx`
const files = [
  { absPath: CARD, emittedPath: `${ROOT}/dist/components/card.tsx` },
  { absPath: PANEL, emittedPath: `${ROOT}/dist/components/panel/index.tsx` },
]
const IMPORTER = `${ROOT}/src/components/form.tsx`

describe('createCorpusImportResolver — Vite resolve.alias', () => {
  test('a string alias matches a `find/` prefix and resolves to a source file', () => {
    const resolveImport = createCorpusImportResolver({
      root: ROOT,
      aliases: [{ find: '@', replacement: `${ROOT}/src` }],
      files,
    })
    expect(resolveImport('@/components/card', IMPORTER)).toBe(CARD)
    expect(resolveImport('@/components/card.tsx', IMPORTER)).toBe(CARD)
    expect(resolveImport('@/components/panel', IMPORTER)).toBe(PANEL)
    expect(resolveImport('@/components/panel/index', IMPORTER)).toBe(PANEL)
  })

  test('an alias to the emitted directory maps back to the source', () => {
    const resolveImport = createCorpusImportResolver({
      root: ROOT,
      aliases: [{ find: '@', replacement: './dist' }],
      files,
    })
    expect(resolveImport('@/components/card', IMPORTER)).toBe(CARD)
    expect(resolveImport('@/components/panel', IMPORTER)).toBe(PANEL)
  })

  test('a string alias does not match a specifier that only starts with the same characters', () => {
    const resolveImport = createCorpusImportResolver({
      root: ROOT,
      aliases: [{ find: '@', replacement: `${ROOT}/src` }],
      files,
    })
    expect(resolveImport('@scope/components/card', IMPORTER)).toBeNull()
  })

  test('a RegExp alias replaces the match', () => {
    const resolveImport = createCorpusImportResolver({
      root: ROOT,
      aliases: [{ find: /^~\//, replacement: `${ROOT}/src/components/` }],
      files,
    })
    expect(resolveImport('~/card', IMPORTER)).toBe(CARD)
  })

  test('the first matching alias decides, even when it leaves the corpus', () => {
    const resolveImport = createCorpusImportResolver({
      root: ROOT,
      aliases: [
        { find: '@/components', replacement: `${ROOT}/vendor` },
        { find: '@', replacement: `${ROOT}/src` },
      ],
      files,
    })
    expect(resolveImport('@/components/card', IMPORTER)).toBeNull()
  })

  test('an alias to another package, a file outside the corpus, and an unconfigured specifier resolve to nothing', () => {
    const resolveImport = createCorpusImportResolver({
      root: ROOT,
      aliases: [
        { find: 'ui-kit', replacement: 'some-other-kit' },
        { find: '@', replacement: `${ROOT}/src` },
      ],
      files,
    })
    expect(resolveImport('ui-kit/components/card', IMPORTER)).toBeNull()
    expect(resolveImport('@/components/missing', IMPORTER)).toBeNull()
    expect(resolveImport('some-package/components/card', IMPORTER)).toBeNull()
  })
})

describe('createCorpusImportResolver — the file Vite loads', () => {
  let dir: string

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  async function project(onDisk: string[]): Promise<{ card: string; importer: string }> {
    dir = await mkdtemp(join(tmpdir(), 'barefoot-corpus-resolver-'))
    await mkdir(join(dir, 'src'), { recursive: true })
    for (const rel of onDisk) await writeFile(join(dir, rel), '')
    return { card: join(dir, 'src/card.tsx'), importer: join(dir, 'src/form.tsx') }
  }

  test('a file with an earlier extension beside the discovered one is the target, and it is not in the corpus', async () => {
    const { card, importer } = await project(['src/card.js', 'src/card.tsx'])
    const resolveImport = createCorpusImportResolver({
      root: dir,
      aliases: [{ find: '@', replacement: join(dir, 'src') }],
      files: [{ absPath: card }],
    })
    expect(resolveImport('@/card', importer)).toBeNull()
    // Naming the extension selects that file.
    expect(resolveImport('@/card.tsx', importer)).toBe(card)
  })

  test('resolve.extensions reorders the candidates', async () => {
    const { card, importer } = await project(['src/card.js', 'src/card.tsx'])
    const resolveImport = createCorpusImportResolver({
      root: dir,
      aliases: [{ find: '@', replacement: join(dir, 'src') }],
      extensions: ['.tsx', '.js'],
      files: [{ absPath: card }],
    })
    expect(resolveImport('@/card', importer)).toBe(card)
  })

  test('a file beside the discovered one with a later extension does not displace it', async () => {
    const { card, importer } = await project(['src/card.json', 'src/card.tsx'])
    const resolveImport = createCorpusImportResolver({
      root: dir,
      aliases: [{ find: '@', replacement: join(dir, 'src') }],
      files: [{ absPath: card }],
    })
    expect(resolveImport('@/card', importer)).toBe(card)
  })
})
