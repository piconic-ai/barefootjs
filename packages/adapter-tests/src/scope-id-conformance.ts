/**
 * Scope-id conformance: one input, the same ids on every adapter
 * (spec/scope-ids.md; `AGENTS.md`: "One decision, two implementations, no
 * test comparing them").
 *
 * Every input of `SCOPE_ID_CORPUS` is rendered with the Hono reference and
 * with the adapter under test. Every scope id of both documents (`bf-s`,
 * `bf-h`, `bf-po`, `bf-scope:` comments, `scopeIdsOf`, with the marker that carries each) is compared in
 * document order, byte for byte: nothing here goes through `normalizeHTML`,
 * which erases id suffixes. Hono's ids are the expectation by construction
 * (`AGENTS.md`, "Reference Adapter"), never an adapter's current answer.
 *
 * Three claims:
 *
 * - **Equal.** The adapter's ids equal Hono's, with no declared exception:
 *   an input that differs fails naming the adapter, the input and the first
 *   differing id.
 * - **Deterministic.** The adapter renders the input twice to the same bytes
 *   (spec requirement 1: not time, not a random source). The reference is
 *   held to it for every input.
 * - **Unique.** No minted `bf-s` repeats in one document, for the reference
 *   and every adapter (spec requirement 2). A slot scope (`_sN`) is the
 *   host's, and every row of a loop repeats it.
 *
 * Called by `runAdapterConformanceTests` for each adapter (so each adapter's
 * own CI workflow runs it with its real runtime), and by
 * `scope-id-cross-adapter.test.ts` for every adapter in one run. A runtime
 * that is not installed is reported on the console and does not fail the
 * run, as everywhere in the conformance suite (`BF_REQUIRE_RENDER=1` makes it
 * fail): that adapter's workflow is the evidence for it.
 *
 * Roots. A root has no compiled parent; a template runtime's roots are
 * placed by host code. Both placements mint with an empty call path and the
 * occurrence number in render order (spec "Positions"):
 * `harness` renders the fixture the way every conformance fixture is
 * rendered, with `MINT_ROOT_PROPS` so the root is minted and not named
 * `test`; `host` places `calls` roots of the component in one page, through
 * the runtime's `island(name, props)` (Hono: sibling roots of one response,
 * with `hono/jsx` tracking no call path).
 */

import { describe, test } from 'bun:test'
import type { TemplateAdapter } from '../../jsx/src/types'
import { renderHonoComponent, type RenderOptions as HonoRenderOptions } from '@barefootjs/hono/test-render'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { jsxFixtures } from '../fixtures'
import { buildIslandProject, type IslandRenderer } from './island-conformance'
import type { RenderOptions } from './jsx-runner'
import { renderTest } from './render-test'
import { canSkipRenderError } from './render-error-policy'
import {
  MINT_ROOT_PROPS,
  SCOPE_ID_CORPUS,
  firstDifference,
  repeatedMintedScopes,
  scopeIdsOf,
  type ScopeIdInput,
} from './scope-id-corpus'

export interface RunScopeIdConformanceOptions {
  /** The adapter's label in test names and failure messages (`go-template`). */
  name: string
  factory: () => TemplateAdapter
  /** The adapter's harness renderer (`test-render`). */
  render: (options: RenderOptions) => Promise<string>
  /** The adapter's runtime `island` renderer (`null`: it has none, as in Hono). */
  renderIslands: IslandRenderer | null
  /** `true` for the reference itself (Hono): it is the expectation, and is held to determinism and uniqueness only. */
  reference?: boolean
  onRenderError?: (err: Error, fixtureId: string) => boolean
  /** Register the inputs as skipped, for this reason (the caller found the runtime missing). */
  skipReason?: string
  /** The inputs to run; the whole corpus by default. */
  inputs?: readonly ScopeIdInput[]
  /**
   * Run the renders one after another instead of concurrently. For a run
   * that starts every adapter at once (`scope-id-cross-adapter.test.ts` in
   * the generic test shards, which do not pin `--max-concurrency` as each
   * adapter's own workflow does): the renders of nine adapters, with a cold
   * Go build among them, would otherwise starve each other past the render
   * budget.
   */
  serial?: boolean
}

/** A serial render waits for no one, but the first one of an adapter builds its runtime. */
const SERIAL_TIMEOUT_MS = 300_000

function fixtureOf(input: ScopeIdInput) {
  const fixture = jsxFixtures.find(f => f.id === input.fixture)
  if (!fixture) throw new Error(`scope-id corpus input '${input.fixture}' is not a conformance fixture`)
  return fixture
}

/** One render of the reference, and the same input rendered again. */
interface ReferenceRender {
  html: string
  again: string
}

const references = new Map<string, Promise<ReferenceRender>>()

/**
 * The Hono document of `input` and a second render of it. Memoized for the
 * process: every adapter's suite compares against it, and it does not depend
 * on the adapter.
 */
function referenceRender(input: ScopeIdInput): Promise<ReferenceRender> {
  let render = references.get(input.fixture)
  if (!render) {
    const once = () => renderHonoComponent(honoOptions(input))
    render = once().then(async html => ({ html, again: await once() }))
    references.set(input.fixture, render)
  }
  return render
}

function honoOptions(input: ScopeIdInput): HonoRenderOptions {
  const fixture = fixtureOf(input)
  const props = fixture.props === undefined ? {} : structuredClone(fixture.props)
  const base = {
    source: fixture.source,
    adapter: new HonoAdapter(),
    components: fixture.components,
    componentName: fixture.componentName,
  }
  if (input.placement === 'harness') return { ...base, props: { ...props, ...MINT_ROOT_PROPS } }
  return { ...base, calls: Array.from({ length: input.calls ?? 1 }, () => structuredClone(props)) }
}

/** The adapter's document of `input`: the harness render, or its islands' pages joined in call order. */
async function adapterRender(opts: RunScopeIdConformanceOptions, input: ScopeIdInput): Promise<string> {
  const fixture = fixtureOf(input)
  const props = fixture.props === undefined ? {} : structuredClone(fixture.props)
  if (input.placement === 'harness') {
    return opts.render({
      source: fixture.source,
      adapter: opts.factory(),
      props: { ...props, ...MINT_ROOT_PROPS },
      components: fixture.components,
      componentModules: fixture.componentModules,
      componentName: fixture.componentName,
    })
  }
  if (!opts.renderIslands) {
    throw new Error(`[${opts.name}] has no island renderer, so it cannot place roots (${input.fixture}): declare its answer in renderIslands`)
  }
  const componentName = fixture.componentName
  if (!componentName) throw new Error(`[${input.fixture}] a host-placed input names its component (componentName)`)
  const project = buildIslandProject(opts.factory(), fixture.source, fixture.components, componentName)
  const pages = await opts.renderIslands({
    project,
    source: fixture.source,
    components: fixture.components,
    adapter: opts.factory(),
    componentName,
    calls: Array.from({ length: input.calls ?? 1 }, () => structuredClone(props)),
  })
  return pages.join('')
}

const shortList = (ids: readonly string[]): string => `[${ids.join(', ')}]`

function mismatchMessage(name: string, input: ScopeIdInput, expected: readonly string[], actual: readonly string[]): string {
  const diff = firstDifference(expected, actual)!
  const show = (id: string | undefined) => (id === undefined ? '(none: the list ends)' : `"${id}"`)
  return (
    `[${name}] ${input.fixture} (${input.placement}): scope id #${diff.index} differs from the reference.\n` +
    `  hono:   ${show(diff.expected)}\n  ${name}: ${show(diff.actual)}\n` +
    `  hono ids:   ${shortList(expected)}\n  ${name} ids: ${shortList(actual)}\n` +
    `Fix the adapter's ids (spec/scope-ids.md).`
  )
}

function checkUnique(name: string, input: ScopeIdInput, html: string): void {
  const repeated = repeatedMintedScopes(html)
  if (repeated.length > 0) {
    throw new Error(
      `[${name}] ${input.fixture} (${input.placement}): bf-s repeats within one document: ${shortList(repeated)}. ` +
        `Ids must be unique (spec/scope-ids.md, requirement 2).`,
    )
  }
}

function titleOf(input: ScopeIdInput): string {
  return `[${input.fixture}] ${input.placement === 'host' ? `${input.calls} host-placed roots` : 'harness render'}`
}

/** Renders one input on the reference and the adapter, and checks everything about that input. */
async function checkInput(opts: RunScopeIdConformanceOptions, input: ScopeIdInput): Promise<void> {
  const { name } = opts
  const reference = await referenceRender(input)
  let html: string
  try {
    html = await adapterRender(opts, input)
  } catch (err) {
    if (!canSkipRenderError(err, input.fixture, opts.onRenderError)) throw err
    console.warn(
      `[scope-ids] ${name}: ${input.fixture} NOT compared: ${(err as Error).message}. ` +
        `A skipped runtime is not a pass: ${name}'s CI workflow is the evidence.`,
    )
    return
  }
  checkUnique(name, input, html)

  const expected = scopeIdsOf(reference.html)
  const actual = scopeIdsOf(html)
  if (firstDifference(expected, actual) !== null) throw new Error(mismatchMessage(name, input, expected, actual))
  const again = await adapterRender(opts, input)
  if (again !== html) {
    throw new Error(
      `[${name}] ${input.fixture} (${input.placement}): two renders of the same input differ (spec requirement 1).\n` +
        mismatchMessage(`${name} (second render)`, input, actual, scopeIdsOf(again)),
    )
  }
}

function registerReference(name: string, inputs: readonly ScopeIdInput[], register: RegisterRender): void {
  for (const input of inputs) {
    register(`${titleOf(input)} is unique and deterministic`, async () => {
      const reference = await referenceRender(input)
      checkUnique(name, input, reference.html)
      if (reference.again !== reference.html) {
        throw new Error(
          `[${name}] ${input.fixture}: two renders of the same input differ (spec requirement 1).\n` +
            mismatchMessage(`${name} (second render)`, input, scopeIdsOf(reference.html), scopeIdsOf(reference.again)),
        )
      }
    })
  }
}

type RegisterRender = (name: string, fn: () => Promise<void>) => void

function registerAdapter(opts: RunScopeIdConformanceOptions, register: RegisterRender): void {
  for (const input of opts.inputs ?? SCOPE_ID_CORPUS) {
    if (opts.skipReason) {
      test.skip(`${titleOf(input)} (${opts.skipReason})`, () => {})
    } else {
      register(titleOf(input), () => checkInput(opts, input))
    }
  }
}

/** Registers the scope-id suite for one adapter (or, with `reference`, for the reference). */
export function runScopeIdConformance(opts: RunScopeIdConformanceOptions): void {
  describe(`${opts.name} scope ids`, () => {
    const register: RegisterRender = opts.serial
      ? (name, fn) => test(name, fn, SERIAL_TIMEOUT_MS)
      : (name, fn) => renderTest(name, fn)
    if (opts.reference) return registerReference(opts.name, opts.inputs ?? SCOPE_ID_CORPUS, register)
    registerAdapter(opts, register)
  })
}
