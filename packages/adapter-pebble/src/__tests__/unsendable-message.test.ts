/**
 * The Java runtime's refusal of a prop that cannot cross a scope unit
 * (`ScopeId.unsendableCrossingMessage`, thrown by `Bf.client_root`) says what
 * the compiler and the Hono reference say: the words live once, in
 * `packages/shared/src/unit-ownership.ts`, and this holds the Java spelling to
 * them through a real render (spec/scope-ids.md "Ownership").
 */

import { describe, test, expect } from 'bun:test'
import { unsendableCrossingMessage } from '../../../shared/src/unit-ownership'
import { PebbleAdapter } from '../adapter'
import { renderPebbleComponent, JavaNotAvailableError } from '../test-render'

const NOTE = `
'use client'
import { createSignal } from '@barefootjs/client'
export function Note({ label, onPick }: { label: string; onPick?: () => void }) {
  const [n, setN] = createSignal(0)
  return <button onClick={() => { setN(v => v + 1); onPick?.() }}>{label}{n()}</button>
}
`

const SHELL = `
'use client'
import { Region } from '@barefootjs/client'
import { Note } from './note'
export function Shell() {
  return (
    <div>
      <Region id="main">
        <Note label="x" onPick={() => {}} />
      </Region>
    </div>
  )
}
`

describe('pebble unsendable-prop refusal words', () => {
  test('a function prop of a named host', async () => {
    const expected = unsendableCrossingMessage({
      component: 'Note',
      unit: 'the region "main"',
      host: 'Shell',
      props: [{ name: 'onPick', why: 'function' }],
    })
    let message = ''
    try {
      await renderPebbleComponent({
        source: SHELL,
        components: { './note.tsx': NOTE },
        componentName: 'Shell',
        adapter: new PebbleAdapter(),
        props: { __instanceId: null },
      })
    } catch (err) {
      if (err instanceof JavaNotAvailableError) return
      message = (err as Error).message
    }
    expect(message).toContain(`${expected.message} ${expected.suggestion}`)
  }, 60_000)
})
