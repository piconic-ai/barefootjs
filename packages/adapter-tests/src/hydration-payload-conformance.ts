/**
 * Hydration-payload conformance for the fixtures whose `bf-p` carries
 * every prop the caller passed (#3845).
 *
 * `normalizeHTML` strips `bf-p` before any HTML comparison, so a key the
 * client reads but the payload leaves out is invisible to the JSX suite.
 * The general fix is a decode-and-compare oracle over every fixture
 * (`hydration-props-conformance.ts`, still an inventory tool). Until that
 * is wired in, this suite pins the payload for a short list of fixtures
 * whose client code reads every prop the caller passes, so the root
 * component's decoded `bf-p` must equal the fixture's `props` (less the
 * `__` plumbing keys): keys reached
 * only through a `{...rest}` / `{...props}` spread, props read only in
 * a `.filter()` predicate, and non-finite number props.
 *
 * The payload is `JSON.stringify` of the props on the reference adapter, so
 * the expected value is the props after a JSON round trip: `NaN`,
 * `Infinity` and `-Infinity` are `null`, at any depth. A fragment-rooted
 * component has no root element; its payload is the JSON segment of its
 * `<!--bf-scope:id|{…}-->` comment.
 *
 * Every adapter runs it through `runAdapterConformanceTests`, and the test
 * names carry the fixture id, so `fixtures:smoke <id>` selects them.
 */

import { describe, expect } from 'bun:test'
import type { TemplateAdapter } from '@barefootjs/jsx'
import { shardFixtures } from './conformance-shard'
import { extractBfPOccurrences } from './hydration-props-conformance'
import type { RenderOptions } from './jsx-runner'
import { canSkipRenderError } from './render-error-policy'
import { renderTest } from './render-test'

/**
 * Fixtures whose client code reads every prop the caller passes, so the
 * root `bf-p` equals the fixture's `props` exactly.
 */
export const FULL_HYDRATION_PAYLOAD_FIXTURES: ReadonlySet<string> = new Set([
  'rest-spread-root-hydration-props',
  'props-object-spread-child-hydration-props',
  'rest-spread-child-override-hydration-props',
  'filter-predicate-on-prefixed-prop',
  'filter-predicate-renamed-destructured-prop',
  'filter-predicate-block-shadowed-prop',
  'inline-object-prop-index-signature-named-owner',
  'intersection-member-index-signature-named-owner',
  'non-finite-prop-hydration-payload',
  'non-finite-prop-fragment-scope-payload',
  'non-finite-array-prop-hydration-payload',
  'non-finite-object-member-prop-hydration-payload',
])

/**
 * The fixtures above whose root is a fragment: no element owns the scope,
 * so the payload rides the root's `<!--bf-scope:id|{…}-->` opener instead
 * of a `bf-p` attribute.
 */
export const FRAGMENT_ROOT_PAYLOAD_FIXTURES: ReadonlySet<string> = new Set(['non-finite-prop-fragment-scope-payload'])

/** Where a root component's hydration payload is written. */
export type PayloadCarrier = 'attribute' | 'scope-comment'

export interface RunHydrationPayloadConformanceOptions {
  factory: () => TemplateAdapter
  render: (opts: RenderOptions) => Promise<string>
  onRenderError?: (err: Error, fixtureId: string) => boolean
  /** Fixtures this adapter skips or refuses in the JSX suite. */
  skipFixtures: ReadonlySet<string>
}

export function runHydrationPayloadConformance(opts: RunHydrationPayloadConformanceOptions): void {
  describe('hydration payload conformance (#3845)', () => {
    for (const fixture of shardFixtures) {
      if (!FULL_HYDRATION_PAYLOAD_FIXTURES.has(fixture.id) || opts.skipFixtures.has(fixture.id)) continue
      renderTest(`[${fixture.id}] bf-p carries every prop the client reads`, async () => {
        let html: string
        try {
          html = await opts.render({
            source: fixture.source,
            adapter: opts.factory(),
            props: fixture.props !== undefined ? structuredClone(fixture.props) : undefined,
            components: fixture.components,
            componentModules: fixture.componentModules,
            componentName: fixture.componentName,
          })
        } catch (err) {
          if (canSkipRenderError(err, fixture.id, opts.onRenderError)) return
          throw err
        }
        const carrier = FRAGMENT_ROOT_PAYLOAD_FIXTURES.has(fixture.id) ? 'scope-comment' : 'attribute'
        const root = rootPayload(html, carrier)
        expect(root?.parseError).toBeUndefined()
        expect(root?.value).toEqual(expectedPayload(fixture.props))
      })
    }
  })
}

/** The decoded hydration payload of the first component in `html`. */
export interface RootPayload {
  value?: unknown
  parseError?: string
}

/**
 * The root component's hydration payload, read from the carrier the root's
 * shape calls for and from nowhere else: the `bf-p` attribute of the
 * document's first element (`attribute`), or the JSON segment of the
 * `<!--bf-scope:id|{…}-->` comment the document opens with
 * (`scope-comment`, a fragment root). `undefined` when that carrier holds
 * no payload, even if the other one does.
 */
export function rootPayload(html: string, carrier: PayloadCarrier): RootPayload | undefined {
  const doc = html.trimStart()
  return carrier === 'attribute' ? rootAttributePayload(doc) : rootScopeCommentPayload(doc)
}

function rootAttributePayload(doc: string): RootPayload | undefined {
  if (!/^<[a-zA-Z]/.test(doc)) return undefined
  const at = doc.search(/\sbf-p=/)
  if (at < 0) return undefined
  // The attribute is the root's when no tag closes before it. A `>` inside
  // an earlier quoted attribute value is not a tag end.
  if (doc.slice(0, at).replace(/"[^"]*"|'[^']*'/g, '').includes('>')) return undefined
  return extractBfPOccurrences(doc)[0]
}

function rootScopeCommentPayload(doc: string): RootPayload | undefined {
  const opener = '<!--bf-scope:'
  if (!doc.startsWith(opener)) return undefined
  const close = doc.indexOf('-->')
  const body = doc.slice(opener.length, close < 0 ? undefined : close)
  // `id|{json}`: the payload is the last segment and starts at the first `|{`.
  const jsonStart = body.indexOf('|{')
  if (jsonStart < 0) return undefined
  try {
    return { value: JSON.parse(body.slice(jsonStart + 1)) }
  } catch (err) {
    return { parseError: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * What the reference writes for `props`: `JSON.stringify` of the caller's
 * props, read back. A non-finite number is `null`.
 */
export function expectedPayload(props: Record<string, unknown> | undefined): unknown {
  const caller = callerProps(props)
  return caller === undefined ? undefined : JSON.parse(JSON.stringify(caller))
}

/**
 * The fixture's props without the `__`-prefixed plumbing keys (a shared
 * fixture's `__instanceId`), which the renderer never serializes.
 */
function callerProps(props: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (props === undefined) return undefined
  return Object.fromEntries(Object.entries(props).filter(([key]) => !key.startsWith('__')))
}
