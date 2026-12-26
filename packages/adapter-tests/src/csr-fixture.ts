/**
 * One CSR render of a fixture, for the conformance test and the skip-ledger
 * rot test. Both take the harness from the same place, so a fixture whose
 * divergence shows only after `init` cannot look fixed to one of them.
 */

import { renderCsrComponent, renderMountedCsrComponent, serializeAsMounted } from './csr-render'
import { CSR_MOUNT_FIXTURES } from './csr-skip-set'
import type { JSXFixture } from './types'

/**
 * Render `fixture` in the harness it needs (`CSR_MOUNT_FIXTURES`), and return
 * the output with the reference to compare it to. A mounted output is read
 * back from the DOM, so its reference is too: the two spell an attribute value
 * or a character reference the same way.
 */
export async function renderCsrFixture(
  fixture: JSXFixture,
  reference = fixture.expectedHtml ?? '',
): Promise<{ html: string; expected: string }> {
  const mounted = CSR_MOUNT_FIXTURES.has(fixture.id)
  const html = await (mounted ? renderMountedCsrComponent : renderCsrComponent)({
    source: fixture.source,
    // Clone props per render so a mutating method in the fixture source
    // (`.reverse()`, `.sort()`) doesn't poison the shared `fixture.props`
    // object across SSR and CSR runs. Mirrors the same isolation in
    // `jsx-runner.ts` for the SSR side.
    props: fixture.props !== undefined ? structuredClone(fixture.props) : undefined,
    components: fixture.components,
    componentName: fixture.componentName,
  })
  return { html, expected: mounted ? await serializeAsMounted(reference) : reference }
}
