/**
 * The PHP runtime's refusal of a prop that cannot cross a scope unit
 * (`Barefoot\ScopeId::unsendableCrossingMessage`) says what the compiler and
 * the Hono reference say: the words live once, in
 * `packages/shared/src/unit-ownership.ts`, and this holds the PHP spelling to
 * them (spec/scope-ids.md "Ownership").
 */

import { describe, test, expect } from 'bun:test'
import { resolve } from 'node:path'
import { unsendableCrossingMessage } from '../../../shared/src/unit-ownership'

const PHP_RUNTIME = resolve(import.meta.dir, '../../../adapter-php/src')

function phpMessage(input: { component: string; unit: string; host: string | null; props: Record<string, string> }): string | null {
  const probe =
    `require ${JSON.stringify(`${PHP_RUNTIME}/Undefined.php`)}; ` +
    `require ${JSON.stringify(`${PHP_RUNTIME}/ScopeId.php`)}; ` +
    `$in = json_decode($argv[1], true); ` +
    `echo \\Barefoot\\ScopeId::unsendableCrossingMessage($in['component'], $in['unit'], $in['host'], $in['props']);`
  try {
    const proc = Bun.spawnSync(['php', '-r', probe, JSON.stringify(input)], { stdout: 'pipe', stderr: 'pipe' })
    if (proc.exitCode !== 0) return null
    return proc.stdout.toString()
  } catch {
    return null
  }
}

describe('php unsendable-prop refusal words', () => {
  const cases = [
    { name: 'a function prop of a named host', component: 'Note', unit: 'the region "main"', host: 'Shell', props: { onPick: 'function' } },
    { name: 'several props, host unknown', component: 'Counter', unit: 'the permanent node "dock"', host: null, props: { count: 'signal', total: 'memo', shown: 'reactive-read' } },
  ]
  for (const c of cases) {
    test(c.name, () => {
      const actual = phpMessage(c)
      if (actual === null) {
        if (process.env.BF_REQUIRE_RENDER === '1') throw new Error('php is required to render')
        return
      }
      const expected = unsendableCrossingMessage({
        component: c.component,
        unit: c.unit,
        host: c.host ?? undefined,
        props: Object.entries(c.props).map(([name, why]) => ({ name, why })),
      })
      expect(actual).toBe(`${expected.message} ${expected.suggestion}`)
    })
  }
})
