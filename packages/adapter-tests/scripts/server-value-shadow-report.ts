import { basename, dirname, relative, resolve } from 'node:path'
import { jsxFixtures } from '../fixtures'
import { DEMO_COMPONENTS_DIR, UI_COMPONENTS_DIR } from '../fixtures/_helpers'
import { measureSource, renderReport, type ShadowReport } from '../src/server-value-shadow-report'

const root = resolve(import.meta.dir, '../../..')
const report: ShadowReport = { rows: [], failures: [] }
const prefix = process.argv[2] === '--fixture-prefix' ? process.argv[3] : undefined

for (const fixture of jsxFixtures) {
  if (prefix !== undefined && !fixture.id.startsWith(prefix)) continue
  const entries = [[fixture.id + '.tsx', fixture.source], ...Object.entries(fixture.components ?? {})]
  for (const [filename, text] of entries) {
    const path = `packages/adapter-tests/fixtures/${fixture.id}/${filename}`
    try {
      measureSource(report, { path, filename, text, siblings: fixture.components })
    } catch (error) {
      report.failures.push(`${path} (hono): ${error}`)
    }
  }
}

if (prefix === undefined) {
  // The site Vite configurations register these directories as Barefoot components.
  const roots = [dirname(UI_COMPONENTS_DIR), DEMO_COMPONENTS_DIR, ...[
    'site/shared/components', 'site/core/components', 'site/core/landing/components',
  ].map(dir => resolve(root, dir))]
  for (const dir of roots) {
    for (const file of new Bun.Glob('**/*.tsx').scanSync(dir)) {
      if (file.endsWith('.test.tsx') || file.endsWith('.spec.tsx')) continue
      if (dir === DEMO_COMPONENTS_DIR && file.split('/').includes('shared')) continue
      const absolute = resolve(dir, file)
      const path = relative(root, absolute)
      try {
        measureSource(report, { path, filename: basename(file), text: await Bun.file(absolute).text() })
      } catch (error) {
        report.failures.push(`${path}: ${error}`)
      }
    }
  }
}
console.log(renderReport(report.rows, report.failures))
