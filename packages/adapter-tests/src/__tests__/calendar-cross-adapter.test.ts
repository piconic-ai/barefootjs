// Calendar and Date Picker need server values the template adapters refuse.
// The demo sources compile in isolation. Builds also compile their dependencies.
import { describe, test, expect } from 'bun:test'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compileFixtureJSX } from '../harness-program'
import { goTemplateAdapter } from '@barefootjs/go-template/adapter'
import { mojoAdapter } from '@barefootjs/mojolicious/adapter'
import { xslateAdapter } from '@barefootjs/xslate/adapter'
import { honoAdapter } from '@barefootjs/hono/adapter'

// `packages/adapter-tests` is ESM ("type": "module"), so `__dirname` is not
// defined — compute the dir from `import.meta.url` (same idiom as
// `no-bun-coupling.test.ts`).
// __tests__ -> src -> adapter-tests -> packages -> repo root
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')

const sources: ReadonlyArray<readonly [label: string, relPath: string, hasRefusedSeeds: boolean]> = [
  ['calendar UI', 'ui/components/ui/calendar/index.tsx', true],
  ['date-picker UI (composes calendar)', 'ui/components/ui/date-picker/index.tsx', true],
  ['calendar-demo', 'site/ui/components/calendar-demo.tsx', false],
  ['calendar-usage-demo', 'site/ui/components/calendar-usage-demo.tsx', false],
]

const adapters = [
  ['Go', goTemplateAdapter],
  ['Mojo', mojoAdapter],
  ['Xslate', xslateAdapter],
  ['Hono', honoAdapter],
] as const

describe('Calendar cross-adapter compile conformance', () => {
  for (const [label, relPath, hasRefusedSeeds] of sources) {
    const source = readFileSync(resolve(ROOT, relPath), 'utf8').trimStart()
    const filename = relPath.split('/').pop()!
    for (const [adapterName, adapter] of adapters) {
      const refuses = hasRefusedSeeds && adapterName !== 'Hono'
      const outcome = refuses ? 'refuses with BF101' : 'compiles cleanly'
      // Each case builds a TS program for the type-based analysis (~2s cold);
      // a generous timeout keeps the first cold-cache case from flaking past
      // bun's 5s default (the matrix is source × 4 adapters).
      test(`${label} ${outcome} on ${adapterName}`, () => {
        const result = compileFixtureJSX(source, filename, { adapter, outputIR: true })
        const errors = (result.errors ?? []).filter((e) => e.severity === 'error')
        if (refuses) {
          expect([...new Set(errors.map(e => e.code))]).toEqual(['BF101'])
        } else {
          expect(errors).toEqual([])
        }
      }, 30_000)
    }
  }
})
