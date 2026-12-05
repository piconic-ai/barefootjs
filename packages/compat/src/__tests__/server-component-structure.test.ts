/**
 * The compiled output of a component without `"use client"` (#4100), on
 * every template adapter: no client JS (so no client init), and no props
 * serialization in the template.
 *
 * The rendered half of the contract is the `exposure` check the conformance
 * run makes on the same fixtures. This is the structural half: it reads the
 * compile result, so it holds for every render of the component, not only
 * for the props one fixture happens to pass.
 *
 * An adapter that has not taken up the rendering yet pins these fixtures in
 * its `renderDivergences` under `server-component-props-serialized`. For a
 * pinned adapter the test asserts the violation is still there, so a pin
 * cannot outlive its fix.
 */
import { describe, expect, test } from 'bun:test'
import { fixture as serverComponentClientChild } from '../../../adapter-tests/fixtures/server-component-client-child'
import { fixture as serverComponentProps } from '../../../adapter-tests/fixtures/server-component-props'
import { compileFixtureJSX, registerFixtureSiblingShapes } from '../../../adapter-tests/src/harness-program'
import { loadCompatAdapters, COMPAT_ADAPTER_PACKAGES } from '../adapter-registry'

const LIMITATION = 'server-component-props-serialized'

/**
 * How a template asks for the props payload: the DSL runtimes' helper
 * (`bf.props_attr`, `bfPropsAttr`), the reference adapter's serializer, or
 * the attribute written out.
 */
const PROPS_SERIALIZATION = /props_?attr|serializeHydrationProps|bf-p/i

const fixtures = [serverComponentProps, serverComponentClientChild]
const { loaded, skipped } = await loadCompatAdapters()

describe('a no-directive component compiles to server output only', () => {
  test('every registered adapter is loaded', () => {
    expect(skipped).toEqual([])
    expect(loaded.map(a => a.pkg).sort()).toEqual([...COMPAT_ADAPTER_PACKAGES].sort())
  })

  for (const adapter of loaded) {
    for (const fixture of fixtures) {
      const pinned = adapter.renderDivergences[fixture.id]?.limitation === LIMITATION

      test(`[${adapter.id}] ${fixture.id}${pinned ? ' (pinned: still serializes)' : ''}`, () => {
        const instance = adapter.factory()
        const siblingTemplatesRegistered = Boolean(fixture.components)
        if (fixture.components) {
          registerFixtureSiblingShapes(instance, fixture.components, { siblingTemplatesRegistered })
        }
        const result = compileFixtureJSX(fixture.source, 'component.tsx', {
          adapter: instance,
          siblingTemplatesRegistered,
        })
        expect(result.errors.filter(e => e.severity === 'error')).toEqual([])

        const template = result.files.find(f => f.type === 'markedTemplate')
        expect(template).toBeDefined()
        const hasClientJs = result.files.some(f => f.type === 'clientJs')
        const serializesProps = PROPS_SERIALIZATION.test(template!.content)

        if (pinned) {
          // Graduation: when this adapter stops serializing, delete its pin.
          expect({ hasClientJs, serializesProps }).not.toEqual({ hasClientJs: false, serializesProps: false })
          return
        }
        expect({ hasClientJs, serializesProps }).toEqual({ hasClientJs: false, serializesProps: false })
      })
    }
  }
})
