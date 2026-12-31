import { expect, test, setDefaultTimeout } from 'bun:test'
import { pebbleHashKey, pebbleStringLiteral } from '../adapter/lib/pebble-naming.ts'
import { isJavaToolchainAvailable, renderPebbleTemplate } from '../test-render.ts'

// The first render builds the runtime jar with Gradle, which takes longer than
// the 5 s default; timing out kills the build and fails every test after it.
setDefaultTimeout(180_000)

for (const value of ['', 'plain', 'a\\b', "a'b", "a\\'b", '\\', '\\\\', "\\''", '` \\ ${notCode}', '#{oops}', '日本語']) {
  test.skipIf(!isJavaToolchainAvailable())(`Pebble string value and map key round-trip ${JSON.stringify(value)}`, async () => {
    const rendered = await renderPebbleTemplate({
      template: `{{ ${pebbleStringLiteral(value)} | raw }}|{{ bf.get({${pebbleHashKey(value)}: 'found'}, wanted) | raw }}`,
      vars: { wanted: value },
    })
    expect(rendered).toBe(`${value}|found`)
  })
}
