/**
 * A multi-root loop body's per-item `<!--bf-loop-i-->` markers: every adapter
 * writes them where Hono does. `mapArray` hydration partitions the loop range
 * by them, and `normalizeHTML` strips them, so fixture conformance cannot see
 * a missing one.
 *
 * An adapter whose runtime is not installed is skipped with a warning
 * (`BF_REQUIRE_RENDER=1` makes it fail).
 */
import { describe, expect } from 'bun:test'
import type { TemplateAdapter } from '@barefootjs/jsx'
import { renderHonoComponent } from '@barefootjs/hono/test-render'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { BladeAdapter } from '@barefootjs/blade/adapter'
import { renderBladeComponent, BladeNotAvailableError } from '@barefootjs/blade/test-render'
import { ErbAdapter } from '@barefootjs/erb/adapter'
import { renderErbComponent, ErbNotAvailableError } from '@barefootjs/erb/test-render'
import { GoTemplateAdapter } from '@barefootjs/go-template/adapter'
import { renderGoTemplateComponent, GoNotAvailableError } from '@barefootjs/go-template/test-render'
import { JinjaAdapter } from '@barefootjs/jinja/adapter'
import { renderJinjaComponent, PythonNotAvailableError } from '@barefootjs/jinja/test-render'
import { MojoAdapter } from '@barefootjs/mojolicious/adapter'
import { renderMojoComponent, PerlNotAvailableError } from '@barefootjs/mojolicious/test-render'
import { PebbleAdapter } from '@barefootjs/pebble/adapter'
import { renderPebbleComponent, JavaNotAvailableError } from '@barefootjs/pebble/test-render'
import { MinijinjaAdapter } from '@barefootjs/rust/adapter'
import { renderMinijinjaComponent, RustNotAvailableError } from '@barefootjs/rust/test-render'
import { TwigAdapter } from '@barefootjs/twig/adapter'
import { renderTwigComponent, TwigNotAvailableError } from '@barefootjs/twig/test-render'
import { XslateAdapter } from '@barefootjs/xslate/adapter'
import { renderXslateComponent, XslateNotAvailableError } from '@barefootjs/xslate/test-render'
import type { RenderOptions } from '../jsx-runner'
import { renderTest } from '../render-test'
import { canSkipRenderError } from '../render-error-policy'

interface AdapterCase {
  name: string
  factory: () => TemplateAdapter
  render: (options: RenderOptions) => Promise<string>
  notAvailable: new (...args: never[]) => Error
  /** Pebble reports a missing gradle as a plain `Error`. */
  alsoMissing?: RegExp
}

const ADAPTERS: readonly AdapterCase[] = [
  { name: 'blade', factory: () => new BladeAdapter(), render: renderBladeComponent, notAvailable: BladeNotAvailableError },
  { name: 'erb', factory: () => new ErbAdapter(), render: renderErbComponent, notAvailable: ErbNotAvailableError },
  { name: 'go-template', factory: () => new GoTemplateAdapter(), render: renderGoTemplateComponent, notAvailable: GoNotAvailableError },
  { name: 'jinja', factory: () => new JinjaAdapter(), render: renderJinjaComponent, notAvailable: PythonNotAvailableError },
  { name: 'mojolicious', factory: () => new MojoAdapter(), render: renderMojoComponent, notAvailable: PerlNotAvailableError },
  { name: 'pebble', factory: () => new PebbleAdapter(), render: renderPebbleComponent, notAvailable: JavaNotAvailableError, alsoMissing: /^gradle not found on PATH/ },
  { name: 'rust', factory: () => new MinijinjaAdapter(), render: renderMinijinjaComponent, notAvailable: RustNotAvailableError },
  { name: 'twig', factory: () => new TwigAdapter(), render: renderTwigComponent, notAvailable: TwigNotAvailableError },
  { name: 'xslate', factory: () => new XslateAdapter(), render: renderXslateComponent, notAvailable: XslateNotAvailableError },
]

const source = (chain: string, body: string) => `
'use client'
import { createSignal } from '@barefootjs/client'
export function Rows(props: { items: string[] }) {
  const [items] = createSignal(props.items)
  return <ul>{${chain}.map(x => ${body})}</ul>
}
`

const MULTI_ROOT = '<><li key={x}>{x}</li><li>-</li></>'

const CASES = [
  { id: 'multi-root', source: source('items()', MULTI_ROOT), markers: 3 },
  { id: 'filtered multi-root', source: source("items().filter(x => x !== 'b')", MULTI_ROOT), markers: 2 },
  { id: 'single root', source: source('items()', '<li key={x}>{x}</li>'), markers: 0 },
]

/** The item markers and element open tags of the document, in order. */
const rowShape = (html: string) => html.match(/<!--bf-loop-i-->|<li\b/g) ?? []

describe('per-item loop markers match Hono', () => {
  for (const adapter of ADAPTERS) {
    for (const input of CASES) {
      renderTest(`[${adapter.name}] ${input.id}`, async () => {
        const options = { source: input.source, props: { items: ['a', 'b', 'c'] } }
        const reference = rowShape(await renderHonoComponent({ ...options, adapter: new HonoAdapter() }))
        expect(reference.filter(t => t.startsWith('<!--'))).toHaveLength(input.markers)

        let html: string
        try {
          html = await adapter.render({ ...options, adapter: adapter.factory() })
        } catch (err) {
          const missing = (e: Error) => e instanceof adapter.notAvailable || (adapter.alsoMissing?.test(e.message) ?? false)
          if (!canSkipRenderError(err, input.id, missing)) throw err
          console.warn(`[${adapter.name}] ${input.id}: runtime not installed, NOT compared`)
          return
        }
        expect(rowShape(html)).toEqual(reference)
        // `rowShape` ignores text, and a break here is a visible one in `<pre>`.
        expect(html).not.toMatch(/<!--bf-loop-i-->\s/)
      })
    }
  }
})
