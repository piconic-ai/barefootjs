import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { createProgramForCorpus } from '@barefootjs/jsx'
import { loadAllCompatAdapters } from '../adapter-registry'
import { compileForCompat } from '../engine'

const root = join(import.meta.dir, '../../../../integrations/shared')
const paths = [...new Bun.Glob('**/*.tsx').scanSync(root)].sort()
const files = await Promise.all(paths.map(async path => {
  const filename = join(root, path)
  return { path, filename, source: await Bun.file(filename).text() }
}))
const program = createProgramForCorpus(files.map(file => file.filename))

for (const adapter of await loadAllCompatAdapters()) {
  if (adapter.id === 'hono') continue
  describe(adapter.id, () => {
    for (const { path, filename, source } of files) {
      test(path, () => {
        const diagnostics = compileForCompat(source, filename, adapter.factory(), 'build', undefined, () => program)
        expect(diagnostics.filter(diagnostic => diagnostic.severity === 'error')).toEqual([])
      })
    }
  })
}
