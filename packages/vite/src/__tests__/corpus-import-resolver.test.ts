import { afterEach, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCorpusImportResolver, type ModuleResolver } from '../corpus-import-resolver.ts'

// No tsconfig is reachable from this root, so only Vite's answer decides.
const ROOT = '/nonexistent-bf-root/app'
const CARD = `${ROOT}/src/components/card.tsx`
const PANEL = `${ROOT}/src/components/panel/index.tsx`
const files = [
  { absPath: CARD, emittedPath: `${ROOT}/dist/components/card.tsx` },
  { absPath: PANEL, emittedPath: `${ROOT}/dist/components/panel/index.tsx` },
]
const IMPORTER = `${ROOT}/src/components/form.tsx`

/** A resolver over `answers`, as Vite would give them; anything else is unresolved. */
function place(source: string, answers: Record<string, string>, root = ROOT) {
  const resolveModule: ModuleResolver = async s => answers[s] ?? null
  return createCorpusImportResolver({
    root,
    files,
    resolveModule,
    imports: [{ source, importerPath: IMPORTER }],
  }).then(resolveImport => resolveImport(source, IMPORTER))
}

describe("createCorpusImportResolver: Vite's answer", () => {
  test('a resolved source file is that file', async () => {
    expect(await place('@/components/card', { '@/components/card': CARD })).toBe(CARD)
  })

  test('a query on the module id is ignored', async () => {
    expect(await place('@/components/card', { '@/components/card': `${CARD}?v=abc` })).toBe(CARD)
  })

  test('a resolved emitted copy maps back to its source', async () => {
    expect(await place('@/components/card', { '@/components/card': `${ROOT}/dist/components/card.tsx` })).toBe(CARD)
  })

  // Vite's alias plugin hands back the rewritten path when no file is there.
  test('a rewritten path with no file behind it names an emitted copy still to be written', async () => {
    expect(await place('@/components/card', { '@/components/card': `${ROOT}/dist/components/card` })).toBe(CARD)
    expect(await place('@/components/panel', { '@/components/panel': `${ROOT}/dist/components/panel` })).toBe(PANEL)
  })

  test('a module outside the corpus, a virtual module and an unresolved specifier are not placed', async () => {
    expect(await place('@/vendor/card', { '@/vendor/card': `${ROOT}/vendor/card` })).toBeNull()
    expect(await place('virtual:thing', { 'virtual:thing': '\0virtual:thing' })).toBeNull()
    expect(await place('some-package/card', {})).toBeNull()
  })

  test('an import the check never registered is not placed', async () => {
    const resolveImport = await createCorpusImportResolver({
      root: ROOT,
      files,
      resolveModule: async () => CARD,
      imports: [],
    })
    expect(resolveImport('@/components/card', IMPORTER)).toBeNull()
  })
})

describe('createCorpusImportResolver: tsconfig paths', () => {
  let dir: string

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  async function project(): Promise<{ card: string; importer: string }> {
    dir = await mkdtemp(join(tmpdir(), 'barefoot-corpus-resolver-'))
    await mkdir(join(dir, 'src'), { recursive: true })
    await writeFile(join(dir, 'src/card.tsx'), '')
    await writeFile(join(dir, 'src/other.js'), '')
    await writeFile(join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@/*': ['./src/*'] } } }))
    return { card: join(dir, 'src/card.tsx'), importer: join(dir, 'src/form.tsx') }
  }

  test('decide when Vite has no answer', async () => {
    const { card, importer } = await project()
    const resolveImport = await createCorpusImportResolver({
      root: dir,
      files: [{ absPath: card }],
      resolveModule: async () => null,
      imports: [{ source: '@/card', importerPath: importer }],
    })
    expect(resolveImport('@/card', importer)).toBe(card)
  })

  test('are not consulted when Vite resolved the specifier elsewhere', async () => {
    const { card, importer } = await project()
    const resolveImport = await createCorpusImportResolver({
      root: dir,
      files: [{ absPath: card }],
      resolveModule: async () => join(dir, 'src/other.js'),
      imports: [{ source: '@/card', importerPath: importer }],
    })
    expect(resolveImport('@/card', importer)).toBeNull()
  })
})
