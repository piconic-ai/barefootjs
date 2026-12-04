/**
 * Exposure contract on the reference adapter (#4100): the only data that
 * reaches the browser is the value of each prop passed to a `"use client"`
 * component.
 *
 * `expectedHtml` is generated from this adapter with `bf-r` / `bf-p`
 * erased, so the drift gate cannot see either. Every fixture that declares
 * `exposure` is rendered here and checked on its raw HTML; the template
 * adapters run the same check inside `runJSXConformanceTests`.
 */
import { describe, expect, test } from 'bun:test'
import { jsxFixtures } from '../../../adapter-tests/fixtures'
import { exposureViolations } from '../../../adapter-tests/src/exposure-conformance'
import { HonoAdapter } from '../adapter'
import { renderHonoComponent } from '../test-render'

const exposureFixtures = jsxFixtures.filter(f => f.exposure !== undefined)

describe('exposure contract', () => {
  test('the corpus has exposure fixtures', () => {
    expect(exposureFixtures.map(f => f.id)).toEqual(
      expect.arrayContaining(['server-component-props', 'server-component-client-child']),
    )
  })

  for (const fixture of exposureFixtures) {
    test(`[${fixture.id}] ${fixture.description}`, async () => {
      const html = await renderHonoComponent({
        source: fixture.source,
        adapter: new HonoAdapter(),
        props: fixture.props !== undefined ? structuredClone(fixture.props) : undefined,
        components: fixture.components,
        componentModules: fixture.componentModules,
        componentName: fixture.componentName,
      })
      expect(exposureViolations(html, fixture.exposure!)).toEqual([])
    })
  }
})
