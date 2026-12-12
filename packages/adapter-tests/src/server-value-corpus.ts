import { basename, dirname, relative, resolve } from 'node:path'
import { jsxFixtures } from '../fixtures'
import { DEMO_COMPONENTS_DIR, UI_COMPONENTS_DIR } from '../fixtures/_helpers'

const root = resolve(import.meta.dir, '../../..')
const fixtureRoot = 'packages/adapter-tests/fixtures/'
const roots = [dirname(UI_COMPONENTS_DIR), DEMO_COMPONENTS_DIR, ...[
  'site/shared/components', 'site/core/components', 'site/core/landing/components', 'integrations/shared/components',
].map(dir => resolve(root, dir))]

export interface CorpusSource {
  path: string
  filename: string
  text: string
  siblings?: Record<string, string>
}

export function matchesSource(path: string, prefix = '') {
  return path.startsWith(prefix) || (path.startsWith(fixtureRoot) && path.slice(fixtureRoot.length).startsWith(prefix))
}

export async function* serverValueCorpus(prefix = '', fixturesOnly = false): AsyncGenerator<CorpusSource> {
  for (const fixture of jsxFixtures) {
    const entries = [[fixture.id + '.tsx', fixture.source] as const, ...Object.entries(fixture.components ?? {})]
    for (const [filename, text] of entries) {
      const path = fixtureRoot + fixture.id + '/' + filename
      if (matchesSource(path, prefix)) yield { path, filename, text, siblings: fixture.components }
    }
  }
  if (fixturesOnly) return
  for (const dir of roots) {
    for (const file of new Bun.Glob('**/*.tsx').scanSync(dir)) {
      if (file.endsWith('.test.tsx') || file.endsWith('.spec.tsx')) continue
      if (dir === DEMO_COMPONENTS_DIR && file.split('/').includes('shared')) continue
      const absolute = resolve(dir, file)
      const path = relative(root, absolute)
      if (matchesSource(path, prefix)) yield { path, filename: basename(file), text: await Bun.file(absolute).text() }
    }
  }
}
