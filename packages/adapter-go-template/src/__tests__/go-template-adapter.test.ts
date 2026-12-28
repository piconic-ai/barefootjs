/**
 * GoTemplateAdapter - Tests
 *
 * Conformance tests (shared across adapters) + Go-template-specific tests.
 */

import { describe, test, expect, spyOn } from 'bun:test'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'
import { runAdapterConformanceTests, findLimitation } from '@barefootjs/adapter-tests'
import { renderGoTemplateComponent, renderGoTemplateIslands, GoNotAvailableError } from '@barefootjs/go-template/test-render'
import {
  compileJSX,
  analyzeComponent,
  buildMetadata,
  jsxToIR,
  type ComponentIR,
  type IRExpression,
} from '@barefootjs/jsx'
import { conformancePins } from '../conformance-pins'
import { renderDivergences, dataPointDivergences } from '../render-divergences'
import { findNestedComponents } from '../adapter/analysis/component-tree.ts'
import { fixture as clientOnlySpreadMemo } from '../../../adapter-tests/fixtures/destructure-default-spread-const-memo-client'

runAdapterConformanceTests({
  name: 'go-template',
  factory: () => new GoTemplateAdapter(),
  render: renderGoTemplateComponent,
  renderIslands: renderGoTemplateIslands,
  // Priority-12 edge-case sweep (炙り出し, #2168): render-level
  // divergences are declared in `../render-divergences` (exported from the
  // package index and published to `ui/compat.lock.json` / the docs
  // compatibility-matrix page by `packages/compat`). Deriving the skip
  // list from that object keeps the public declaration and these test
  // skips from drifting; each entry's rationale lives there.
  skipJsx: Object.keys(renderDivergences),
  // `branch-self-closing` no longer needs a skip — the conditional-
  // marker divergence (Hono `bf-c="sN"` attribute vs Go
  // `<!--bf-cond-start:sN-->` / `<!--bf-cond-end:sN-->` comment pairs)
  // is now collapsed by `normalizeHTML` in adapter-tests (#1266).
  //
  // `return-map` uses a `data-key` serialisation shape that differs
  // between Hono (runtime helper) and Go (template variable) in a
  // way that isn't structural — leaving it on `skipJsx` until a
  // normaliser for the `data-key` shape lands or the fixture splits
  // into per-adapter `expectedHtml`.
  //
  // `style-object-dynamic`, `static-array-children`,
  // `static-array-from-props`, and `static-array-from-props-with-component`
  // are no longer here — they're covered by `expectedDiagnostics`
  // below, asserting that the adapter emits `BF101` / `BF103` /
  // `BF104` at build time instead of silently emitting invalid
  // template syntax (#1266).
  // JSX-render skips: every other shared conformance fixture renders to
  // Hono parity on real Go — including the composed `site/ui` demo
  // corpus (#1467 / #1896): JSX children passed to imported components
  // now render through per-call-site companion defines executed via
  // `bf_tmpl` + `bf_with_children` (see the bf runtime's
  // `TemplateFuncMap`). Shapes the adapter intentionally refuses at
  // build time are pinned in `expectedDiagnostics` below.
  //
  // `data-table` — the last #1896 holdout — now renders to Hono byte
  // parity on real Go and is fully un-skipped (run in CI). Its table
  // body is a keyed `.map` over a `/* @client */`-sorted MEMO whose
  // data is a module-const object array (a memo-derived dynamic loop of
  // imported components); the nested-component slice constructor bakes
  // it via loop-body children companion defines, a wrapper struct +
  // constructor, and block-body memo folding (#1897). On Go it is
  // un-skipped everywhere — including `skipMarkerConformance` below,
  // since the SSR template emits the slot ids the IR declares.
  //
  // `search-params` (router v0.5) now renders on Go: `logical()` parenthesises
  // its multi-token operands so `searchParams().get(k) ?? d` lowers to
  // `{{or (.SearchParams.Get "sort") "none"}}`, and the generated structs carry
  // a `SearchParams bf.SearchParams` binding (zero value → empty query → the
  // author's default). See #1922; Mojo / Xslate stay skipped pending their own
  // env-signal lowering + per-request Perl reader.
  //
  // `search-params-derived-filter` (#2075) is no longer skipped: a LIST-
  // valued memo derived from the searchParams() env signal (the blog
  // `visible` filter shape) now SSR-computes via `bf.FilterEval` — the
  // memo's field type is `[]any` and its constructor init serializes the
  // `.filter` predicate to the runtime evaluator. See the #2075 constructor
  // pins below.
  //
  // `context-provider-nullish-object-fallback` (#2087) is no longer skipped:
  // the Go adapter now models an OBJECT-shaped `createContext` default
  // (`ContextConsumer.defaultKind === 'object'`, `augment-inherited-props.ts`)
  // as a real `map[string]interface{}` consumer field instead of falling
  // through to the scalar `string` default, and `extendProviderContext`
  // lowers the chart shape's `<Ctx.Provider value={{ config: props.config ??
  // {} }}>` into a `map[string]interface{}` Go expression bound into the
  // descendant's constructor call (`providerObjectValueToGoMap` /
  // `lowerProviderMapMemberValue`). The consumer's `ctx.config.label` read
  // lowers through the runtime's case-tolerant `bf_get` (`getFieldValue`,
  // bf.go) instead of a plain `.Ctx.Config.Label` dot-chain, which would
  // require an exact-cased struct/map field that never exists. See
  // go-template-adapter.ts's `member()` `isMapRootedContextChain` branch.
  // Per-fixture build-time contracts for shapes the Go template
  // adapter intentionally refuses to lower. Lives in `../conformance-pins`
  // (not on the shared fixtures) so adding a new adapter doesn't require
  // touching any cross-adapter file — every adapter declares its own
  // refusal set against the canonical fixture corpus.
  expectedDiagnostics: conformancePins,
  // Declared in `../render-divergences` with the limitation each cites.
  skipDataPoints: new Set(Object.keys(dataPointDivergences)),
  // `JSON_STRINGIFY_VIA_CONST` and `MATH_FLOOR_VIA_CONST` pass via
  // `GoTemplateAdapter.templatePrimitives` (#1188) — the identifier-path
  // registry for well-known JS builtins. `USER_IMPORT_VIA_CONST` and
  // `NO_DOUBLE_REWRITE_OF_PROPS_OBJECT` now ALSO pass (#2069): a bespoke
  // user import can never be added to the string-keyed registry (the
  // adapter has no way to know about it ahead of time), but the shared
  // `RelocateEnv.loweringMatchers` acceptance path recognises it via a
  // `LoweringPlugin` the case setup registers around the compile (see
  // `packages/adapter-tests/src/cases/template-primitives.ts`) — the same
  // seam a real userland plugin author would use. No skips left, so
  // `skipTemplatePrimitives` is omitted entirely (defaults to "skip
  // nothing").
  skipMarkerConformance: new Set<string>([
    // Same as Hono / Mojo: `/* @client */` markers on TodoApp's keyed
    // `.map` intentionally elide a slot id from the SSR template that
    // the IR still declares (s6). See hono-adapter.test for the
    // contract.
    'todo-app',
    // Refused (BF101, `loop-row-dynamic-jsx-prop`): the loop row's JSX prop
    // has no delivery, so the template carries none of the markers the IR
    // declares inside it. Graduates with the refusal.
    'jsx-prop-loop-row-element-dynamic',
    'jsx-prop-loop-row-component-dynamic',
    'jsx-prop-loop-row-element-spread-optional',
    'jsx-prop-loop-row-component-spread-optional',
    // (#1897) data-table no longer skipped — loop body children + wrapper
    // struct + block-body memo baking render correctly on Go.
    // `jsx-element-prop-fragment-conditional` (#2703) and
    // `jsx-element-prop-rest-bag-dynamic` (#2805) no longer skipped — both
    // render correctly since named jsx-children props got the same
    // dynamic-delivery route reserved `children` already had (`bf_with_props`
    // for a declared field, `bf_with_bag` for a rest-bag key).
  ]),
  onRenderError: (err, id) => {
    if (err instanceof GoNotAvailableError) {
      console.log(`Skipping [${id}]: ${err.message}`)
      return true
    }
    return false
  },
})

// =============================================================================
// Helpers
// =============================================================================

/**
 * Compile JSX source to ComponentIR using the GoTemplateAdapter.
 */
function compileToIR(source: string, adapter?: GoTemplateAdapter): ComponentIR {
  const result = compileJSX(source.trimStart(), 'test.tsx', {
    adapter: adapter ?? new GoTemplateAdapter(),
    outputIR: true,
  })
  const irFile = result.files.find(f => f.type === 'ir')
  if (!irFile) throw new Error('No IR output')
  return JSON.parse(irFile.content) as ComponentIR
}

/**
 * Compile JSX source and return the generated template output.
 */
function compileAndGenerate(source: string, adapter?: GoTemplateAdapter) {
  const a = adapter ?? new GoTemplateAdapter()
  const ir = compileToIR(source, a)
  return a.generate(ir)
}

test('generateTypes accepts serialized IR for a client-only memo over an array spread', () => {
  const adapter = new GoTemplateAdapter()
  const ir = compileToIR(clientOnlySpreadMemo.source, adapter)

  expect(adapter.generateTypes(ir)).toContain('type DestructureDefaultSpreadConstMemoClientInput struct')
})

// =============================================================================
// Go-Template-Specific Tests
// =============================================================================

describe('GoTemplateAdapter - searchParams() env-signal lowering (#1922)', () => {
  // `searchParams().get(k)` lowers to a method call on the canonical
  // `.SearchParams` struct field, parenthesised inside `or` so the nullish
  // fallback groups correctly.
  test('lowers searchParams().get(k) to .SearchParams.Get and emits the struct binding', () => {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
import { createSearchParams } from '@barefootjs/client'
export function SortLabel() {
  const [searchParams] = createSearchParams()
  return <p>{searchParams().get('sort') ?? 'none'}</p>
}
`, adapter)
    const { template, types } = adapter.generate(ir)
    expect(template).toContain('{{bf_text (or (.SearchParams.Get "sort") "none")}}')
    expect(types).toContain('SearchParams bf.SearchParams')
    expect(types).toContain('SearchParams: in.SearchParams')
  })

  // An aliased destructured getter binds the env signal to a different local
  // name; the call `sp()` still resolves to the canonical `.SearchParams` field
  // (the generated struct field name is fixed, not derived from the JS name).
  test('aliased env-signal getter (`const [sp] = createSearchParams()`) resolves sp() to canonical .SearchParams', () => {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
import { createSearchParams } from '@barefootjs/client'
export function SortLabel() {
  const [sp] = createSearchParams()
  return <p>{sp().get('sort') ?? 'none'}</p>
}
`, adapter)
    const { template, types } = adapter.generate(ir)
    expect(template).toContain('{{bf_text (or (.SearchParams.Get "sort") "none")}}')
    expect(template).not.toContain('.Sp.Get')
    expect(types).toContain('SearchParams bf.SearchParams')
  })
})

describe('GoTemplateAdapter - template-literal text lowering (#1933)', () => {
  // A dynamic text node whose expression is a template literal lowers to a
  // MIX of literal text + `{{...}}` actions (e.g. ` · #${tag}` →
  // ` · #{{.Tag}}`). `renderExpression` must emit that mixed string as-is
  // between bfTextStart/bfTextEnd — wrapping the whole thing in another
  // `{{...}}` produces `{{ · #{{.Tag}}}}`, which `html/template` rejects at
  // parse time with `unrecognized character in action: U+00B7 '·'`. This is
  // the blog PostList status-line shape (the `· #${params().tag}` branch).
  test('template literal in a conditional text branch keeps literal text outside the action', () => {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
'use client'
import { createMemo, createSearchParams } from '@barefootjs/client'
export function StatusLine() {
  const [searchParams] = createSearchParams()
  const tag = createMemo(() => searchParams().get('tag') ?? '')
  return (
    <div className="status">
      {tag() ? \` · #\${tag()}\` : ''}
    </div>
  )
}
`, adapter)
    const { template } = adapter.generate(ir)
    // The literal text ` · #` must sit OUTSIDE the action, with only the
    // interpolation as `{{...}}`. The broken form double-wraps it.
    expect(template).not.toContain('{{ · #')
    expect(template).toContain(' · #{{.Tag}}')
  })

  // Generalised: a template literal with a trailing interpolation in plain
  // dynamic-text position (no conditional) must not be double-wrapped either.
  test('template literal in plain dynamic text is not double-wrapped', () => {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
'use client'
import { createSignal } from '@barefootjs/client'
export function Label() {
  const [n, setN] = createSignal(0)
  return <span>{\`count: \${n()}\`}</span>
}
`, adapter)
    const { template } = adapter.generate(ir)
    expect(template).not.toContain('{{count: ')
    // A `number` signal prints through `bf_to_string` (JS ToString, #3824 step 4).
    expect(template).toContain('count: {{bf_to_string .N}}')
  })

  // A bare string literal that merely *contains* `{{` (NOT a template literal)
  // must still be WRAPPED in an action so html/template evaluates and escapes
  // the string. Emitting the raw Go expression `"{{"` would print the literal
  // quotes and bypass escaping. The skip-wrapping path is reserved for template
  // literals + `{{`-leading action chains, so a substring `includes('{{')` check
  // would wrongly treat this string as template text (#1937 review).
  test('string literal containing "{{" is wrapped, not treated as template text', () => {
    const adapter = new GoTemplateAdapter()
    // Drive renderExpression directly: a JSX `{'{{'}` lowers `expr.expr` to the
    // Go string literal `"{{"`, which contains `{{` but is not a template expr.
    const out = adapter.renderExpression({ expr: `'{{'` } as IRExpression)
    expect(out).toBe('{{"{{"}}')
  })

  // Control: a real template literal IS emitted as-is (mixed text + action),
  // exercising the same code path with the opposite outcome.
  test('template literal expression is emitted as-is via renderExpression', () => {
    const adapter = new GoTemplateAdapter()
    const out = adapter.renderExpression({ expr: '`a #${tag}`' } as IRExpression)
    expect(out).toBe('a #{{bf_to_string .Tag}}')
  })

  // Attribute context: when a `${...}` interpolation lowers to a template
  // literal, its literal text sits OUTSIDE the `{{...}}` actions and so bypasses
  // html/template's attribute escaping. A `"` in a UnoCSS arbitrary value would
  // break the surrounding `class="..."`. The literal parts must be escaped while
  // interpolations stay as actions (#1937 review).
  test('attribute-context template-literal interpolation escapes its literal text', () => {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
export function Label({ tag, active }: { tag: string; active: boolean }) {
  return <div className={\`\${active ? 'on' : 'off'} content-["x"] \${\`a-["y"] \${tag}\`} z\`} />
}
`, adapter)
    const { template: out } = adapter.generate(ir)
    // The `"` from the nested template literal's literal part is escaped, not raw.
    expect(out).toContain('a-[&quot;y&quot;] {{.Tag}}')
    expect(out).not.toContain('a-["y"]')
  })

  // A template literal with an UNSUPPORTED interpolation lowers to the BF101
  // sentinel `""` (the whole expression, not template text). It must still be
  // WRAPPED (`{{""}}`) so the sentinel sits inside an action — not emitted raw,
  // which would render literal quotes into the HTML. The template-literal
  // classification must therefore be reported to `renderExpression` only for a
  // *supported* parse, never for the error sentinel (#1937 review).
  test('unsupported template-literal interpolation is wrapped, not emitted raw', () => {
    const adapter = new GoTemplateAdapter()
    const out = adapter.renderExpression({ expr: '`x ${new Date()}`' } as IRExpression)
    expect(out).toBe('{{""}}')
  })
})

// The wrap-or-not decision (`isTemplateFragment`) treats a leading `{{` as the
// structural marker for "already a self-contained action block", and keys ONLY
// template literals off their parsed kind. That is correct because of a
// load-bearing invariant: a template literal is the *only* expression form that
// interleaves author literal text with `{{...}}` actions, so every OTHER
// fragment producer (find().prop, filter().length, …) emits a pure action block
// that begins with `{{`. These tests pin that invariant: if a future emitter
// prepends literal text to an action block, its output stops starting with
// `{{`, this fails, and the fix is to give that shape a parsed kind
// `isTemplateFragment` can detect (as template literals are handled) — NOT to
// fall back to a fragile `{{` substring scan.
//
// Ternary is deliberately NOT in this list: as of #2335 a value-position
// ternary lowers to the pipeline `(bf_ternary …)`, NOT a `{{if}}…{{end}}`
// fragment, so it is wrapped by the normal expression path like any other
// pipeline — it is no longer a self-contained action block. See the
// `bf_ternary value-position lowering` describe below.
describe('GoTemplateAdapter - template-fragment invariant (#1937)', () => {
  const adapter = new GoTemplateAdapter()
  const blockProducers: [string, string][] = [
    ['find().prop', 'items.find(i => i.active).name'],
    ['findLast().prop', 'items.findLast(i => i.active).name'],
    ['filter().length', 'items.filter(i => i.active).length'],
  ]
  for (const [label, expr] of blockProducers) {
    test(`${label} lowers to a {{-leading action block (no leading literal text)`, () => {
      const out = adapter.renderExpression({ expr } as IRExpression)
      expect(out.startsWith('{{')).toBe(true)
    })
  }
})

// #2335: Go `text/template` has no expression-level conditional, so every
// VALUE-position ternary lowers to the pipeline `(bf_ternary <test> <a> <b>)`
// runtime helper — the SAME form helper-call args already used (#2331) — rather
// than a text-position `{{if}}…{{end}}` action fragment. `Ternary`'s `cond`
// parameter is a strict `bool` (not `{{if}}`-style truthiness), so a
// non-comparison test is wrapped `bf_truthy <value>` (JS `Boolean(x)`).
describe('GoTemplateAdapter - bf_ternary value-position lowering (#2335)', () => {
  const adapter = new GoTemplateAdapter()
  const render = (expr: string) => adapter.renderExpression({ expr } as IRExpression)

  test('a bare-value (non-comparison) test is truthiness-wrapped with bf_truthy', () => {
    // `.Flag`'s Go type is unknown at emit time — `bf_truthy` coerces string /
    // number / bool / nil uniformly, where `{{if}}` truthiness used to.
    expect(render("flag ? 'a' : 'b'")).toBe('{{(bf_ternary (bf_truthy .Flag) "a" "b")}}')
  })

  test('a comparison test is already a bool — no bf_truthy wrap', () => {
    expect(render("n >= 10 ? 'big' : 'small'")).toBe('{{(bf_ternary (bf_ge .N 10) "big" "small")}}')
  })

  test('a negation test is already a bool — no outer bf_truthy wrap', () => {
    expect(render("!open ? 'x' : 'y'")).toBe('{{(bf_ternary (not (bf_truthy .Open)) "x" "y")}}')
  })

  // JS `!x` is `!Boolean(x)`. Go's `not` reads an empty slice/map as false,
  // so a non-bool operand is coerced through `bf_truthy` first (an empty
  // `[]` stays truthy, an absent/nil value falsy); an operand that already
  // lowers to a Go bool keeps the bare `not`.
  test('`!x` coerces a non-bool operand through bf_truthy; a bool-shaped operand keeps bare not', () => {
    // A `!x` text child renders nothing (a boolean, #3824 step 5), so the
    // lowering is read from the expression converter itself.
    const lower = (expr: string): string =>
      (adapter as unknown as { convertExpressionToGo(e: string): string }).convertExpressionToGo(expr)
    expect(render('!tags')).toBe('')
    expect(lower('!tags')).toBe('not (bf_truthy .Tags)')
    expect(lower('!!tags')).toBe('not (not (bf_truthy .Tags))')
    expect(lower('!(n === 1)')).toBe('not (bf_eq .N 1)')
    // An untyped `a && b` yields an operand (`bf_keep_falsy`, #3824), which
    // `!` then tests.
    expect(lower('!(a && b)')).toBe('not (bf_truthy (index (or (bf_keep_falsy .A) (bf_arr .B)) 0))')
  })

  test('a right-folded chain nests as (bf_ternary … (bf_ternary …))', () => {
    expect(render("a ? 'x' : b ? 'y' : 'z'")).toBe(
      '{{(bf_ternary (bf_truthy .A) "x" (bf_ternary (bf_truthy .B) "y" "z"))}}',
    )
  })

  test('nested inside a template literal, it is wrapped once (not a raw fragment)', () => {
    // The ternary is no longer `{{`-leading, so the template-literal emitter
    // wraps it in a single `{{…}}` alongside the literal text.
    expect(render("`btn ${active ? 'on' : 'off'}`")).toBe(
      'btn {{(bf_ternary (bf_truthy .Active) "on" "off")}}',
    )
  })

  test('emits no {{if}} action fragment for a value-position ternary', () => {
    expect(render("flag ? 'a' : 'b'")).not.toContain('{{if')
  })

  // #2863: a multi-part template literal (mixed literal text and MULTIPLE
  // interpolations) as a ternary BRANCH used to lower through the TEXT-
  // position `templateLiteral()` path (`{{.Start}}-{{.End}}`), nesting raw
  // `{{`/`}}` delimiters inside `bf_ternary`'s own argument list — a
  // `html/template` parse error ("unexpected \"{\" in operand") at Go
  // application startup, even though `bf build` itself succeeded. It must
  // instead fold to one pipeline value, chained through the same
  // `bf_concat_str` runtime helper JS string-concat `+` already uses (#2168).
  test('a multi-part template-literal branch folds to a bf_concat_str chain, not a raw fragment (#2863)', () => {
    expect(render('end ? `${start}-${end}` : start')).toBe(
      '{{bf_text (bf_ternary (bf_truthy .End) (bf_concat_str (bf_concat_str (bf_to_string .Start) "-") (bf_to_string .End)) .Start)}}',
    )
  })

  test('a template-literal branch never leaks a raw {{ or }} into the surrounding action (#2863)', () => {
    const out = render('end ? `${start}-${end}` : start')
    const inner = out.slice(2, -2) // strip the outer {{ }} the whole expression is wrapped in
    expect(inner).not.toContain('{{')
    expect(inner).not.toContain('}}')
  })

  test('a single-part template-literal branch reduces to the bare value, no bf_concat_str wrap (#2863)', () => {
    expect(render('end ? `${start}` : end')).toBe('{{bf_text (bf_ternary (bf_truthy .End) (bf_to_string .Start) .End)}}')
  })

  test('static text in a template-literal branch is an escaped Go string literal (#2863)', () => {
    expect(render('end ? `say "hi" ${start}` : end')).toBe(
      '{{bf_text (bf_ternary (bf_truthy .End) (bf_concat_str "say \\"hi\\" " (bf_to_string .Start)) .End)}}',
    )
  })

  test('a nested ternary inside a template-literal branch still lowers to bf_ternary, not {{if}} (#2863)', () => {
    const out = render('end ? `x ${flag ? \'a\' : \'b\'}` : end')
    expect(out).toBe(
      '{{bf_text (bf_ternary (bf_truthy .End) (bf_concat_str "x " (bf_ternary (bf_truthy .Flag) "a" "b")) .End)}}',
    )
    expect(out).not.toContain('{{if')
  })
})

// #2863 follow-up: the same value-position leak existed for a `+`/`||`
// operand and a registered-lowering (`queryHref`) argument, not just a
// `bf_ternary` branch — every such position funnels through the Go
// adapter's shared `lowerValueOperand` door (`expr/url-builder.ts`).
describe('GoTemplateAdapter - value-position template literal in other operand positions (#2863)', () => {
  const adapter = new GoTemplateAdapter()
  const render = (expr: string) => adapter.renderExpression({ expr } as IRExpression)

  test('a template-literal operand of `+` folds through bf_concat_str, not a raw fragment', () => {
    const out = render('`${a}-${b}` + a')
    const inner = out.slice(2, -2)
    expect(inner).not.toContain('{{')
    expect(inner).toContain('bf_concat_str')
  })

  test('a template-literal operand of `||` folds through bf_concat_str, not a raw fragment', () => {
    const out = render('a || `${a}-${b}`')
    const inner = out.slice(2, -2)
    expect(inner).not.toContain('{{')
  })

  // The issue's exact repro shape: a local, expression-bodied helper arrow
  // (`eventTime`) whose body is the ternary+template-literal, called from a
  // `.map()` row. A ternary written DIRECTLY inline in JSX instead compiles
  // to a text-position `IRConditional` (`{{if}}…{{else}}…{{end}}`, correct
  // and unaffected by this bug) — the buggy VALUE-position path is only
  // reached once `inlineLocalHelperCall` substitutes the helper's body into
  // the `eventTime(event)` call site and the Go adapter re-parses the
  // result as a plain expression, not a JSX conditional.
  test('the issue #2863 repro: a local-helper ternary+template-literal inlined in a .map() row lowers to valid Go source', () => {
    const { template } = compileAndGenerate(`
'use client'
import { createSignal } from '@barefootjs/client'
type Event = { id: string; time: string; endTime: string }
type Dashboard = { events: Event[] }
const empty: Dashboard = { events: [] }
export function Schedule() {
  const [data] = createSignal<Dashboard>(empty)
  const eventTime = (event: Event) =>
    event.endTime ? \`\${event.time}–\${event.endTime}\` : event.time
  return (
    <ol>
      {data().events.map((event) => (
        <li key={event.id}><time>{eventTime(event)}</time></li>
      ))}
    </ol>
  )
}
`)
    expect(template).toContain(
      '(bf_ternary (bf_truthy .EndTime) (bf_concat_str (bf_concat_str .Time "–") .EndTime) .Time)',
    )
    expect(template).not.toContain('{{.Time}}–{{.EndTime}}')
  })
})

// #2863 (pullfrog review on #2877): three more argument/operand positions
// that reach a template literal without going through `lowerValueOperand`/
// `emitOperand` — verified to reproduce the identical `unexpected "{" in
// operand` class of bug before this fix, via a standalone script driving
// `html/template.Parse` on the pre-fix output.
describe('GoTemplateAdapter - value-position template literal in condition/array-method/index positions (#2863 follow-up)', () => {
  // `renderConditionExpr`'s own `binary`/`unary`/`logical` recursion is a
  // SEPARATE walker from the generic `emit()` dispatcher (it threads a
  // `preamble` string `emitOperand` doesn't track) — reached whenever a
  // ternary/`&&`/`||`/`!` TEST is a comparison against (or otherwise
  // contains) a template literal, since `lowerTernaryTest`/`lowerUrlGuard`'s
  // "bool-shape" branch routes through `convertConditionToGo` instead of
  // `lowerValueOperand`.
  test('a ternary TEST comparing to a template literal folds through bf_concat_str inside the {{if}}', () => {
    const { template } = compileAndGenerate(`
'use client'
import { createSignal } from '@barefootjs/client'
export function T() {
  const [x] = createSignal('x')
  const [y] = createSignal('y')
  const [z] = createSignal('z')
  return <span>{(x() === \`\${y()}-\${z()}\`) ? 'a' : 'b'}</span>
}
`)
    expect(template).toContain('{{if bf_eq .X (bf_concat_str (bf_concat_str .Y "-") .Z)}}')
  })

  // `arrayMethod()`'s per-method cases (`join`, `includes`, `indexOf`, …) all
  // lower their receiver/args via the dispatcher's plain `emit`, not
  // `emitOperand` — no ternary or helper-inlining needed to reach the bug.
  test('Array.join with a template-literal separator folds through bf_concat_str', () => {
    const { template } = compileAndGenerate(`
'use client'
import { createSignal } from '@barefootjs/client'
export function T() {
  const [items] = createSignal<string[]>([])
  const [y] = createSignal('y')
  const [z] = createSignal('z')
  return <span>{items().join(\`\${y()}-\${z()}\`)}</span>
}
`)
    expect(template).toContain('bf_join (.Items) (bf_concat_str (bf_concat_str .Y "-") .Z)')
  })

  // `indexAccess()` lowers both the object and the index via plain `emit`.
  test('a computed index-access with a template-literal key folds through bf_concat_str', () => {
    const { template } = compileAndGenerate(`
'use client'
import { createSignal } from '@barefootjs/client'
export function T() {
  const [obj] = createSignal<Record<string, string>>({})
  const [y] = createSignal('y')
  const [z] = createSignal('z')
  return <span>{obj()[\`\${y()}-\${z()}\`]}</span>
}
`)
    expect(template).toContain('bf_get_exact .Obj (bf_concat_str (bf_concat_str .Y "-") .Z)')
  })
})

// #2335 item 2 (correctness): a ternary used as a boolean CONDITION used to
// return only its lowered `test`, silently discarding both branches. It now
// lowers faithfully to `(bf_ternary …)`, truthiness-checked by the enclosing
// `{{if}}`. Rendered-output parity is pinned by the `condition-position-ternary`
// conformance fixture; this pins the template SOURCE shape.
describe('GoTemplateAdapter - bf_ternary condition-position lowering (#2335)', () => {
  test('a ternary sub-condition keeps both branches inside the {{if}} test', () => {
    const { template } = compileAndGenerate(`
'use client'
import { createSignal } from '@barefootjs/client'
export function P() {
  const [mode, setMode] = createSignal('a')
  const [show, setShow] = createSignal(true)
  const [hide, setHide] = createSignal(false)
  return <div>{(mode() === 'a' ? show() : hide()) ? <span>Y</span> : <span>N</span>}</div>
}
`)
    expect(template).toContain('{{if (bf_ternary (bf_eq (bf_string .Mode) "a") .Show .Hide)}}')
    // The old bug collapsed the condition to just the test — assert we no
    // longer emit the branch-discarding `{{if (eq (bf_string .Mode) "a")}}`.
    expect(template).not.toContain('{{if (eq (bf_string .Mode) "a")}}')
  })
})

// #2335 item 3 (cleanup): an attribute-value ternary reached through the
// ParsedExpr `conditional` emitter lowers to a single `{{bf_ternary …}}` action
// inside the attribute string, not an inline `{{if}}…{{end}}` fragment.
describe('GoTemplateAdapter - bf_ternary attribute-position lowering (#2335)', () => {
  test('a numeric-branch attr ternary emits name="{{bf_ternary …}}"', () => {
    const { template } = compileAndGenerate(`
'use client'
import { createSignal } from '@barefootjs/client'
export function P() {
  const [active, setActive] = createSignal(false)
  return <button data-step={active() ? 2 : 1}>x</button>
}
`)
    // `active` is a proven boolean signal, so its test is native (#3824 step 1).
    expect(template).toContain('data-step="{{(bf_ternary .Active 2 1)}}"')
  })
})

describe('GoTemplateAdapter - arithmetic text uses JS number spelling (#3320)', () => {
  // `bf_add`/`bf_div`/… box their result as `any`; a `float64` printed by
  // html/template's own `fmt.Sprint` takes Go's `%v` exponent form, so a
  // TEXT-position arithmetic value prints through `bf_string` instead.
  test('a text-position arithmetic expression is wrapped in bf_string', () => {
    const { template } = compileAndGenerate(`
export function N(props: { value: number }) {
  return <div><i>{props.value + 0.5}</i><b>{props.value / 4}</b><s>{-props.value}</s><u>{\`v=\${props.value * 2}\`}</u></div>
}
`)
    expect(template).toContain('{{bf_string (bf_add .Value (bf_number "0.5"))}}')
    expect(template).toContain('{{bf_string (bf_div .Value 4)}}')
    expect(template).toContain('{{bf_string (bf_neg .Value)}}')
    expect(template).toContain('v={{bf_to_string (bf_mul .Value 2)}}')
  })

  test('a plain number prop read goes through bf_text; a string read is left alone and a string concat harmlessly wrapped', () => {
    // A `number` prop is a `float64` field, which `fmt.Sprint` would print
    // as `1.5e+06` from a million on.
    const { template } = compileAndGenerate(`
export function N(props: { value: number; a: string; b: string }) {
  return <div><i>{props.value}</i><b>{props.a + props.b}</b><s>{props.a}</s></div>
}
`)
    expect(template).toContain('{{bfTextStart "s0"}}{{bf_text .Value}}{{bfTextEnd}}')
    expect(template).toContain('{{bf_string (bf_concat_str .A .B)}}')
    expect(template).toContain('{{bfTextStart "s4"}}{{.A}}{{bfTextEnd}}')
  })

  test('a useContext local with a number default is a float64 printed through bf_text', () => {
    const { template, types } = compileAndGenerate(`
'use client'
import { createContext, useContext } from '@barefootjs/client'
const LimitContext = createContext(1500000)
export function LimitLabel() {
  const limit = useContext(LimitContext)
  return <span data-limit={limit}>{limit}</span>
}
`)
    expect(types).toMatch(/^\s+Limit float64\b/m)
    expect(template).toContain('data-limit="{{bf_text .Limit}}"')
    expect(template).toContain('{{bf_text .Limit}}')
  })
})

describe('GoTemplateAdapter - comparisons go through the JS helpers (#3330)', () => {
  // html/template's `eq`/`gt`/… refuse a float64 operand against an int
  // literal, so every JS comparison lowers to `bf_eq`/`bf_gt`/….
  test('attribute ternary and conditional rendering, both operand orders', () => {
    const { template } = compileAndGenerate(`
export function F(props: { values: number[] }) {
  return (
    <div>
      {props.values.map(value => (
        <li key={value} data-gt={value > 0 ? 'y' : 'n'} data-eq={value === 3 ? 'y' : 'n'} data-ne={value !== 0 ? 'y' : 'n'} data-ge={1.5 >= value ? 'y' : 'n'}>
          {value <= 1 ? <b>s</b> : <i>b</i>}
        </li>
      ))}
    </div>
  )
}
`)
    expect(template).toContain('bf_gt . 0')
    expect(template).toContain('bf_eq . 3')
    expect(template).toContain('bf_ne . 0')
    expect(template).toContain('bf_le . 1')
    expect(template).toContain('bf_ge (bf_number "1.5") .')
    expect(template).not.toMatch(/\{\{if (eq|ne|gt|lt|ge|le) /)
  })
})

describe('GoTemplateAdapter - underscore-prefixed props (#3336)', () => {
  // A leading `_` has no upper case: such a prop gets an `X`-prefixed
  // exported field on Input, Props, the constructor and every template read,
  // while the JSON / caller-props key keeps the original spelling.
  test('exports the field and keeps the original key', () => {
    const { template, types } = compileAndGenerate(`
export function U(props: { value: string; _value: string; __bf_root_value: string }) {
  return <p data-plain={props.value} data-single={props._value} data-other={props.__bf_root_value} />
}
`)
    expect(template).toContain('data-single="{{.X_value}}"')
    expect(template).toContain('data-other="{{.X__bf_root_value}}"')
    expect(template).toContain('data-plain="{{.Value}}"')
    expect(types).toContain('X__bf_root_value string `json:"__bf_root_value"`')
    expect(types).toContain('bfCallerProps["_value"] = in.X_value')
    expect(types).toContain('X__bf_root_value: in.X__bf_root_value,')
  })

  test('refuses two props that map to the same Go field', () => {
    const adapter = new GoTemplateAdapter()
    adapter.generate(compileToIR(`
export function U(props: { x_a: string; _a: string }) {
  return <p data-a={props._a} data-b={props.x_a} />
}
`))
    const error = adapter.errors.find(e => e.code === 'BF101')
    expect(error?.message).toContain("Props 'x_a' and '_a' of <U> both map to the Go struct field 'X_a'")
  })

  test('refuses colliding caller keys renamed to distinct local bindings', () => {
    const adapter = new GoTemplateAdapter()
    adapter.generate(compileToIR(`
export function U({ _a: first, x_a: second }: { _a: string; x_a: string }) {
  return <p>{first}:{second}</p>
}
`))
    const errors = adapter.errors.filter(e => e.code === 'BF101')
    expect(errors).toHaveLength(1)
    expect(errors[0].message).toContain("Props '_a' and 'x_a' of <U> both map to the Go struct field 'X_a' of the Input type")
  })

  test('distinct caller keys with their own fields are not a collision', () => {
    const adapter = new GoTemplateAdapter()
    adapter.generate(compileToIR(`
export function U({ _a: first, b: second }: { _a: string; b: string }) {
  return <p>{first}:{second}</p>
}
`))
    expect(adapter.errors.filter(e => e.code === 'BF101')).toEqual([])
  })
})

describe('GoTemplateAdapter - optional-chained .length (#3332)', () => {
  // `x?.length` is `undefined` for an absent receiver, so it must not
  // collapse to `bf_length nil`'s 0; a plain `.length` stays unguarded.
  test('guards an optional read and leaves a plain read alone', () => {
    const { template } = compileAndGenerate(`
export function F(props: { items?: number[]; all: number[] }) {
  return <p>{props.items?.length}|{props.all.length}</p>
}
`)
    expect(template).toContain('bf_ternary (bf_is_nullish .Items) (bf_undefined) (bf_length .Items)')
    expect(template).toContain('{{bf_length .All}}')
  })
})

describe('GoTemplateAdapter - condition .length lowering (#3609)', () => {
  // A string's `.length` counts UTF-16 code units (`bf_length`), not the
  // UTF-8 bytes Go's `len` counts. Only a receiver declared as an array
  // keeps `len`, whose element count is the same answer.
  test('a string or untyped receiver takes bf_length, an array receiver keeps len', () => {
    const { template } = compileAndGenerate(`
'use client'
import { createSignal } from '@barefootjs/client'
export function F(props: { word: string; tags: string[] }) {
  const [text] = createSignal('日本語')
  return <p>{props.word.length > 3 ? 'a' : 'b'}{text().length > 3 ? 'c' : 'd'}{props.tags.length > 0 ? 'e' : 'f'}</p>
}
`)
    expect(template).toContain('gt (bf_length .Word) 3')
    expect(template).toContain('gt (bf_length .Text) 3')
    expect(template).toContain('gt (len .Tags) 0')
  })
})

describe('GoTemplateAdapter - Adapter Specific', () => {
  describe('generate - Go struct types', () => {
    test('deduplicates struct field when signal name matches prop name (#461)', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Example(props: { label?: string }) {
  const [label, setLabel] = createSignal(props.label ?? 'Default')
  return <div>{label()}</div>
}
`)
      const result = adapter.generate(ir)

      expect(result.types).toBeDefined()
      // Should have exactly one Label field, not two
      const labelFields = result.types!.match(/\bLabel\b.*`json:"label"`/g) ?? []
      expect(labelFields.length).toBe(1)

      // NewExampleProps should have exactly one Label assignment (beside the
      // constructor's read of the `bf.Opt` Input field)
      const labelAssignments = result.types!.match(/Label: (?!input\.)/g) ?? []
      expect(labelAssignments.length).toBe(1)
    })

    test('generates Go struct types', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Counter(props: { initial?: number }) {
  const [count, setCount] = createSignal(props.initial ?? 0)
  return <div>{count()}</div>
}
`)
      const result = adapter.generate(ir)

      expect(result.types).toBeDefined()
      expect(result.types).toContain('package components')
      expect(result.types).toContain('type CounterProps struct')
      expect(result.types).toContain('ScopeID string')
      expect(result.types).toContain('Initial bf.Opt[float64]')
      expect(result.types).toContain('Count float64')
    })

    test('module pure-string const referenced in className inlines the literal (#1467 Phase 2b)', () => {
      // A module-scope `const X = 'literal'` used inside a className
      // template literal must inline its value, NOT emit `{{.X}}` against a
      // Props field that never exists (Go fails `can't evaluate field X`).
      // Hono inlines it at runtime; this restores byte-parity.
      const source = `
"use client"
const labelClasses = 'flex items-center group-data-[disabled=true]:opacity-50'
export function Label({ className = '' }: { className?: string }) {
  return <label className={\`\${labelClasses} \${className}\`} />
}
`
      const { template, types } = compileAndGenerate(source)
      // The literal is inlined as a Go string literal, escaped tokens intact.
      expect(template).toContain(
        '{{"flex items-center group-data-[disabled=true]:opacity-50"}}',
      )
      // No struct-field reference to the const, and no Props field for it.
      expect(template).not.toContain('.LabelClasses')
      expect(types).not.toContain('LabelClasses')
    })

    test('dynamic loop with child component → NewXxxProps carries a populate-this-slice doc comment (#1442 echo TodoApp repro)', () => {
      // Regression: a `todos().map(t => <TodoItem todo={t} />)` loop with a
      // dynamic array (signal getter, not a static prop) declares
      // `TodoItems []TodoItemProps` on the Props struct, but
      // `NewTodoAppProps` returned it empty — and the SSR template
      // iterated over the empty slice into a blank list with no signal
      // anywhere. The "you must populate this in your handler" rule was
      // pure tribal knowledge.
      //
      // Now `NewXxxProps`'s doc comment carries a concrete example for
      // every dynamic loop child, including the field name, the child's
      // Input/Props names, and the slot id needed for bf-h / bf-m.
      // Authors land on the comment as soon as they read the generated
      // file and see exactly what to do.
      const adapter = new GoTemplateAdapter()
      const todoItemIR = compileToIR(`
"use client"
type Todo = { id: number; text: string; done: boolean }
export function TodoItem(props: { todo: Todo }) {
  return <li>{props.todo.text}</li>
}
`)
      // Sanity: TodoItem alone produces a Props struct; no dynamic loop
      // inside it, so no extra comment.
      const todoItemResult = adapter.generate(todoItemIR)
      expect(todoItemResult.types).not.toContain('NOTE: `')

      const todoAppIR = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"
import { TodoItem } from './TodoItem'

type Todo = { id: number; text: string; done: boolean }

export function TodoApp(props: { initial?: Todo[] }) {
  const [todos, setTodos] = createSignal<Todo[]>(props.initial ?? [])
  return (
    <ul>
      {todos().map(todo => (
        <TodoItem key={todo.id} todo={todo} />
      ))}
    </ul>
  )
}
`)
      const result = adapter.generate(todoAppIR)
      // Doc-comment carries the per-child concrete example, naming the
      // populated field, the child's Input/Props types, and the bf-h /
      // bf-m wiring the SSR template relies on.
      expect(result.types).toContain('NOTE: `TodoItems`')
      expect(result.types).toContain('props.TodoItems = make([]TodoItemProps, len(items))')
      expect(result.types).toContain('NewTodoItemProps(TodoItemInput{')
      // No scope id or host link: the render assigns them from the mount.
      expect(result.types).not.toContain('.BfParent =')
      expect(result.types).toContain('props.TodoItems[i].BfMount =')
    })

    test('signal initialized via `(props.X ?? []).length` lands as a number, not []T (#1442 echo TodoApp repro)', () => {
      // Regression: the seed's prop passthrough (now `seedPassthroughPropName`) greedily matched
      // any `(props.X ?? Y).<something>` shape and propagated the prop's
      // Go type ([]Todo) to the signal field, even when the trailing
      // accessor (`.length`) transformed the expression to a number.
      // The signal was `Seq []Todo` instead of a number, which is
      // technically a Go compile error if the field is consumed
      // arithmetically — runtime behaviour was a silent wrong-type
      // initialisation.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal, createMemo } from "@barefootjs/client"

type Todo = { id: number; text: string; done: boolean }

export function TodoApp(props: { initial?: Todo[] }) {
  const [todos] = createSignal<Todo[]>(props.initial ?? [])
  const [seq] = createSignal((props.initial ?? []).length)
  const remaining = createMemo(() => todos().filter(t => !t.done).length)
  const total = createMemo(() => todos().length)
  return <div>{seq()} {remaining()} / {total()}</div>
}
`)
      const result = adapter.generate(ir)
      // Signal seeded from `.length` of an array → number → Go float64,
      // the Go type of every TS `number` signal.
      expect(result.types).toContain('Seq float64')
      // Memos whose body is a `.length` chain → also int (analyzer
      // now runs inferTypeFromValue on the arrow body for memos).
      expect(result.types).toContain('Remaining int')
      expect(result.types).toContain('Total int')
      // The optional prop holds its JS value (U8) off a `bf.Opt` of the
      // array type; the array signal still uses the array type.
      expect(result.types).toContain('Initial bf.Opt[[]Todo]')
      expect(result.types).toContain('Todos []Todo')
      expect(result.types).toContain('Todos: bf.Coerce(*new([]Todo), in.Initial),')
      // The misclassified shapes from the original repro must not
      // resurface — even as `interface{}` (the fallback before the
      // analyzer recognised `.length`).
      expect(result.types).not.toContain('Seq []Todo')
      expect(result.types).not.toContain('Remaining interface{}')
      expect(result.types).not.toContain('Total interface{}')
    })

    test('hoists signal-time `props.X ?? N` fallback into shared local var (#1423)', () => {
      // Mirrors the Mojo manifest-defaults coverage (#1419): when the
      // signal default lives on a `??` against a bare prop access, the
      // generator hoists the fallback so the signal and any derived memo
      // share one fallback-applied value.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal, createMemo } from "@barefootjs/client"

export function Counter(props: { initial?: number }) {
  const [count, setCount] = createSignal(props.initial ?? 99)
  const doubled = createMemo(() => count() * 2)
  return <div>{count()} {doubled()}</div>
}
`)
      const result = adapter.generate(ir)
      expect(result.types).toBeDefined()
      const types = result.types!

      // The fallback applies only when the prop is ABSENT: an explicit
      // `Initial: 0` is honoured (JS `0 ?? 99` is `0`, #2248).
      expect(types).toContain('Initial interface{}')
      expect(types).toContain('var initial float64 = 99')
      expect(types).toMatch(/if !bf\.IsNullish\(in\.Initial\) \{\s*initial = bf\.ToFloat64\(in\.Initial\)\s*\}/)

      // Signal and memo reference the hoisted variable; the prop field keeps
      // the caller's value, since no signal shares it (#3577).
      expect(types).toContain('Initial: in.Initial,')
      expect(types).toContain('Count: initial,')
      expect(types).toContain('Doubled: initial * 2,')

      // Pre-fix output is no longer present.
      expect(types).not.toContain('Count: in.Initial,')
      expect(types).not.toContain('Doubled: in.Initial * 2,')
    })

    test('zero-fallback (`??  0`) hoists against an undefined prop too (#1423, U8)', () => {
      // The prop's field holds the JS value (`bf.Undefined` when omitted),
      // so even a zero fallback is applied by a nullish test: a present `0`
      // and an omitted prop both seed `0`.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Counter(props: { initial?: number }) {
  const [count, setCount] = createSignal(props.initial ?? 0)
  return <div>{count()}</div>
}
`)
      const result = adapter.generate(ir)
      const types = result.types!
      expect(types).not.toContain('initial := in.Initial')
      expect(types).toContain('var initial float64 = 0')
      expect(types).toContain('Initial: in.Initial,')
      expect(types).toContain('Count: initial,')
    })

    test('hoists string fallback for `props.X ?? "default"` (#1423)', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Label(props: { label?: string }) {
  const [text, setText] = createSignal(props.label ?? 'Default')
  return <div>{text()}</div>
}
`)
      const result = adapter.generate(ir)
      const types = result.types!
      // An explicit `Label: ""` input stays empty (JS `'' ?? 'Default'` is
      // `''`, #2248).
      expect(types).toContain('Label interface{}')
      expect(types).toContain('var label string = "Default"')
      expect(types).toMatch(/if !bf\.IsNullish\(in\.Label\) \{\s*label = in\.Label\.\(string\)\s*\}/)
      expect(types).toContain('Label: in.Label,')
      // Signal name `text` differs from prop name `label`, so the
      // signal field gets its own entry that resolves through the
      // hoisted var.
      expect(types).toContain('Text: label,')
    })

    test('hoists `props.X ?? true` against nil (#1423 review, #2248)', () => {
      // Bool-true falls through the same hoist path as int / string. The
      // interface{} field is nil only when the caller omitted the prop, so
      // an explicit `Checked: false` survives (JS `false ?? true` is
      // `false`).
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Check(props: { checked?: boolean }) {
  const [c, setC] = createSignal(props.checked ?? true)
  return <div>{c() ? 'on' : 'off'}</div>
}
`)
      const result = adapter.generate(ir)
      const types = result.types!
      expect(types).toContain('Checked interface{}')
      expect(types).toContain('var checked bool = true')
      expect(types).toMatch(/if !bf\.IsNullish\(in\.Checked\) \{\s*checked = in\.Checked\.\(bool\)\s*\}/)
      expect(types).toContain('Checked: in.Checked,')
      expect(types).toContain('C: checked,')
    })

    test('flips a bare TEXT-POSITION optional scalar prop to interface{} (#2267)', () => {
      // The trigger nobody pinned directly until #2327: an optional
      // no-default primitive consumed as bare `{props.X}` text (no `??`, no
      // omittable attribute, no presence check) flips to interface{} so an
      // absent prop renders '' like JS undefined instead of the Go zero
      // value / `<no value>`. This is the exact shape behind
      // integrations' PostArticle prevTitle/nextTitle — the regen drift
      // #2327 tracked. The required sibling stays a concrete string.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
export function Pager(props: { prevSlug: string; prevTitle?: string }) {
  return <div>{props.prevSlug ? <a>{props.prevTitle}</a> : ''}</div>
}
`)
      const result = adapter.generate(ir)
      const types = result.types!
      expect(types).toContain('PrevTitle interface{}')
      expect(types).toContain('PrevSlug string')
    })

    test('hoists the DESTRUCTURED `x ?? N` seed via signal.parsed (#2259)', () => {
      // Destructured components have no `propsObjectName`, so the seed's
      // prop reference is a bare identifier — matched structurally on the
      // signal's ParsedExpr, then routed through the same nullish flip +
      // hoisted-var machinery as `props.size ?? 1` (#2248/#2252 parity).
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Counter({ size }: { size?: number }) {
  const [count, setCount] = createSignal(size ?? 1)
  return <div>{count()}</div>
}
`)
      const result = adapter.generate(ir)
      const types = result.types!
      expect(types).toContain('Size interface{}')
      expect(types).toContain('var size float64 = 1')
      expect(types).toMatch(/if !bf\.IsNullish\(in\.Size\) \{\s*size = bf\.ToFloat64\(in\.Size\)\s*\}/)
      expect(types).toContain('Size: in.Size,')
      expect(types).toContain('Count: size,')
    })

    test('destructured `x ?? 0` seeds through the hoisted fallback (#2259, U8)', () => {
      // An optional prop holds its JS value whatever its fallback, so the
      // zero-equivalent `?? 0` is a nullish test too — NOT the literal `0`
      // the pre-#2259 lowering emitted for the unrecognized identifier form.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Counter({ size }: { size?: number }) {
  const [count, setCount] = createSignal(size ?? 0)
  return <div>{count()}</div>
}
`)
      const result = adapter.generate(ir)
      const types = result.types!
      expect(types).toContain('Size bf.Opt[float64]')
      expect(types).toContain('Size interface{}')
      expect(types).toContain('Size: in.Size,')
      expect(types).toContain('Count: size,')
    })

    test('negative fallback (`?? -1`) hoists in both prop styles (#2259 review)', () => {
      // `-1` parses as unary minus around a number literal, not a literal —
      // the structural seed match must reconstruct the sign, in the
      // props-object form (where it preempts the regex path) and the
      // destructured form alike.
      for (const [params, ref] of [
        ['props: { size?: number }', 'props.size'],
        ['{ size }: { size?: number }', 'size'],
      ]) {
        const adapter = new GoTemplateAdapter()
        const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Counter(${params}) {
  const [count, setCount] = createSignal(${ref} ?? -1)
  return <div>{count()}</div>
}
`, adapter)
        const types = adapter.generate(ir).types!
        expect(types).toContain('Size interface{}')
        expect(types).toContain('var size float64 = -1')
        expect(types).toContain('Count: size,')
      }
    })

    test('string fallback with quotes survives the structural match unmangled (#2259 review)', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Label({ label }: { label?: string }) {
  const [text, setText] = createSignal(label ?? 'say "hi"')
  return <div>{text()}</div>
}
`, adapter)
      const types = adapter.generate(ir).types!
      expect(types).toContain('var label string = "say \\"hi\\""')
      expect(types).not.toContain('\\\\')
    })

    test('destructure DEFAULT applies on a nil field only, not on an explicit zero', () => {
      // `{ size = 5 }` never sees a nullish binding in JS (the default
      // already applied), but the default applies to an absent prop only:
      // an explicit `0` stays `0`. The field is nillable so the two differ,
      // and the constructor applies the default to a nil field.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Counter({ size = 5 }: { size?: number }) {
  const [count, setCount] = createSignal(size)
  return <div>{count()}</div>
}
`)
      const result = adapter.generate(ir)
      const types = result.types!
      expect(types).toContain('Size interface{}')
      expect(types).toContain('if bf.IsUndefined(in.Size) {\n\t\tin.Size = 5.0\n\t}')
      expect(types).not.toContain('in.Size == 0')
    })

    test('skips hoist for zero-equivalent string and float fallbacks (#1423 review)', () => {
      // The skip predicate compares the Go fallback against the
      // type's zero literal — covers `?? ''` (string) and `?? 0.0`
      // (numeric spelling that parses to zero), not just the bare
      // `?? 0` / `?? false` literals.
      const adapter = new GoTemplateAdapter()
      const emptyStringIr = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Label(props: { label?: string }) {
  const [text, setText] = createSignal(props.label ?? '')
  return <div>{text()}</div>
}
`)
      const emptyStringTypes = adapter.generate(emptyStringIr).types!
      expect(emptyStringTypes).not.toContain('label := in.Label')
      expect(emptyStringTypes).toContain('Label: in.Label,')

      const floatIr = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Score(props: { value?: number }) {
  const [v, setV] = createSignal(props.value ?? 0.0)
  return <div>{v()}</div>
}
`)
      const floatTypes = adapter.generate(floatIr).types!
      expect(floatTypes).not.toContain('value := in.Value')
      expect(floatTypes).toContain('Value: in.Value,')
    })

    test('bakes typed struct array-literal initial values into NewXxxProps (#1672)', () => {
      // A signal typed `Item[]` lands in a `[]Item` field whose template loop
      // body reaches each element via struct field access (`.ID`). Baking the
      // inline literal as a Go struct slice — capitalising keys to match the
      // generated field names — lets the Go SSR render the list. Previously
      // `convertInitialValue` returned `nil` for any array literal, freezing
      // SSR loops to empty (the reason whole-item-conditional loop fixtures
      // had to skip Go render conformance — #1665 / #1672).
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

type Item = { id: string }
export function List() {
  const [items] = createSignal<Item[]>([{ id: "a" }, { id: "b" }, { id: "c" }])
  return <ul>{items().map((t) => <li key={t.id}>{t.id}</li>)}</ul>
}
`)
      const types = adapter.generate(ir).types!
      expect(types).not.toContain('Items: nil,')
      expect(types).toContain('Items: []Item{')
      expect(types).toContain('Item{ID: "a"}')
      expect(types).toContain('Item{ID: "b"}')
      expect(types).toContain('Item{ID: "c"}')
    })

    test('bakes scalar array-literal initial values into NewXxxProps (#1672)', () => {
      // Scalar loops render each element via `{{.}}`, so an `[]interface{}`
      // (untyped) or `[]string` (typed) slice literal both render correctly.
      const adapter = new GoTemplateAdapter()
      const untypedIr = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Tags() {
  const [tags] = createSignal(["x", "y", "z"])
  return <ul>{tags().map((t) => <li key={t}>{t}</li>)}</ul>
}
`)
      expect(adapter.generate(untypedIr).types!).toContain(
        'Tags: []interface{}{"x", "y", "z"},',
      )

      const typedIr = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Tags() {
  const [tags] = createSignal<string[]>(["x", "y", "z"])
  return <ul>{tags().map((t) => <li key={t}>{t}</li>)}</ul>
}
`)
      expect(adapter.generate(typedIr).types!).toContain(
        'Tags: []string{"x", "y", "z"},',
      )
    })

    test('bakes a numeric scalar array from the carried tree (Roadmap A-3)', () => {
      // The analyzer carries `SignalInfo.parsed`, so the scalar-array bake
      // reads the structured tree (`parsedLiteralToGo`) instead of re-parsing
      // the value string with `ts.createSourceFile`. Each numeric element uses
      // the carried raw token (= `NumericLiteral.text`), so the bake matches
      // the fallback byte-for-byte — including TS's `.text` normalisation of
      // `1e3` → `1000` and `0x10` → `16`.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Nums() {
  const [ns] = createSignal<number[]>([1, 2, 1e3, 0x10])
  return <ul>{ns().map((n) => <li key={n}>{n}</li>)}</ul>
}
`)
      // `number[]` elements are `interface{}` (#3310) so a fractional element
      // is representable; integer elements stay Go ints.
      expect(adapter.generate(ir).types!).toContain(
        'Ns: []interface{}{1, 2, 1000, 16},',
      )
    })

    test('synthesises a struct for an untyped object array and bakes it (#1680)', () => {
      // An untyped object array has no element type to bake against. Rather
      // than leave it nil (empty SSR loop), infer a struct from the literal's
      // shape, emit it, type the signal field as a slice of it, and bake the
      // items — so the loop body's struct field access (`.ID`) resolves.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function List() {
  const [items] = createSignal([{ id: "a", n: 1, ok: true }, { id: "b", n: 2, ok: false }])
  return <ul>{items().map((t) => <li key={t.id}>{t.id}</li>)}</ul>
}
`)
      const types = adapter.generate(ir).types!
      // A struct is synthesised with one field per inferred key + Go type
      // (a `number` key is `float64` whatever its literals).
      expect(types).toMatch(/type \w+ struct \{[\s\S]*ID string[\s\S]*N float64[\s\S]*Ok bool[\s\S]*\}/)
      // The signal field is a slice of the synthesised struct, not []interface{}.
      // Excluded from bf-p (json:"-") — component-internal signal state (#2672).
      expect(types).toMatch(/Items \[\]\w+ `json:"-"`/)
      expect(types).not.toContain('Items []interface{}')
      // The initial items are baked, not nil.
      expect(types).not.toContain('Items: nil,')
      expect(types).toMatch(/Items: \[\]\w+\{\w+\{ID: "a", N: 1, Ok: true\}, \w+\{ID: "b", N: 2, Ok: false\}\}/)
    })

    function expectUnseedableItems(
      adapter: GoTemplateAdapter,
      ir: ComponentIR,
      reason = "Cannot seed static signal 'items'",
    ): void {
      const types = adapter.generate(ir).types
      expect(types).toMatch(/\tItems /)
      expect(types).not.toContain('Items:')
      expect(ir.errors).toContainEqual(expect.objectContaining({
        code: 'BF101',
        severity: 'error',
        message: expect.stringContaining(reason),
        loc: ir.metadata.signals.find(signal => signal.getter === 'items')?.loc,
      }))
    }

    test('reports an untyped object array with inconsistent shapes (#1680)', () => {
      // Elements must share one shape to synthesise a struct. A key missing
      // from some elements (or a type that disagrees across elements) can't map
      // to a single struct. The constructor reports the unseedable value.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function List() {
  const [items] = createSignal([{ id: "a" }, { id: "b", extra: 1 }])
  return <ul>{items().map((t) => <li key={t.id}>{t.id}</li>)}</ul>
}
`)
      expectUnseedableItems(adapter, ir)
    })

    test('reports an untyped object array with a null value (#1680)', () => {
      // A `null` value has no scalar Go type to infer, so the shape can't
      // be synthesised.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function List() {
  const [items] = createSignal([{ id: "a", meta: null }])
  return <ul>{items().map((t) => <li key={t.id}>{t.id}</li>)}</ul>
}
`)
      expectUnseedableItems(adapter, ir)
    })

    test('types a nested object field as a struct of its own and bakes it (#3795)', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function List() {
  const [items] = createSignal([{ id: "a", meta: { n: 1 } }, { id: "b", meta: { n: 2 } }])
  return <ul>{items().map((t) => <li key={t.id}>{t.meta.n}</li>)}</ul>
}
`)
      const types = adapter.generate(ir).types!
      expect(types).toContain('type ListItemsItemMeta struct')
      expect(types).toContain('Meta ListItemsItemMeta')
      expect(types).toContain('Items: []ListItemsItem{ListItemsItem{ID: "a", Meta: ListItemsItemMeta{N: 1}}, ListItemsItem{ID: "b", Meta: ListItemsItemMeta{N: 2}}},')
    })

    test('gives a non-identifier key a field read by its JSON tag (#3795)', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function List() {
  const [items] = createSignal([{ 'a.b': 1, '*': 3 }])
  return <ul>{items().map((t) => <li key={t['*']}>{t['a.b']}</li>)}</ul>
}
`)
      const types = adapter.generate(ir).types!
      expect(types).toContain('AB float64 `json:"a.b"`')
      expect(types).toContain('Field float64 `json:"*"`')
      expect(types).toContain('Items: []ListItemsItem{ListItemsItem{AB: 1, Field: 3}},')
    })

    test.each([
      { label: 'two keys spelled as one Go field', row: `{ a: 1, A: 2 }`, reason: "both map to the Go struct field 'A'" },
      { label: 'two non-identifier keys spelled as one Go field', row: `{ 'a.b': 1, 'a-b': 2 }`, reason: "both map to the Go struct field 'AB'" },
      { label: 'a key the JSON tag cannot carry', row: `{ 'a"b': 1 }` },
      { label: 'a non-identifier key the JSON tag would lower', row: `{ 'A.b': 1 }` },
      { label: 'the key that hides a field', row: `{ '-': 1 }` },
      { label: 'a JS identifier that is no Go identifier', row: `{ $id: 1 }` },
      { label: 'a non-ASCII key', row: `{ 'é.b': 1 }` },
      { label: 'an empty key', row: `{ '': 1 }` },
      { label: 'a nested array beside a nested object of one struct name', row: `{ x: [{ n: 1 }], xItem: { n: 1 } }` },
    ])('reports rows with $label (#3795)', ({ row, reason }) => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function List() {
  const [items] = createSignal([${row}])
  return <ul>{items().map(() => <li>x</li>)}</ul>
}
`)
      expectUnseedableItems(adapter, ir, reason)
    })

    test('types a nested scalar-array field and bakes it', () => {
      // `tags` is an array of scalars: the field takes the slice type a
      // declared `string[]` takes, and an empty array in another row agrees.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function List() {
  const [items] = createSignal([{ id: "a", tags: ["x"] }, { id: "b", tags: [] }])
  return <ul>{items().map((t) => <li key={t.id}>{t.id}</li>)}</ul>
}
`)
      const types = adapter.generate(ir).types!
      expect(types).toContain('Tags []string')
      expect(types).toContain('Items: []ListItemsItem{ListItemsItem{ID: "a", Tags: []string{"x"}}, ListItemsItem{ID: "b", Tags: []string{}}},')
    })

    // #2800: a nested array-of-objects field (`children: [{...}]`) recurses
    // into its own synthesized struct instead of aborting the whole
    // signal's synthesis.
    test('synthesises a nested struct for a nested array-of-objects field and bakes it (#2800)', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function NestedRefConst() {
  const [items] = createSignal([
    { id: 1, label: 'Alpha', children: [{ id: 10, label: 'Alpha-child' }] },
    { id: 2, label: 'Beta', children: [{ id: 20, label: 'Beta-child' }] },
  ])
  return <ul>{items().map((row) => <li key={row.id}>{row.label}</li>)}</ul>
}
`)
      const types = adapter.generate(ir).types!
      expect(types).toContain('type NestedRefConstItemsItemChildrenItem struct')
      expect(types).toContain('Children []NestedRefConstItemsItemChildrenItem')
      expect(types).not.toContain('Items: nil,')
      expect(types).toContain(
        'Items: []NestedRefConstItemsItem{NestedRefConstItemsItem{ID: 1, Label: "Alpha", Children: []NestedRefConstItemsItemChildrenItem{NestedRefConstItemsItemChildrenItem{ID: 10, Label: "Alpha-child"}}}, NestedRefConstItemsItem{ID: 2, Label: "Beta", Children: []NestedRefConstItemsItemChildrenItem{NestedRefConstItemsItemChildrenItem{ID: 20, Label: "Beta-child"}}}}',
      )
    })

    test('recurses to arbitrary depth, typing a numeric field at the innermost level (#2800)', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Depth3() {
  const [items] = createSignal([
    { id: 1, kids: [{ id: 10, grand: [{ id: 100, n: 1 }, { id: 101, n: 2.5 }] }] },
  ])
  return <ul>{items().map((row) => <li key={row.id}>{row.id}</li>)}</ul>
}
`)
      const types = adapter.generate(ir).types!
      expect(types).toContain('type Depth3ItemsItemKidsItemGrandItem struct')
      expect(types).toMatch(/type Depth3ItemsItemKidsItemGrandItem struct \{\n\tID float64[\s\S]*\tN float64/)
      expect(types).toContain('Kids []Depth3ItemsItemKidsItem')
      expect(types).toContain('Grand []Depth3ItemsItemKidsItemGrandItem')
      expect(types).not.toContain('Items: nil,')
    })

    test('reports an unseedable array when a nested struct name collides with a user type (#2800)', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

type ListItemsItemChildrenItem = { id: string }
export function List() {
  const [items] = createSignal([{ id: 1, children: [{ id: 2 }] }])
  return <ul>{items().map((row) => <li key={row.id}>{row.id}</li>)}</ul>
}
`)
      expectUnseedableItems(adapter, ir)
    })

    test('reports an unseedable array when a key is a nested array in some rows and scalar in others (#2800)', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function List() {
  const [items] = createSignal([
    { id: 1, children: [{ id: 2 }] },
    { id: 3, children: 'not-an-array' },
  ])
  return <ul>{items().map((row) => <li key={row.id}>{row.id}</li>)}</ul>
}
`)
      expectUnseedableItems(adapter, ir)
    })

    test('types number keys float64 whatever their literals and keeps negatives (#1680)', () => {
      // A `number` key is a `float64`, whether its literals are integers
      // (`y`) or not (`x`). Negative numeric literals keep their sign in the
      // baked value.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function List() {
  const [pts] = createSignal([{ x: 1, y: -2 }, { x: 2.5, y: -3 }])
  return <ul>{pts().map((p) => <li key={p.x}>{p.x}</li>)}</ul>
}
`)
      const types = adapter.generate(ir).types!
      // x mixes 1 and 2.5, y holds integers: both are float64.
      expect(types).toMatch(/X float64[\s\S]*Y float64/)
      expect(types).toContain('{X: 1, Y: -2}')
      expect(types).toContain('{X: bf.Number("2.5"), Y: -3}')
    })

    test('reports an unseedable array when the synthesised name collides with a user type (#1680)', () => {
      // The struct name is `<Component><Signal>Item`. If the user already
      // declares that exact type, synthesis bails rather than shadowing it.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

type ListItemsItem = { id: string }
export function List() {
  const [items] = createSignal([{ id: "a" }])
  return <ul>{items().map((t) => <li key={t.id}>{t.id}</li>)}</ul>
}
`)
      expectUnseedableItems(adapter, ir)
    })

    test('synthesises a distinct struct per untyped object-array signal (#1680)', () => {
      // Two untyped signals get component+getter-prefixed names, so their
      // synthesised structs and fields don't collide.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function List() {
  const [rows] = createSignal([{ id: "a" }])
  const [cols] = createSignal([{ label: "x" }])
  return <ul>{rows().map((r) => <li key={r.id}>{r.id}</li>)}{cols().map((c) => <li key={c.label}>{c.label}</li>)}</ul>
}
`)
      const types = adapter.generate(ir).types!
      expect(types).toContain('type ListRowsItem struct {')
      expect(types).toContain('type ListColsItem struct {')
      expect(types).toMatch(/Rows \[\]ListRowsItem/)
      expect(types).toMatch(/Cols \[\]ListColsItem/)
      expect(types).toContain('Rows: []ListRowsItem{ListRowsItem{ID: "a"}}')
      expect(types).toContain('Cols: []ListColsItem{ListColsItem{Label: "x"}}')
    })

    test('evaluates an array seed a zero-argument helper call returns (#1672, #3721)', () => {
      // A signal seeded by a call of a function that takes no parameters and
      // returns one expression reads that expression (the SSR seed plan
      // inlines it), so the constructor evaluates it instead of baking nil:
      // `build()` returning `['a']` would otherwise render no rows.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

function build(): string[] { return [] }
export function Dyn() {
  const [items] = createSignal(build())
  return <ul>{items().map((t) => <li key={t}>{t}</li>)}</ul>
}
`)
      const types = adapter.generate(ir).types!
      expect(types).toContain('Items: bf.EvalExpr(')
    })

    test('bakes a non-Go-identifier object key via a sanitized struct field (#1675 review, revised #2087)', () => {
      // A quoted key like "data-id" used to capitalise to `Data-id` (not a
      // valid Go struct field identifier), so the struct field was dropped
      // entirely and the whole array baked to nil rather than emit invalid
      // Go — silently losing the data. #2087 Phase B's `goFieldNameForKey`
      // (packages/adapter-go-template/src/adapter/lib/go-naming.ts) instead
      // PascalCases each segment split on the hyphen (`data-id` → `DataID`,
      // matching the `id` whole-word initialism), giving the field a real
      // Go name — needed so the destructure-rest residual lowering
      // (`rest-destructure-object-spread-in-map`, #2087) has something to
      // read a non-identifier sibling key back from. The array now bakes for
      // real instead of deferring to nil.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

type Row = { "data-id": string }
export function Rows() {
  const [rows] = createSignal<Row[]>([{ "data-id": "a" }])
  return <ul>{rows().map((r) => <li key={r["data-id"]}>{r["data-id"]}</li>)}</ul>
}
`)
      const types = adapter.generate(ir).types!
      expect(types).toContain('DataID string `json:"data-id"`')
      expect(types).toContain('Rows: []Row{Row{DataID: "a"}},')
    })

    test('bakes a non-Go-identifier key inside a nested INLINE object via the sanitizer-named synthesized struct (#2089 review, superseded by #2674)', () => {
      // A nested inline-object property (`meta: { 'data-x': string }`) used
      // to have no named Go struct and lower to `map[string]interface{}`,
      // baked as a Go map literal with a `goFieldNameForKey`-sanitized key
      // (`"DataX"`, not the invalid-accessor `"Data-x"` — #2089). #2674's
      // struct-synthesis pre-pass now gives it a real struct (`RowMeta`)
      // instead — the FIELD name still comes from the same sanitizer
      // (`goFieldNameForKey`), so the accessor (`.Meta.DataX`) and the json
      // tag (the ORIGINAL unsanitized source key, `"data-x"` — the struct
      // field's json tag, not the map-baking convention's capitalized key)
      // both still resolve correctly; only the container changed from a map
      // to a struct.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

type Row = { id: string; meta: { "data-x": string } }
export function Rows() {
  const [rows] = createSignal<Row[]>([{ id: "r1", meta: { "data-x": "v" } }])
  return <ul>{rows().map(({ id, meta }) => <li key={id}>{meta["data-x"]}</li>)}</ul>
}
`)
      const types = adapter.generate(ir).types!
      expect(types).toContain('type RowMeta struct {')
      expect(types).toContain('DataX string `json:"data-x"`')
      expect(types).not.toContain('"Data-x"')
      expect(types).toContain('Row{ID: "r1", Meta: RowMeta{DataX: "v"}}')
      // `Meta` resolved to the real synthesized struct, not the
      // `map[string]interface{}` fallback — scoped to the field itself
      // since `BfCallerProps map[string]interface{}` (#2684) legitimately
      // appears elsewhere in every generated Props struct now.
      expect(types).not.toMatch(/Meta map\[string\]interface\{\}/)
    })

    test('snake_case keys keep their underscore in the generated field name (#2089 review)', () => {
      // Underscores are VALID Go identifier characters, and `Foo_bar` is the
      // field name this adapter has always generated for a snake_case key —
      // `goFieldNameForKey` must NOT split on `_` (that would rename the
      // generated field to `FooBar`, silently diverging from the `.Foo_bar`
      // dot access the member emitter produces AND breaking consumers'
      // hand-written constructors against previously generated types).
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

type Row = { foo_bar: string }
export function Rows() {
  const [rows] = createSignal<Row[]>([{ foo_bar: "a" }])
  return <ul>{rows().map((r) => <li key={r.foo_bar}>{r.foo_bar}</li>)}</ul>
}
`)
      const out = adapter.generate(ir)
      expect(out.types!).toContain('Foo_bar string `json:"foo_bar"`')
      expect(out.template).toContain('.Foo_bar')
    })

    test('seeds a whitespace-padded empty array as a typed empty slice (#1675 review)', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Empty() {
  const [items] = createSignal<string[]>([ ])
  return <ul>{items().map((t) => <li key={t}>{t}</li>)}</ul>
}
`)
      const types = adapter.generate(ir).types!
      expect(types).toContain('Items: []string{},')
      expect(types).not.toContain('Items: nil,')
    })

    test('bakes generic Array<T> / ReadonlyArray<T> initial values like T[] (#1675 review)', () => {
      // `createSignal<Array<T>>` reaches the analyzer as a generic type
      // reference, not a `T[]` array node. The analyzer normalises both to the
      // same array TypeInfo, so baking treats them identically — element typing
      // (and struct-element baking) is preserved rather than degrading to nil.
      const adapter = new GoTemplateAdapter()
      const scalarIr = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Tags() {
  const [tags] = createSignal<Array<string>>(["x", "y"])
  return <ul>{tags().map((t) => <li key={t}>{t}</li>)}</ul>
}
`)
      expect(adapter.generate(scalarIr).types!).toContain('Tags: []string{"x", "y"},')

      const structIr = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

type Item = { id: string }
export function List() {
  const [items] = createSignal<ReadonlyArray<Item>>([{ id: "a" }])
  return <ul>{items().map((t) => <li key={t.id}>{t.id}</li>)}</ul>
}
`)
      expect(adapter.generate(structIr).types!).toContain('Items: []Item{Item{ID: "a"}},')
    })
  })

  describe('conditional inline-object spread (textarea aria-describedby)', () => {
    // `{...(cond ? { 'aria-describedby': cond } : {})}` lowers to an
    // IIFE-of-maps in `NewXxxProps` so the falsy branch OMITS the key
    // (SpreadAttrs does not filter empty strings). The fixture only
    // exercises the falsy branch; this pins the TRUTHY branch.
    test('lowers to a conditional map IIFE and keeps the {{bf_spread_attrs}} template', () => {
      const source = `
function Box({ describedBy }: { describedBy?: string }) {
  return <div {...(describedBy ? { 'aria-describedby': describedBy } : {})} />
}
`
      const { template, types } = compileAndGenerate(source)
      // Template emission is unchanged from the proven {...props} path.
      expect(template).toContain('{{bf_spread_attrs .Spread_0}}')
      // The bag value is a conditional map built in NewBoxProps. The
      // optional prop resolves to a concrete `string` (#2259) — it is
      // consumed only inside the spread condition, not as a bare attr, so
      // no nillable flip — and the field-typed condition is a faithful
      // `!= ""` truthiness test rather than reflection: JS string
      // truthiness IS non-emptiness, and an absent prop zeroes to `""`.
      expect(types).toContain('Spread_0: func() map[string]any {')
      expect(types).toContain('if in.DescribedBy != "" {')
      expect(types).toContain('return map[string]any{"aria-describedby": in.DescribedBy}')
      expect(types).toContain('return map[string]any{}')
    })

    test('resolves the object value reference and key for a second prop', () => {
      const source = `
function Box({ label }: { label: string }) {
  return <div {...(label ? { 'data-label': label } : {})} />
}
`
      const { types } = compileAndGenerate(source)
      // The condition prop and the value reference resolve to `in.<Field>`,
      // the static key is preserved. `label` is a required primitive, so the
      // analyzer resolves it to `string` (issue #2150) and the field-typed
      // condition is a faithful `!= ""` truthiness test rather than reflection.
      expect(types).toContain('if in.Label != "" {')
      expect(types).toContain('return map[string]any{"data-label": in.Label}')
    })

    test('refuses a non-identifier condition with BF101 (out-of-shape fallback)', () => {
      const adapter = new GoTemplateAdapter()
      const source = `
function Box({ a, b }: { a?: string; b?: string }) {
  return <div {...(a === b ? { 'data-x': a } : {})} />
}
`
      const ir = compileToIR(source, adapter)
      adapter.generate(ir)
      const errs = (adapter as unknown as { errors: { code: string }[] }).errors
      expect(errs.some(e => e.code === 'BF101')).toBe(true)
    })
  })

  describe('local-const conditional-spread resolution (#checkbox icon)', () => {
    // A FUNCTION-scope const holding a `cond ? {…} : {}` ternary, then
    // spread as a bare identifier (`{...sizeAttrs}`), resolves through the
    // same conditional-spread lowering as the inline form. CheckIcon's
    // `const sizeAttrs = size ? {…} : {}` is exactly this shape.
    test('resolves a bare-identifier spread of a function-scope conditional const', () => {
      const source = `
function Box({ flag }: { flag?: boolean }) {
  const attrs = flag ? { 'data-on': 'yes' } : {}
  return <div {...attrs} />
}
`
      const { template, types } = compileAndGenerate(source)
      expect(template).toContain('{{bf_spread_attrs .Spread_0}}')
      expect(types).toContain('Spread_0: func() map[string]any {')
      expect(types).toContain('return map[string]any{"data-on": "yes"}')
      expect(types).toContain('return map[string]any{}')
    })

    // A const that resolves to another bare identifier must NOT be
    // forwarded (loop guard) — it falls through to BF101 like any other
    // unsupported spread identifier.
    test('does not forward a const that aliases another identifier (loop guard)', () => {
      const adapter = new GoTemplateAdapter()
      const source = `
function Box({ other }: { other?: object }) {
  const attrs = other
  return <div {...attrs} />
}
`
      const ir = compileToIR(source, adapter)
      adapter.generate(ir)
      const errs = (adapter as unknown as { errors: { code: string }[] }).errors
      expect(errs.some(e => e.code === 'BF101')).toBe(true)
    })
  })

  describe('Record<staticKeys,scalar>[propKey] spread value (#checkbox icon)', () => {
    // `const sizeMap: Record<IconSize, number> = { sm: 16, ... }` indexed
    // by a prop inside a conditional-spread object value lowers to an
    // inline indexed Go map keyed via `fmt.Sprint(in.<Field>)`. This is
    // CheckIcon's `{ width: sizeMap[size], height: sizeMap[size] }` shape.
    test('lowers an indexed module-const map to an inline fmt.Sprint-keyed map and adds the fmt import', () => {
      const source = `
const sizeMap: Record<string, number> = { sm: 16, md: 20, lg: 24, xl: 32 }
function Box({ size }: { size?: string }) {
  const attrs = size ? { width: sizeMap[size] } : {}
  return <div {...attrs} />
}
`
      const { types } = compileAndGenerate(source)
      expect(types).toContain(
        'map[string]any{"sm": 16, "md": 20, "lg": 24, "xl": 32}[fmt.Sprint(in.Size)]',
      )
      // The `"fmt"` import is emitted only when this lowering fires.
      expect(types).toContain('\t"fmt"')
    })

    test('lowers string-valued record maps too', () => {
      const source = `
const labelMap: Record<string, string> = { a: 'Alpha', b: 'Beta' }
function Box({ k }: { k?: string }) {
  const attrs = k ? { 'data-label': labelMap[k] } : {}
  return <div {...attrs} />
}
`
      const { types } = compileAndGenerate(source)
      expect(types).toContain('map[string]any{"a": "Alpha", "b": "Beta"}[fmt.Sprint(in.K)]')
    })

    // A non-scalar record value (object / array / call) is out of shape:
    // the spread object value can't lower, so the whole spread falls back
    // to BF101 rather than emitting an invalid map.
    test('refuses a non-scalar record value with BF101 (out-of-shape fallback)', () => {
      const adapter = new GoTemplateAdapter()
      const source = `
const sizeMap: Record<string, object> = { sm: { w: 1 } }
function Box({ size }: { size?: string }) {
  const attrs = size ? { width: sizeMap[size] } : {}
  return <div {...attrs} />
}
`
      const ir = compileToIR(source, adapter)
      adapter.generate(ir)
      const errs = (adapter as unknown as { errors: { code: string }[] }).errors
      expect(errs.some(e => e.code === 'BF101')).toBe(true)
    })
  })

  describe('props-object inherited-attribute enumeration (#checkbox)', () => {
    // A SolidJS props-object component (`function C(props: P)`) that reads
    // inherited attributes (`props.className` in a memo, `props.id` /
    // `props.disabled` on the root) must expose Input/Props fields for them,
    // even though `propsParams` only enumerates `P`'s own members. Without
    // this the caller's `className: ''` has no field — `unknown field
    // ClassName in struct literal of type CInput`.
    test('reads of props.className / props.id / props.disabled become Input fields', () => {
      const adapter = new GoTemplateAdapter()
      const source = `
"use client"
import { createMemo } from "@barefootjs/client"
interface P { tone?: string }
export function Widget(props: P) {
  const classes = createMemo(() => \`base \${props.className ?? ''}\`)
  return <button id={props.id} disabled={props.disabled ?? false} class={classes()}>x</button>
}
`
      const ir = compileToIR(source, adapter)
      const types = adapter.generateTypes(ir)!
      // Every optional prop, inherited ones included, is a `bf.Opt` Input
      // field the constructor reads as its JS value (`interface{}`).
      expect(types).toContain('ClassName bf.Opt[string]')
      expect(types).toContain('ID bf.Opt[any]')
      expect(types).toContain('Disabled bf.Opt[bool]')
      expect(types).toContain('ClassName: input.ClassName.V(),')
    })

    // The className memo's SSR initial value must inline module string consts
    // (incl. `[...].join(' ')`) and resolve `props.className ?? ''` to the
    // ClassName field — not render the historical `0` placeholder.
    test('template-literal className memo inlines consts + props.className field', () => {
      const adapter = new GoTemplateAdapter()
      const source = `
"use client"
import { createMemo } from "@barefootjs/client"
const base = 'a b'
const states = ['c', 'd'].join(' ')
interface P { tone?: string }
export function Widget(props: P) {
  const classes = createMemo(() => \`\${base} \${states} \${props.className ?? ''} tail\`)
  return <button class={classes()}>x</button>
}
`
      const types = adapter.generateTypes(compileToIR(source, adapter))!
      expect(types).toContain('Classes: "a b" + " " + "c d" + " " + bf.ToString(bf.Nullish(in.ClassName, "")) + " tail"')
    })

    // A signal seeded from a bare identifier referencing a module-level
    // const (`const PAYLOAD = '...'; createSignal(PAYLOAD)`) used to bake
    // to `nil` — the analyzer types it `unknown` since it never chases an
    // identifier to its declaration, so none of convertInitialValue's typed
    // branches saw it (#2794). Now resolved via the same
    // resolveModuleStringConst/resolveModuleConstAsGo the adapter
    // already used for live template expressions (template-interp.ts).
    test('signal seeded from a module-level const bakes its literal value, not nil', () => {
      const adapter = new GoTemplateAdapter()
      const source = `
"use client"
import { createSignal } from "@barefootjs/client"
const PAYLOAD = 'hello'
const WIDTH = 8
export function Demo() {
  const [value] = createSignal(PAYLOAD)
  const [width] = createSignal(WIDTH)
  return <textarea value={value()} data-w={width()} />
}
`
      const types = adapter.generateTypes(compileToIR(source, adapter))!
      expect(types).toContain('Value: "hello"')
      expect(types).toContain('Width: 8')
    })

    // Same family, boolean shape (#2815 — filed and fixed in the same PR
    // as #2794 above, since it's the identical resolver-not-wired gap on
    // a third literal kind rather than a new mechanism).
    test('signal seeded from a module-level boolean const bakes true/false, not nil', () => {
      const adapter = new GoTemplateAdapter()
      const source = `
"use client"
import { createSignal } from "@barefootjs/client"
const OPEN = true
export function Demo() {
  const [open] = createSignal(OPEN)
  return <div>{open() ? 'y' : 'n'}</div>
}
`
      const types = adapter.generateTypes(compileToIR(source, adapter))!
      expect(types).toContain('Open: true')
    })

    // #2700: a `derived` signal (non-empty free set, e.g. `{ ...base, done }`)
    // whose object literal the constructor-time baker can't reproduce
    // (identifier/member/call operands defer) used to silently keep the Go
    // zero value for every field the SSR template reads. Loud-ified instead
    // of taught a live-expression lowering — Go has none — since the
    // template's `.Merged.ID` / `.Merged.Done` reads would otherwise see a
    // wrong value with no diagnostic at all.
    test('signal object-literal spreading a live prop refuses with BF101 when the template reads it (#2700)', () => {
      const adapter = new GoTemplateAdapter()
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"
type Item = { id: string; done: boolean }
export function Widget({ base }: { base: Item }) {
  const [merged] = createSignal({ ...base, done: true })
  return (
    <div>
      <span>{merged().id}</span>
      <span>{merged().done ? 'yes' : 'no'}</span>
    </div>
  )
}
`, adapter)
      const bf101 = adapter.errors.filter(e => e.code === 'BF101')
      expect(bf101.length).toBe(1)
      expect(bf101[0].message).toContain("Signal 'merged'")
      expect(bf101[0].message).toContain('base')
      expect(bf101[0].suggestion?.escape).toEqual([{ kind: 'client-directive' }])
      expect(result.template).toBeTruthy()
    })

    // Same refusal for an EXPLICITLY typed object signal (`createSignal<Item>`)
    // — the typed `interface` branch (`value-lowering.ts`) also defers to a
    // struct zero value (`Item{}`) for the identical reason.
    test('typed object signal spreading a live prop also refuses with BF101 (#2700)', () => {
      const adapter = new GoTemplateAdapter()
      compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"
type Item = { id: string; done: boolean }
export function Widget({ base }: { base: Item }) {
  const [merged] = createSignal<Item>({ id: base.id, done: true })
  return <span>{merged().id}</span>
}
`, adapter)
      expect(adapter.errors.some(e => e.code === 'BF101')).toBe(true)
    })

    // No memo-side counterpart: the analyzer deliberately never sets
    // `MemoInfo.parsed` to an `object-literal` for an object-returning memo
    // body (`analyzer.ts`, "isn't lowered from the parsed tree yet") — a
    // pre-existing, unrelated exclusion — so this refusal has no structural
    // handle to reach a memo without re-parsing `computation` as text,
    // which the repo's own convention rules out. #2700's own reproduction
    // and fixture are signal-only.

    // The `/* @client */` escape: wrapping every SSR read defers evaluation
    // to the client, so the template never reaches `rootFieldRef` for this
    // signal — no refusal, even though the constructor still bakes `nil`.
    test('/* @client */ on every read suppresses the #2700 refusal', () => {
      const adapter = new GoTemplateAdapter()
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"
type Item = { id: string; done: boolean }
export function Widget({ base }: { base: Item }) {
  const [merged] = createSignal({ ...base, done: true })
  return (
    <div>
      <span>{/* @client */ merged().id}</span>
      <span>{/* @client */ merged().done ? 'yes' : 'no'}</span>
    </div>
  )
}
`, adapter)
      expect(adapter.errors.filter(e => e.code === 'BF101')).toEqual([])
      expect(result.types).toContain('Merged: nil,')
    })

    test('a signal only spread into attrs has one refusal at its declaration', () => {
      const adapter = new GoTemplateAdapter()
      compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"
type Item = { id: string; done: boolean }
export function Widget({ base }: { base: Item }) {
  const [merged] = createSignal({ ...base, done: true })
  return <div {...merged()} />
}
`, adapter)
      const bf101 = adapter.errors.filter(e => e.code === 'BF101')
      expect(bf101.length).toBe(1)
      expect(bf101[0].message).toContain("Signal 'merged' is seeded")
      expect(bf101[0].loc.start.line).toBe(5)
    })

    test('a signal reachable only through a .filter() predicate still refuses with BF101 (#2700, #2818 pullfrog review)', () => {
      const adapter = new GoTemplateAdapter()
      compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"
type Item = { id: string; done: boolean }
export function Widget({ base, items }: { base: Item; items: Item[] }) {
  const [merged] = createSignal({ ...base, done: true })
  return (
    <ul>
      {items().filter(i => i.id === merged().id).map(i => <li key={i.id}>{i.id}</li>)}
    </ul>
  )
}
`, adapter)
      const bf101 = adapter.errors.filter(e => e.code === 'BF101')
      expect(bf101.length).toBe(1)
      expect(bf101[0].message).toContain("Signal 'merged'")
    })

    // A destructured prop sharing the module const's name must still win
    // (shadowing) — the const resolver is checked AFTER the prop lookup.
    test('a destructured prop shadows a same-named module const', () => {
      const adapter = new GoTemplateAdapter()
      const source = `
"use client"
import { createSignal } from "@barefootjs/client"
const PAYLOAD = 'const-value'
interface P { PAYLOAD?: string }
export function Demo({ PAYLOAD }: P) {
  const [value] = createSignal(PAYLOAD)
  return <textarea value={value()} />
}
`
      const types = adapter.generateTypes(compileToIR(source, adapter))!
      expect(types).not.toContain('Value: "const-value"')
      // Positive pin (pullfrog review, #2816): the absence check above
      // would pass just as well if the value fell through to `nil`
      // instead of resolving to the prop — assert the actual expected
      // shadowing output too, matching the `Value: in.Value,` convention
      // used elsewhere in this file.
      expect(types).toContain('Value: in.PAYLOAD,')
    })

    // A boolean ternary memo (`isChecked = ctrl() ? c() : i()`) types its
    // SSR field as `bool` (not `int`), so `aria-checked={isChecked()}`
    // matches Hono's `aria-checked="false"` shape. Since #2260, `checked`'s
    // presence is expressible (nillable `interface{}`), so the constructor
    // bakes a runtime presence check + type-asserted read instead of the
    // pre-#2260 unconditional `false` — see the `Controlled/derived
    // boolean props honour a caller-supplied true` describe block below for
    // the caller-supplied-`true` case this unlocks.
    test('boolean ternary memo types as bool, resolves controlled presence at SSR', () => {
      const adapter = new GoTemplateAdapter()
      const source = `
"use client"
import { createSignal, createMemo } from "@barefootjs/client"
export function Toggle(props: { checked?: boolean; defaultChecked?: boolean }) {
  const [internal] = createSignal(props.defaultChecked ?? false)
  const [controlled] = createSignal<boolean | undefined>(props.checked)
  const isControlled = createMemo(() => props.checked !== undefined)
  const isChecked = createMemo(() => isControlled() ? controlled() : internal())
  return <button aria-checked={isChecked()}>x</button>
}
`
      const types = adapter.generateTypes(compileToIR(source, adapter))!
      expect(types).toContain('IsChecked bool')
      expect(types).toContain(
        'IsChecked: func() bool { if !(bf.IsUndefined(in.Checked)) { return func() bool { if v, ok := in.Checked.(bool); ok { return v }; return false }() }; return defaultChecked }(),',
      )
    })
  })

  describe('cross-component child rest-bag routing (#checkbox)', () => {
    // A parent rendering a child with a non-param attribute whose name isn't a
    // valid Go identifier (`<CheckIcon data-slot="..."/>`) must route it into
    // the child's rest bag (`Props: map[string]any{...}`), not a hyphenated
    // top-level field (`Data-slot:`), when the child has a `...props` rest
    // spread. Requires the child's shape registered first.
    test('routes a hyphenated non-param child attr into the child rest bag', () => {
      const adapter = new GoTemplateAdapter()
      const childSource = `
"use client"
export function Leaf({ size, ...props }: { size?: string }) {
  return <span {...props}>{size}</span>
}
`
      const childIr = compileToIR(childSource, adapter)
      adapter.registerChildComponentShape(childIr)
      const parentSource = `
"use client"
import { Leaf } from './leaf'
export function Host() {
  return <div><Leaf data-slot="indicator" size="sm" /></div>
}
`
      const types = adapter.generateTypes(compileToIR(parentSource, adapter))!
      // Non-param hyphenated attr lands in the rest bag, not a Data-slot field.
      expect(types).not.toContain('Data-slot:')
      expect(types).toContain('Props: map[string]any{"data-slot": "indicator"}')
      // A declared param (`size`) still binds as a top-level field.
      expect(types).toContain('Size: bf.Coerce(LeafInput{}.Size, "sm")')
    })
  })

  describe('#3060 ternary-with-undefined-alternate rest-bag prop', () => {
    // `emitChildField`'s conditional arm resolves each ternary operand through
    // `resolveDynamicPropValue` — the SAME guarded resolver a bare child-prop
    // value uses — so a bare-identifier consequent that names a LOCAL const
    // shadowing a same-named prop is left unresolved (field unbaked) instead
    // of being misresolved to the prop's `in.<Field>` (#2198's hazard, which
    // the resolver's shadow guard exists for). Requires the child's shape
    // registered (the CLI's cross-file pre-pass) so `tag` routes to its bag.
    const childSource = `
export function Tag({ variant, ...rest }: { variant?: string }) {
  return <span {...rest}>{variant}</span>
}
`
    test('a destructured prop as the consequent bakes the prop field', () => {
      const adapter = new GoTemplateAdapter()
      adapter.registerChildComponentShape(compileToIR(childSource, adapter))
      const parentSource = `
"use client"
import { createSignal } from '@barefootjs/client'
import { Tag } from './tag'
export function Host({ label }: { label: string }) {
  const [shown, setShown] = createSignal(true)
  return <div><Tag variant="a" tag={shown() ? label : undefined} /></div>
}
`
      const types = adapter.generateTypes(compileToIR(parentSource, adapter))!
      expect(types).toContain('return in.Label')
    })

    test('a local const shadowing a same-named prop is not misresolved to the prop field', () => {
      const adapter = new GoTemplateAdapter()
      adapter.registerChildComponentShape(compileToIR(childSource, adapter))
      const parentSource = `
"use client"
import { createSignal } from '@barefootjs/client'
import { Tag } from './tag'
export function Host(props: { label: string }) {
  const [shown, setShown] = createSignal(true)
  const label = props.label + '!'
  return <div><Tag variant="a" tag={shown() ? label : undefined} /></div>
}
`
      const types = adapter.generateTypes(compileToIR(parentSource, adapter))!
      // The bare `label` is the LOCAL, not the prop: the ternary arm bakes
      // nothing (the field is left on the pre-existing unbaked path) — the
      // only `in.Label` reads are the parent's own constructor seeds.
      expect(types).not.toContain('return in.Label')
      expect(types).not.toContain('func() interface{}')
    })

    // The ternary TEST lands in a Go `if`, which takes a `bool` and has no
    // truthiness: a boolean signal seed (`true`) passes through, anything
    // else — a string/number signal seed, a prop field — is coerced with
    // `bf.Truthy` (JS `Boolean(x)`), mirroring `lowerTernaryTest`. Without
    // the coercion `if "x" {` fails to compile.
    test('a boolean test operand is the Go condition as-is', () => {
      const adapter = new GoTemplateAdapter()
      adapter.registerChildComponentShape(compileToIR(childSource, adapter))
      const types = adapter.generateTypes(compileToIR(`
"use client"
import { createSignal } from '@barefootjs/client'
import { Tag } from './tag'
export function Host({ label }: { label: string }) {
  const [shown, setShown] = createSignal(true)
  return <div><Tag variant="a" tag={shown() ? label : undefined} /></div>
}
`, adapter))!
      expect(types).toContain('if true { return in.Label }')
    })

    test('a non-boolean test operand is coerced through bf.Truthy', () => {
      const adapter = new GoTemplateAdapter()
      adapter.registerChildComponentShape(compileToIR(childSource, adapter))
      const types = adapter.generateTypes(compileToIR(`
"use client"
import { createSignal } from '@barefootjs/client'
import { Tag } from './tag'
export function Host({ label }: { label: string }) {
  const [tag, setTag] = createSignal('x')
  return <div><Tag variant="a" tag={tag() ? label : undefined} /></div>
}
`, adapter))!
      expect(types).toContain('if bf.Truthy("x") { return in.Label }')
      expect(types).not.toContain('if "x" {')
    })

    test('e2e: a string-tested ternary rest-bag prop compiles and renders on go run', async () => {
      try {
        const html = await renderGoTemplateComponent({
          source: `
"use client"
import { createSignal } from '@barefootjs/client'
import { Tag } from './tag'
export function Host({ label }: { label: string }) {
  const [tag, setTag] = createSignal('x')
  return <div><Tag variant="a" tag={tag() ? label : undefined} /></div>
}
`.trimStart(),
          adapter: new GoTemplateAdapter(),
          components: { './tag': childSource.trimStart() },
          props: { label: 'hello' },
        })
        // `'x'` is truthy, so the consequent (the `label` prop) reaches the
        // child's rest bag and renders as the attribute.
        expect(html).toContain('tag="hello"')
      } catch (err) {
        if (err instanceof GoNotAvailableError) {
          console.log('Skipping #3060 string-test e2e: go command not found')
          return
        }
        throw err
      }
    })
  })

  describe('#3420 loop-row ref-callback portal element', () => {
    const source = `
"use client"
import { createPortal } from '@barefootjs/client'
type Row = { id: string; label: string }
export function Host(props: { rows: Row[]; prefix: string }) {
  const mount = (el: HTMLElement) => {
    if (el.parentNode !== document.body) createPortal(el, document.body, { ownerScope: el.closest('[bf-s]') ?? undefined })
  }
  return (
    <ul>
      {props.rows.map((r, i) => (
        <li key={r.id}><button type="button" data-index={i} title={props.prefix} ref={mount}>{r.label}</button></li>
      ))}
    </ul>
  )
}
`.trimStart()

    test('the element is collected with its row scope', () => {
      const result = compileJSX(source, 'test.tsx', { adapter: new GoTemplateAdapter() })
      const template = result.files.find(f => f.path.endsWith('.tmpl'))?.content ?? ''
      expect(template).toContain('{{$.Portals.AddElement (bf_tmpl "Host__portal_0" (bf_portal_scope $ . "i" $i))}}')
      expect(template).toContain('bf-po="{{bfScopeAttr $__bfRoot}}"')
    })

    test('renders each row element at the outlet with its item, index and root prop', async () => {
      try {
        const html = await renderGoTemplateComponent({
          source,
          adapter: new GoTemplateAdapter(),
          componentName: 'Host',
          props: { rows: [{ id: 'a', label: 'alpha' }, { id: 'b', label: 'beta' }], prefix: 'p' },
        })
        expect(html).toContain('<li data-key="a"></li><li data-key="b"></li>')
        expect(html).toContain('data-index="1" title="p" data-key="b"')
        expect(html.indexOf('<!--bf:s0-->beta')).toBeGreaterThan(html.indexOf('</ul>'))
      } catch (err) {
        if (err instanceof GoNotAvailableError) {
          console.log('Skipping #3420 e2e: go command not found')
          return
        }
        throw err
      }
    })
  })

  describe('#3420 loop-row portal element contents', () => {
    const mount = `const mount = (el: HTMLElement) => {
    if (el.parentNode !== document.body) createPortal(el, document.body, { ownerScope: el.closest('[bf-s]') ?? undefined })
  }`
    const render = (source: string, props: Record<string, unknown>, components?: Record<string, string>) =>
      renderGoTemplateComponent({ source, adapter: new GoTemplateAdapter(), componentName: 'Host', props, components })

    test('a literal dollar in text or a string stays verbatim', async () => {
      const source = `
"use client"
import { createPortal } from '@barefootjs/client'
export function Host(props: { rows: string[] }) {
  ${mount}
  return <ul>{props.rows.map(r => <li key={r}><button ref={mount}>$price:{r}|{r + "$"}</button></li>)}</ul>
}
`
      try {
        const html = await render(source, { rows: ['a'] })
        expect(html).toContain('$price:<!--bf:s0-->a<!--/-->|<!--bf:s1-->a$<!--/-->')
      } catch (err) {
        if (err instanceof GoNotAvailableError) return
        throw err
      }
    })

    test('a nested loop shadowing the row variable leaves a sibling read of it intact', async () => {
      const source = `
"use client"
import { createPortal } from '@barefootjs/client'
type Kid = { id: string; name: string }
type Row = { id: string; name: string; children: Kid[] }
export function Host(props: { rows: Row[] }) {
  ${mount}
  return (
    <ul>
      {props.rows.map(row => (
        <li key={row.id}>
          <button ref={mount}>
            {row.children.map(row => <i key={row.id}>{row.name}</i>)}
            {row.children.map(child => <b key={child.id}>{row.name}:{child.name}</b>)}
          </button>
        </li>
      ))}
    </ul>
  )
}
`
      try {
        const html = await render(source, { rows: [{ id: 'r', name: 'outer', children: [{ id: 'k', name: 'kid' }] }] })
        expect(html).not.toContain('bfPortalHTML')
        expect(html).not.toContain('undefined variable')
        expect(html).toContain('kid')
        expect(html).toMatch(/outer.*:.*kid/)
      } catch (err) {
        if (err instanceof GoNotAvailableError) return
        throw err
      }
    })

    test('a child component inside the portaled element renders', async () => {
      const source = `
"use client"
import { createPortal } from '@barefootjs/client'
import { Child } from './Child'
export function Host(props: { rows: string[] }) {
  ${mount}
  return <ul>{props.rows.map(r => <li key={r}><div ref={mount}><Child label={r} /></div></li>)}</ul>
}
`
      const child = `export function Child(props: { label: string }) {
  return <b>{props.label}</b>
}
`
      try {
        const html = await render(source, { rows: ['a'] }, { './Child': child })
        expect(html).not.toContain('error')
        expect(html).toMatch(/<div[^>]*bf-po="test"[^>]*><b[^>]*>.*a.*<\/b><\/div>/)
      } catch (err) {
        if (err instanceof GoNotAvailableError) return
        throw err
      }
    })
  })

  describe('#3421 object signal missing optional field', () => {
    const source = `
"use client"
import { createSignal } from '@barefootjs/client'
type User = { name?: string; age?: number }
export function Host() {
  const [blank] = createSignal<User>({})
  const [given] = createSignal<User>({ name: '', age: 0 })
  return <p data-a={blank()?.name} data-b={given()?.age}>{given().name ?? 'anon'}</p>
}
`.trimStart()

    test('a field read in a nullable position is nillable and `??` tests nil-ness', () => {
      const result = compileJSX(source, 'test.tsx', { adapter: new GoTemplateAdapter() })
      const types = result.files.filter(f => f.path.endsWith('.types')).map(f => f.content).join('\n')
      const template = result.files.find(f => f.path.endsWith('.tmpl'))?.content ?? ''
      expect(types).toContain('Name interface{} `json:"name,omitempty"`')
      expect(types).toContain('Age interface{} `json:"age,omitempty"`')
      expect(template).toContain('index (or (bf_keep_nonnil (bf_get .Given "name")) (bf_arr "anon")) 0')
    })

    test('a missing field omits the attribute, a supplied empty value keeps it', async () => {
      try {
        const html = await renderGoTemplateComponent({ source, adapter: new GoTemplateAdapter(), componentName: 'Host' })
        expect(html).not.toContain('data-a=')
        expect(html).toContain('data-b="0"')
        expect(html).not.toContain('anon')
      } catch (err) {
        if (err instanceof GoNotAvailableError) {
          console.log('Skipping #3421 e2e: go command not found')
          return
        }
        throw err
      }
    })
  })

  describe('#3422 optional-chain receiver prop', () => {
    const source = `
"use client"
type Props = { noText?: string; tail?: string }
export function Host(props: Props) {
  return <p>{props.noText?.length}|{props.tail}</p>
}
`.trimStart()

    test('the receiver prop is nillable and an absent one is dropped from the payload', () => {
      const result = compileJSX(source, 'test.tsx', { adapter: new GoTemplateAdapter() })
      const types = result.files.filter(f => f.path.endsWith('.types')).map(f => f.content).join('\n')
      expect(types).not.toContain('NoText string')
      expect(types).toMatch(/NoText\s+interface\{\}/)
      expect(types).toContain('if input.NoText.Passed() {')
    })

    test('an absent receiver renders empty, an empty string renders 0', async () => {
      try {
        const absent = await renderGoTemplateComponent({
          source,
          adapter: new GoTemplateAdapter(),
          componentName: 'Host',
          props: {},
        })
        expect(absent).toContain('<!--bf:s0--><!--/-->|')
        expect(absent).not.toContain('noText')
        const blank = await renderGoTemplateComponent({
          source,
          adapter: new GoTemplateAdapter(),
          componentName: 'Host',
          props: { noText: '' },
        })
        expect(blank).toContain('<!--bf:s0-->0<!--/-->|')
      } catch (err) {
        if (err instanceof GoNotAvailableError) {
          console.log('Skipping #3422 e2e: go command not found')
          return
        }
        throw err
      }
    })
  })

  describe('#3323 nullable signal seeded from an optional struct member', () => {
    // `Init.label` is flipped to `interface{}` because `Host` seeds a
    // nullable signal from it. `Plain`, declared first in the same file,
    // reads the same field through its own signal: both components must
    // agree on the one `Init` struct or the combined Go doesn't compile.
    const source = `
"use client"
import { createSignal } from '@barefootjs/client'
type Init = { label?: string }
function Plain({ initial }: { initial: Init }) {
  const [l] = createSignal<string>(initial.label!)
  return <span>{l()}</span>
}
export function Host({ initial }: { initial: Init }) {
  const [a] = createSignal<string | undefined>(initial.label)
  return <div title={a()}><Plain initial={initial} /></div>
}
`.trimStart()

    test('every component of the file emits the same flipped struct field', () => {
      const result = compileJSX(source, 'test.tsx', { adapter: new GoTemplateAdapter() })
      const types = result.files.filter(f => f.path.endsWith('.types')).map(f => f.content).join('\n')
      // One `Init` shape for both components, and `Plain`'s non-nullable
      // seed follows the field's type so `in.Initial.Label` stays assignable.
      expect(types).not.toContain('Label string')
      expect(types).toContain('Label interface{} `json:"label,omitempty"`')
      expect(types).toContain('L interface{} `json:"-"`')
    })

    test('a shared named type keeps one struct shape across components', async () => {
      try {
        const absent = await renderGoTemplateComponent({
          source,
          adapter: new GoTemplateAdapter(),
          componentName: 'Host',
          props: { initial: {} },
        })
        expect(absent).not.toContain('title=')
        const given = await renderGoTemplateComponent({
          source,
          adapter: new GoTemplateAdapter(),
          componentName: 'Host',
          props: { initial: { label: '' } },
        })
        expect(given).toContain('title=""')
      } catch (err) {
        if (err instanceof GoNotAvailableError) {
          console.log('Skipping #3323 shared-type e2e: go command not found')
          return
        }
        throw err
      }
    })
  })

  describe('#3061 nullable-union signal seed', () => {
    // `createSignal<T | undefined>(lit)` / `<T | null>(lit)`: the union is
    // source-level nullability documentation, not evidence about the initial
    // value, so `convertInitialValue` unwraps it (`unwrapNullableUnion`) to
    // the primitive half for the LITERAL-BAKING decision only. The field
    // itself stays `interface{}` (the union's Go type), so a toggling
    // signal's `undefined` step keeps its `nil` zero value.
    const host = (init: string) => `
"use client"
import { createSignal } from '@barefootjs/client'
export function Host() {
  const [label, setLabel] = ${init}
  return <span title={label() as any}>{label()}</span>
}
`
    test.each([
      ['string | undefined', "createSignal<string | undefined>('one')", 'Label: "one",'],
      ['boolean | undefined', 'createSignal<boolean | undefined>(true)', 'Label: true,'],
      ['number | null', 'createSignal<number | null>(3)', 'Label: 3,'],
    ])('%s seeds the literal, not the union zero value', (_shape, init, seed) => {
      const result = compileAndGenerate(host(init))
      expect(result.types).toContain('Label interface{}')
      expect(result.types).toContain(seed)
      expect(result.types).not.toContain('Label: nil,')
    })

    test.each(['string | number', 'number | string'])('preserves the static number in a %s field', type => {
      const result = compileAndGenerate(host(`createSignal<${type}>(3)`))
      expect(result.types).toContain('Label interface{}')
      expect(result.types).toContain('Label: 3,')
      expect(result.types).not.toContain('Label: nil,')
    })
  })

  describe('#3142 signal seeded from a member of an object-typed prop', () => {
    // `createSignal(initial.label)` (destructured) / `createSignal(props.initial.label)`
    // (SolidJS-style) bakes the Input field path the member lives at
    // (`in.Initial.Label`), and the signal's own Props field takes that
    // path's Go type (`resolvePropMemberSeed`, `value/prop-member-seed.ts`).
    // A path that doesn't reach a generated struct field refuses (BF101)
    // instead of silently baking `nil`.
    const compileWidget = (source: string) => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(source, adapter)
      const result = adapter.generate(ir)
      return { types: result.types ?? '', bf101: ir.errors.filter(e => e.code === 'BF101') }
    }

    test('destructured component: bakes the Input field path, typed like the member', () => {
      const { types, bf101 } = compileWidget(`
'use client'
import { createSignal } from '@barefootjs/client'
export function Widget({ initial }: { initial: { label: string } }) {
  const [label] = createSignal(initial.label)
  return <span>{label()}</span>
}
`)
      expect(bf101).toHaveLength(0)
      expect(types).toContain('Label: in.Initial.Label,')
      expect(types).toMatch(/\tLabel string `json:"-"`/)
    })

    test('non-destructured (propsObjectName) component: bakes the same path', () => {
      const { types, bf101 } = compileWidget(`
'use client'
import { createSignal } from '@barefootjs/client'
export function Widget(props: { initial: { label: string } }) {
  const [label] = createSignal(props.initial.label)
  return <span>{label()}</span>
}
`)
      expect(bf101).toHaveLength(0)
      expect(types).toContain('Label: in.Initial.Label,')
    })

    test('a deeper member chain bakes the full path, on both prop styles', () => {
      for (const [sig, seed] of [
        ['{ initial }: { initial: { address: { city: string } } }', 'initial.address.city'],
        ['props: { initial: { address: { city: string } } }', 'props.initial.address.city'],
      ]) {
        const { types, bf101 } = compileWidget(`
'use client'
import { createSignal } from '@barefootjs/client'
export function Widget(${sig}) {
  const [city] = createSignal(${seed})
  return <span>{city()}</span>
}
`)
        expect(bf101).toHaveLength(0)
        expect(types).toContain('City: in.Initial.Address.City,')
        expect(types).toMatch(/\tCity string `json:"-"`/)
      }
    })

    test('a same-file named object type (with a named element array) bakes typed', () => {
      const { types, bf101 } = compileWidget(`
'use client'
import { createSignal } from '@barefootjs/client'
type Item = { id: string; label: string }
interface State { items: Item[]; nextId: number }
export function Widget({ initial }: { initial: State }) {
  const [items] = createSignal(initial.items)
  const [nextId] = createSignal(initial.nextId)
  return <ul data-next={nextId()}>{items().map(item => <li key={item.id}>{item.label}</li>)}</ul>
}
`)
      expect(bf101).toHaveLength(0)
      expect(types).toMatch(/\tInitial State\n/)
      expect(types).toContain('Items: in.Initial.Items,')
      expect(types).toMatch(/\tItems \[\]Item `json:"-"`/)
      expect(types).toContain('NextId: in.Initial.NextId,')
    })

    test('an optional object prop (a nillable map field) refuses — no struct field path', () => {
      const { bf101 } = compileWidget(`
'use client'
import { createSignal } from '@barefootjs/client'
type State = { label: string }
export function Widget({ initial }: { initial?: State }) {
  const [label] = createSignal(initial.label)
  return <span>{label()}</span>
}
`)
      expect(bf101).toHaveLength(1)
      expect(bf101[0].message).toContain('initial.label')
      // The field holds the prop's JS value (U8), no struct.
      expect(bf101[0].message).toContain("Go type 'interface{}'")
    })

    test('a prop typed by a non-local type refuses — no struct field path', () => {
      const { bf101 } = compileWidget(`
'use client'
import { createSignal } from '@barefootjs/client'
import type { State } from './state'
export function Widget({ initial }: { initial: State }) {
  const [label] = createSignal(initial.label)
  return <span>{label()}</span>
}
`)
      expect(bf101).toHaveLength(1)
      expect(bf101[0].message).toContain('initial.label')
    })

    test('a member of a non-object prop refuses with an accurate message', () => {
      const { bf101 } = compileWidget(`
'use client'
import { createSignal } from '@barefootjs/client'
export function Widget({ name }: { name: string }) {
  const [len] = createSignal(name.length)
  return <span>{len()}</span>
}
`)
      expect(bf101).toHaveLength(1)
      expect(bf101[0].message).toContain("name.length")
      expect(bf101[0].message).not.toContain('object-typed')
    })

    // Only a bare chain bakes to a field path. The same chain read inside a
    // larger expression used to fall through to literal baking and bake the
    // type's zero value (`Label: ""` for `initial?.label ?? 'none'`).
    test('a member chain inside a larger seed expression refuses instead of baking a zero value', () => {
      for (const [propType, seed, chain] of [
        ['initial?: State', "initial?.label ?? 'none'", 'initial.label'],
        ['initial: State', 'initial.count + 1', 'initial.count'],
        ['initial: State', '`${initial.label}!`', 'initial.label'],
      ]) {
        const { bf101 } = compileWidget(`
'use client'
import { createSignal } from '@barefootjs/client'
type State = { label: string; count: number }
export function Widget({ initial }: { ${propType} }) {
  const [value] = createSignal(${seed})
  return <span>{value()}</span>
}
`)
        expect(bf101).toHaveLength(1)
        expect(bf101[0].message).toContain(`reads '${chain}' inside a larger expression`)
      }
    })

    test('a FLAT prop member (not nested) still resolves normally, no refusal', () => {
      const { types, bf101 } = compileWidget(`
'use client'
import { createSignal } from '@barefootjs/client'
export function Widget({ label }: { label: string }) {
  const [text] = createSignal(label)
  return <span>{text()}</span>
}
`)
      expect(bf101).toHaveLength(0)
      expect(types).not.toContain('Text: nil,')
    })
  })

  describe('#2925 nested-child getter/object-literal props', () => {
    // Companion to the #2674 collision test above (`a synthesized-name
    // collision gracefully falls back...`), but for `registerChildComponentShape`'s
    // OWN copy of the struct-vs-map decision (`structTypedObjectParams` /
    // `mapTypedParamNames`, go-template-adapter.ts): a REQUIRED anonymous-
    // object child prop whose synthesized name (`planSynthPropStructs`)
    // collides with an existing local type on the CHILD falls back to the
    // map convention there too, so a parent baking an inline object literal
    // into that prop targets `map[string]interface{}`, not the colliding
    // (and wrong) named struct.
    test('a required object-typed child prop whose synthesized struct name collides bakes a map literal, not the colliding struct', () => {
      const adapter = new GoTemplateAdapter()
      // `Display`'s `value` param would deterministically synthesize
      // `DisplayValue` (#2674's `<Component><Field>` convention) — but the
      // child ALSO declares a real, unrelated `DisplayValue` type, so
      // `planSynthPropStructs` declines synthesis for `value`'s anonymous
      // type and it keeps the `map[string]interface{}` fallback.
      const childSource = `
type DisplayValue = { handle: string }
export function Display(props: { value: { v: number } }) {
  return <span>{props.value.v}</span>
}
`
      const childIr = compileToIR(childSource, adapter)
      adapter.registerChildComponentShape(childIr)
      const parentSource = `
import { Display } from './display'
export function Host() {
  return <div><Display value={{ v: 5 }} /></div>
}
`
      const types = adapter.generateTypes(compileToIR(parentSource, adapter))!
      expect(types).toContain('Value: map[string]interface{}{"v": 5}')
      expect(types).not.toMatch(/Value: DisplayValue\{/)
    })
  })

  describe('#3178 untyped object-array loop source', () => {
    function compileLoop(decl: string) {
      const adapter = new GoTemplateAdapter()
      adapter.registerChildComponentShape(compileToIR(`
export function Chip(props: { children?: any }) {
  return <span class="chip">{props.children}</span>
}
`, adapter))
      const ir = compileToIR(`
import { Chip } from './chip'
${decl}
export function Demo() {
  return <div>{opts.map(o => (<Chip key={o.id}><a href={'/x/' + o.id}>{o.label}</a></Chip>))}</div>
}
`, adapter)
      const types = adapter.generateTypes(ir) ?? ''
      adapter.generate(ir)
      return { types, bf101: ir.errors.filter(e => e.code === 'BF101') }
    }

    test('rows sharing one shape synthesize an element struct and bake the array', () => {
      const { types, bf101 } = compileLoop(`const opts = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]`)
      expect(types).toContain('type DemoOptsItem struct')
      expect(types).toContain('chipsData := ')
      expect(bf101).toHaveLength(0)
    })

    test('rows with different keys refuse with BF101 instead of rendering an empty loop', () => {
      const { bf101 } = compileLoop(`const opts = [{ id: 'a', label: 'A' }, { id: 'b' }]`)
      expect(bf101).toHaveLength(1)
      expect(bf101[0].message).toContain("Loop array `opts` is an object-literal array whose rows don't share one shape")
    })

    test('a spread row keeps the one pre-existing computed-value BF101', () => {
      const { bf101 } = compileLoop(
        `const defaults = { kind: 'x' }\nconst opts = [{ ...defaults, id: 'a', label: 'A' }, { ...defaults, id: 'b', label: 'B' }]`,
      )
      expect(bf101).toHaveLength(1)
      expect(bf101[0].message).toContain('computed value')
    })

    test('rows with a nested object field synthesize a struct for it (#3795)', () => {
      const { types, bf101 } = compileLoop(
        `const opts = [{ id: 'a', label: 'A', meta: { x: 1 } }, { id: 'b', label: 'B', meta: { x: 2 } }]`,
      )
      expect(types).toContain('type DemoOptsItemMeta struct')
      expect(types).toContain('Meta DemoOptsItemMeta')
      expect(bf101).toHaveLength(0)
    })

    test('rows with the same keys but an untypeable field name the field, not the shape', () => {
      const { bf101 } = compileLoop(
        `const opts = [{ id: 'a', label: 'A', meta: null }, { id: 'b', label: 'B', meta: null }]`,
      )
      expect(bf101).toHaveLength(1)
      expect(bf101[0].message).toContain("with a field the Go template adapter can't give one Go type across its rows")
      expect(bf101[0].suggestion?.message).toContain('the same type in every row')
    })

    test('rows with the same keys but a field whose type differs between rows get the field wording', () => {
      const { bf101 } = compileLoop(`const opts = [{ id: 'a', label: 'A' }, { id: 'b', label: 2 }]`)
      expect(bf101).toHaveLength(1)
      expect(bf101[0].message).toContain('a value whose type differs between rows')
    })

    test('rows with an empty nested array in every row get the field wording', () => {
      const { bf101 } = compileLoop(`const opts = [{ id: 'a', tags: [] }, { id: 'b', tags: [] }]`)
      expect(bf101).toHaveLength(1)
      expect(bf101[0].message).toContain('an empty nested array')
    })
  })

  describe('#3174 negated child-component prop', () => {
    const childSource = `
export function Trigger(props: { showPlaceholder?: boolean }) {
  return <button data-placeholder={props.showPlaceholder ? '' : undefined}>x</button>
}
`
    function compileParent(propValue: string) {
      const adapter = new GoTemplateAdapter()
      adapter.registerChildComponentShape(compileToIR(childSource, adapter))
      const ir = compileToIR(`
'use client'
import { createSignal } from '@barefootjs/client'
import { Trigger } from './trigger'
export function Demo() {
  const [value] = createSignal('')
  const [ready] = createSignal(true)
  return <div><Trigger showPlaceholder={${propValue}} /></div>
}
`, adapter)
      const types = adapter.generateTypes(ir) ?? ''
      adapter.generate(ir)
      return { types, bf101: ir.errors.filter(e => e.code === 'BF101') }
    }

    test('a negated getter call reaches the child through bf.Truthy', () => {
      const { types, bf101 } = compileParent('!value()')
      expect(types).toContain('ShowPlaceholder: bf.Coerce(TriggerInput{}.ShowPlaceholder, !bf.Truthy(')
      expect(bf101).toHaveLength(0)
    })

    // A compound operand inside the evaluator's surface is computed from the
    // parent's seeds (#3437); `padStart` is outside it.
    test('a negated compound operand reaches the child through the evaluator', () => {
      const { types, bf101 } = compileParent('!(value() && ready())')
      expect(types).toContain('ShowPlaceholder: bf.Coerce(TriggerInput{}.ShowPlaceholder, bf.EvalExpr(')
      expect(bf101).toHaveLength(0)
    })

    test('a negated operand the recursion cannot lower refuses with BF101', () => {
      const { types, bf101 } = compileParent('!value().padStart(2)')
      expect(types).not.toContain('ShowPlaceholder:')
      expect(bf101).toHaveLength(1)
      expect(bf101[0].message).toContain("Prop 'showPlaceholder' on <Trigger> is a negated expression")
    })
  })

  test('emits a conditional script type name through an action on every Go version', () => {
    const { template } = compileAndGenerate(`
function C({ kind }: { kind?: string }) {
  return <div><script type={kind}></script><input type={kind} /></div>
}
`)
    expect(template).toContain('{{if ne .Kind nil}}{{bf_attr_name "type"}}="{{.Kind}}"{{end}}')
    expect(template).toContain('{{if ne .Kind nil}}type="{{.Kind}}"{{end}}')
  })

  describe('nullish optional-attribute omission (textarea rows)', () => {
    // An optional, no-default prop whose Go field type resolves to
    // `interface{}` (nillable) is emitted with a `ne .X nil` guard so an
    // unset value DROPS the attribute instead of rendering `attr=""` —
    // matching Hono's nullish-attribute omission. Concrete/defaulted
    // props are never nil and stay unconditional.
    test('guards a nillable optional attr with {{if ne .X nil}}', () => {
      const source = `
function C({ rows }: { rows?: number }) {
  return <textarea rows={rows} />
}
`
      const { template } = compileAndGenerate(source)
      // A boxed number is spelled through `bf_text` (JS `String(n)`).
      expect(template).toContain('{{if ne .Rows nil}}rows="{{bf_text .Rows}}"{{end}}')
      // Must NOT emit the bare unconditional form.
      expect(template).not.toMatch(/(?<!if ne \.Rows nil}})rows="\{\{bf_text \.Rows\}\}"/)
    })

    test('guards a defaulted attr, whose explicit null omits it', () => {
      const source = `
function C({ placeholder = '' }: { placeholder?: string }) {
  return <textarea placeholder={placeholder} />
}
`
      const { template } = compileAndGenerate(source)
      // `placeholder` has a destructure default, applied to an undefined prop
      // only: an explicit `null` keeps `null` (U8), which omits the
      // attribute as Hono does, so the attribute is nil-guarded.
      expect(template).toContain('{{if ne .Placeholder nil}}placeholder="{{.Placeholder}}"{{end}}')
    })
  })

  describe('loop body outer-scope references (#1677)', () => {
    test('references an outer signal inside a loop via $ root scope, not the element', () => {
      // Inside `{{range $_, $t := .Items}}` the dot is rebound to the loop
      // element, so a reference to the outer `sel` signal must reach the root
      // data through Go template's `$` (`$.Sel`), not `.Sel` — which would
      // resolve against the element struct (no `Sel` field → <nil>).
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

type Item = { id: string }
export function L() {
  const [items] = createSignal<Item[]>([{ id: "a" }, { id: "b" }])
  const [sel] = createSignal("b")
  return <ul>{items().map((t) => sel() === t.id && <li key={t.id}>{t.id}</li>)}</ul>
}
`)
      const template = adapter.generate(ir).template
      // The loop element field stays element-scoped; the outer signal is rooted.
      expect(template).toContain('eq $.Sel .ID')
      expect(template).not.toContain('eq .Sel .ID')
    })

    test('references an outer prop inside a loop via $ root scope', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

type Item = { id: string }
export function L(props: { active: string }) {
  const [items] = createSignal<Item[]>([{ id: "a" }])
  return <ul>{items().map((t) => props.active === t.id && <li key={t.id}>{t.id}</li>)}</ul>
}
`)
      const template = adapter.generate(ir).template
      expect(template).toContain('eq $.Active .ID')
      expect(template).not.toContain('eq .Active .ID')
    })

    test('references an outer loop variable from a nested loop via its range var, not root', () => {
      // In nested `{{range}}`s the inner dot is the inner element; the outer
      // loop value is in scope as the Go range variable `$group` (declared by
      // the outer `{{range $_, $group := .Groups}}`). A reference to the outer
      // item from the inner body must use `$group.ID`, not `$.Group.ID` (root)
      // nor `.ID` (inner element).
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

type Item = { id: string }
type Group = { id: string; items: Item[] }
export function L() {
  const [groups] = createSignal<Group[]>([])
  return <ul>{groups().map((group) => <li key={group.id}>{group.items.map((item) => <span key={item.id}>{group.id}:{item.id}</span>)}</li>)}</ul>
}
`)
      const template = adapter.generate(ir).template
      // Outer item referenced from the inner loop body resolves to $group.ID.
      expect(template).toContain('$group.ID')
      expect(template).not.toContain('$.Group.ID')
    })

    test('compares an outer loop variable in a nested loop condition via its range var', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

type Item = { id: string; groupId: string }
type Group = { id: string; items: Item[] }
export function L() {
  const [groups] = createSignal<Group[]>([])
  return <ul>{groups().map((group) => <li key={group.id}>{group.items.map((item) => group.id === item.groupId && <span key={item.id}>{item.id}</span>)}</li>)}</ul>
}
`)
      const template = adapter.generate(ir).template
      expect(template).toContain('eq $group.ID .GroupId')
      expect(template).not.toContain('eq $.Group.ID')
    })
  })

  describe('JSX children forwarding (#1203)', () => {
    test('forwards element children via Children: template.HTML(...)', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
'use client'
import { createSignal } from "@barefootjs/client"

export function Page() {
  const [x] = createSignal(0)
  return (
    <main data-x={x()}>
      <Card>
        <span>hello</span>
        <span>world</span>
      </Card>
    </main>
  )
}
`)
      const types = adapter.generateTypes(ir)!
      expect(types).toContain('"html/template"')
      expect(types).toContain(
        'Children: template.HTML("<span>hello</span><span>world</span>")',
      )
    })

    test('text-only children stay on the plain string path (#461 carry-over)', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
'use client'
import { createSignal } from "@barefootjs/client"

export function Page() {
  const [x] = createSignal(0)
  return <main data-x={x()}><Button>+1</Button></main>
}
`)
      const types = adapter.generateTypes(ir)!
      expect(types).toContain('Children: "+1"')
      expect(types).not.toContain('template.HTML')
      expect(types).not.toContain('"html/template"')
    })

    test('omits Children entry when component has no JSX children', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
'use client'
import { createSignal } from "@barefootjs/client"

export function Page() {
  const [x] = createSignal(0)
  return <main data-x={x()}><Card label="x" /></main>
}
`)
      const types = adapter.generateTypes(ir)!
      expect(types).not.toContain('Children:')
      expect(types).not.toContain('template.HTML')
    })

    test('bakes hoisted children={<span/>} with the parent scopeID spliced into bf-s (#1326 / #1335)', () => {
      // `children` passed as an attribute lands as a `jsx-children` prop and
      // its span carries `needsScope: true`. The root `bf-s` must resolve to
      // the *parent* scope at render time, so the bake splices `scopeID`
      // (matching the client `__BF_PARENT_SCOPE__` placeholder) rather than
      // emitting a static string or dropping the child.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
export function Host() { return <Box children={<span>x</span>} /> }
function Box({ children }: { children: any }) { return <div>{children}</div> }
`)
      const types = adapter.generateTypes(ir)!
      expect(types).toContain('Children: template.HTML("<span bf-s=\\"" + bf.ScopeToken + "\\">x</span>")')
      expect(types).toContain('"html/template"')
    })


    test('fragment-wrapped hoisted children bake to the same scoped shape (#1335)', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
export function Host() { return <Box children={<><span>x</span></>} /> }
function Box({ children }: { children: any }) { return <div>{children}</div> }
`)
      const types = adapter.generateTypes(ir)!
      expect(types).toContain('Children: template.HTML("<span bf-s=\\"" + bf.ScopeToken + "\\">x</span>")')
    })

    test('drops dynamic children that would emit Go template actions', () => {
      // V1 limitation: a `template.HTML` value isn't re-parsed by the
      // parent's `{{.Children}}` pipeline, so any `{{...}}` inside the
      // rendered fragment would output literally. Dynamic-expression /
      // nested-component / conditional children stay on the existing
      // drop path (same as before this issue) until a re-evaluation
      // hook lands.
      const cases = [
        // signal expression inside child
        `'use client'
import { createSignal } from "@barefootjs/client"
export function Page() {
  const [c] = createSignal(0)
  return <main><Card><span>{c()}</span></Card></main>
}`,
        // nested component child
        `'use client'
import { createSignal } from "@barefootjs/client"
export function Page() {
  const [x] = createSignal(0)
  return <main data-x={x()}><Card><Button/></Card></main>
}`,
        // conditional child
        `'use client'
import { createSignal } from "@barefootjs/client"
export function Page() {
  const [v] = createSignal(true)
  return <main><Card>{v() ? <span>a</span> : <span>b</span>}</Card></main>
}`,
      ]
      for (const src of cases) {
        const adapter = new GoTemplateAdapter()
        const ir = compileToIR(src, adapter)
        const types = adapter.generateTypes(ir)!
        expect(types).not.toContain('Children:')
        expect(types).not.toContain('template.HTML')
      }
    })

    test('children prop is excluded from bf-p serialization (json:"-") (#1952)', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
export function Box({ children }: { children: any }) {
  return <div>{children}</div>
}
`, adapter)
      const types = adapter.generateTypes(ir)!
      expect(types).toMatch(/Children\s+\S+\s+`json:"-"`/)
    })

    test('signal and memo fields are excluded from bf-p serialization — user props only (#2672)', () => {
      // A signal-bearing component whose only DECLARED prop is `label`, plus
      // a signal (`count`, not itself a prop) and a memo derived from it
      // (`doubled`). Only `label` may carry a real json tag — `count` and
      // `doubled` are component-internal state/derivation the client
      // re-derives itself and never reads back off `_p`.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function Counter(props: { label: string }) {
  const [count, setCount] = createSignal(0)
  const doubled = createMemo(() => count() * 2)
  return <button onClick={() => setCount(count() + 1)}>{props.label}: {count()} / {doubled()}</button>
}
`, adapter)
      const types = adapter.generateTypes(ir)!
      // The real prop keeps its real tag — hydration reads `_p.label`.
      expect(types).toMatch(/Label\s+\S+\s+`json:"label"`/)
      // The signal field is component-internal state, not caller input.
      expect(types).toMatch(/Count\s+\S+\s+`json:"-"`/)
      // The memo field is component-internal derivation, not caller input.
      expect(types).toMatch(/Doubled\s+\S+\s+`json:"-"`/)
    })

    test('prop-backed signal default still keeps the PROP field a real tag (#2672)', () => {
      // Mirrors the `signal-default-from-jsx` adapter-tests fixture: `x` is a
      // declared PROP whose default happens to come from a signal initial
      // value (keeps a real tag, seeds client-side `createSignal(_p.x ?? 7)`),
      // while `incremented` is a pure memo derivation the client never reads
      // off `_p`. Flipping signal/memo fields to `json:"-"` must NOT touch
      // this prop field — it is the loop-guard case CLAUDE.md's "don't flip
      // prop-backed fields" warns against.
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function SignalDefaultFromJsx(props: { x?: number }) {
  const [x, setX] = createSignal(props.x ?? 7)
  const incremented = createMemo(() => x() + 1)
  return <div onClick={() => setX(x() + 1)}>{x()} / {incremented()}</div>
}
`, adapter)
      const types = adapter.generateTypes(ir)!
      // The prop-backed field keeps its real tag — hydration reads `_p.x`.
      expect(types).toMatch(/X\s+\S+\s+`json:"x"`/)
      // The memo field is component-internal derivation, not caller input.
      expect(types).toMatch(/Incremented\s+\S+\s+`json:"-"`/)
    })
  })

  describe('generateTypes', () => {
    test('generates types with custom package name', () => {
      const customAdapter = new GoTemplateAdapter({ packageName: 'views' })
      const ir = compileToIR(`
export function Button(props: { label: string }) {
  return <button>{props.label}</button>
}
`, customAdapter)

      const types = customAdapter.generateTypes(ir)

      expect(types).toContain('package views')
      expect(types).toContain('type ButtonProps struct')
      expect(types).toContain('Label string')
    })

    test('generates fields for multiple static child components with slotId', () => {
      const adapter = new GoTemplateAdapter()
      // ReactiveChild is not defined here — only referenced as a child component.
      // The compiler creates IRComponent nodes for any PascalCase JSX element.
      const ir = compileToIR(`
"use client"
import { createSignal, createMemo } from "@barefootjs/client"

export default function ReactiveProps() {
  const [count, setCount] = createSignal(0)
  const doubled = createMemo(() => count() * 2)
  return (
    <div>
      <ReactiveChild value={count()} label="Child A" />
      <ReactiveChild value={doubled()} label="Child B (doubled)" />
    </div>
  )
}
`)

      const types = adapter.generateTypes(ir)!

      // Two ReactiveChild instances should produce two distinct Props fields
      const fieldMatches = types.match(/ReactiveChild\w+ ReactiveChildProps/g) ?? []
      expect(fieldMatches.length).toBe(2)

      // Each instance should have a NewReactiveChildProps initializer
      const initMatches = types.match(/NewReactiveChildProps\(ReactiveChildInput\{/g) ?? []
      expect(initMatches.length).toBe(2)

      // Each is mounted at a slot of its own; the id follows from it at render
      // time, so the constructor writes none.
      const mounts = types.match(/BfMount: "s\d+"/g) ?? []
      expect(mounts.length).toBe(2)
      expect(types).not.toContain('ScopeID: scopeID')

      // Label values should be present
      expect(types).toContain('Label: bf.Coerce(ReactiveChildInput{}.Label, "Child A")')
      expect(types).toContain('Label: bf.Coerce(ReactiveChildInput{}.Label, "Child B (doubled)")')
    })
  })

  describe('Portal component handling', () => {
    test('renders Portal component with children as portal collection', () => {
      // Portal is referenced as a child component (not defined in file).
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

export function DialogDemo() {
  const [open, setOpen] = createSignal(false)
  return (
    <div>
      <Portal>
        <div data-slot="dialog-overlay"></div>
      </Portal>
    </div>
  )
}
`)
      expect(result.template).toContain('.Portals.Add')
      expect(result.template).toContain('data-slot=\\"dialog-overlay\\"')
    })

    test('renders Portal with dynamic attribute in children', () => {
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

export function DialogDemo() {
  const [open, setOpen] = createSignal(false)
  return (
    <div>
      <Portal>
        <div data-slot="dialog-overlay" data-state={open() ? 'open' : 'closed'}></div>
      </Portal>
    </div>
  )
}
`)
      expect(result.template).toContain('.Portals.Add')
      expect(result.template).toContain('bfPortalHTML')
      expect(result.template).toContain('data-state')
    })

    test('Portal without children renders empty portal add', () => {
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

export function DialogDemo() {
  const [open, setOpen] = createSignal(false)
  return (
    <div>
      <Portal />
    </div>
  )
}
`)
      expect(result.template).toContain('.Portals.Add')
    })

    test('non-Portal component renders normally', () => {
      // DialogTrigger is referenced but not defined — compiler creates IRComponent.
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

export function DialogDemo() {
  const [open, setOpen] = createSignal(false)
  return (
    <div>
      <DialogTrigger />
    </div>
  )
}
`)
      expect(result.template).toContain('{{template "DialogTrigger"')
      expect(result.template).not.toContain('.Portals.Add')
    })
  })

  describe('block body filter rendering', () => {
    test('renders loop with simple block body filter', () => {
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

type Todo = { text: string; done: boolean }

export function TodoList() {
  const [todos, setTodos] = createSignal<Todo[]>([])
  return (
    <ul>
      {todos().filter(t => { return !t.done }).map(todo => (
        <li>Item</li>
      ))}
    </ul>
  )
}
`)
      expect(result.template).toContain('{{range')
      expect(result.template).toContain('not (bf_truthy .Done)')
      expect(result.template).toContain('Item')
    })

    test('renders loop with variable declaration and simple if', () => {
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

type Todo = { text: string; done: boolean }

export function TodoList() {
  const [todos, setTodos] = createSignal<Todo[]>([])
  const [filter, setFilter] = createSignal('all')
  return (
    <ul>
      {todos().filter(t => {
        const f = filter()
        if (f === 'active') return !t.done
        return true
      }).map(todo => (
        <li>TodoItem</li>
      ))}
    </ul>
  )
}
`)
      expect(result.template).toContain('{{range')
      expect(result.template).toContain('{{if')
      expect(result.template).toContain('$.Filter')
      expect(result.template).toContain('TodoItem')
    })

    test('renders loop with TodoApp filter pattern', () => {
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

type Todo = { text: string; done: boolean }

export function TodoApp() {
  const [todos, setTodos] = createSignal<Todo[]>([])
  const [filter, setFilter] = createSignal('all')
  return (
    <ul>
      {todos().filter(t => {
        const f = filter()
        if (f === 'active') return !t.done
        if (f === 'completed') return t.done
        return true
      }).map(todo => (
        <li>TodoItem</li>
      ))}
    </ul>
  )
}
`)
      expect(result.template).toContain('{{range')
      expect(result.template).toContain('{{if')
      expect(result.template).toContain('$.Filter')
      expect(result.template).toContain('active')
      expect(result.template).toContain('completed')
      expect(result.template).toContain('TodoItem')
    })

    test('loop-param member access stays scoped to range dot (#1442 echo TodoApp repro)', () => {
      // Regression: `todo.done` inside `{{range $_, $todo := .Todos}}`
      // used to lower to `.Todo.Done` (a non-existent field) instead of
      // `.Done` (the range dot's field). The bug only surfaced through
      // the condition-expression rendering path — boolean attributes
      // (`checked={todo.done}`) and `style` ternaries (`todo.done ? ...`)
      // both route through `renderConditionExpr`, which had its own
      // member-handling path that skipped the loop-param normalization
      // applied by the main `ParsedExprEmitter`. Result was a silent
      // failure: Go's html/template expanded the bogus field to "" and
      // aborted the surrounding `{{if}}`, Echo returned HTTP 200 with a
      // truncated body, and the user saw a blank list with no console
      // signal.
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

type Todo = { id: number; text: string; done: boolean }

export function TodoApp() {
  const [todos] = createSignal<Todo[]>([])
  return (
    <ul>
      {todos().map(todo => (
        <li key={todo.id}>
          <input type="checkbox" checked={todo.done} />
          <span style={todo.done ? 'text-decoration: line-through' : ''}>{todo.text}</span>
        </li>
      ))}
    </ul>
  )
}
`)
      // The range form is unchanged — still `{{range $_, $todo := .Todos}}`.
      expect(result.template).toContain('{{range $_, $todo := .Todos}}')
      // Boolean attribute condition: `.Done`, NOT `.Todo.Done` (a proven
      // boolean row field, tested natively, #3824 step 1).
      expect(result.template).toContain('{{if .Done}}checked{{end}}')
      expect(result.template).not.toContain('.Todo.Done')
      // Ternary inside `style="..."` uses the same condition path —
      // also `.Done`.
      expect(result.template).toContain('{{if .Done}}text-decoration: line-through')
    })
  })

  describe('higher-order methods - regression', () => {
    test('simple every(t => t.done) uses bf_every', () => {
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

type Todo = { text: string; done: boolean }

export function TodoStatus() {
  const [todos, setTodos] = createSignal<Todo[]>([])
  return <div>{todos().every(t => t.done)}</div>
}
`)
      // #2018 P2: `.every(t => t.done)` now lowers through the evaluator —
      // the predicate body travels as serialized ParsedExpr JSON.
      expect(result.template).toContain('bf_every_eval .Todos')
    })

    test('nested .filter(...).length in filter predicate lowers via len (bf_filter ...) (#1443 PR4)', () => {
      // Pre-#1443 PR4: `renderFilterExpr` fell through to the
      // `default` arm for the inner `.filter()` and pushed BF101.
      // PR4 reuses the top-level `renderFilterLengthExpr` path
      // (`len (bf_filter <arr> "<field>" <value>)`) inside the filter
      // predicate emitter, wrapped in parens so the outer `gt` /
      // `eq` / etc. parses as a single operand. The canonical
      // "tags has at least one active" shape now renders cleanly.
      const adapter = new GoTemplateAdapter()
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

type Todo = { id: number; name: string; tags: { active: boolean }[] }

export function TodoList() {
  const [items, setItems] = createSignal<Todo[]>([])
  return (
    <ul>
      {items().filter(x => x.tags.filter(t => t.active).length > 0).map(t => (
        <li key={t.id}>{t.name}</li>
      ))}
    </ul>
  )
}
`, adapter)
      expect(result.errors?.filter(e => e.code === 'BF101') ?? []).toEqual([])
      expect(result.template).toContain('gt (len (bf_filter_eval .Tags')
      // No degenerate fallbacks
      expect(result.template).not.toContain('{{if false}}')
      expect(result.template).not.toContain('[UNSUPPORTED-FILTER-EXPR]')
      expect(result.template).not.toContain('false.Length')
    })

    test('state does not bleed between two nested-filter expressions in the same component', () => {
      // Both filters now lower (one nested + one supported). Pin
      // both to make sure a refused predicate (`renderFilterExpr`
      // returning `null`) doesn't accidentally smother a
      // sibling predicate when a transient default-arm hit DOES
      // occur (e.g. for the still-unsupported `flatMap` / `reduce`
      // shapes elsewhere in the same component).
      const adapter = new GoTemplateAdapter()
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

type Todo = { id: number; name: string; done: boolean; tags: { active: boolean }[] }

export function TodoList() {
  const [items, setItems] = createSignal<Todo[]>([])
  return (
    <div>
      <ul>{items().filter(x => x.tags.filter(t => t.active).length > 0).map(t => <li key={t.id}>{t.name}</li>)}</ul>
      <ul>{items().filter(t => !t.done).map(t => <li key={t.id}>{t.name}</li>)}</ul>
    </div>
  )
}
`, adapter)
      expect(result.template).toContain('gt (len (bf_filter_eval .Tags')
      expect(result.template).toContain('{{if not (bf_truthy .Done)}}')
    })

    test('nested higher-order in filter predicate + /* @client */ suppresses BF101', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

type Todo = { id: number; name: string; tags: { active: boolean }[] }

export function TodoList() {
  const [items, setItems] = createSignal<Todo[]>([])
  return (
    <ul>
      {/* @client */ items().filter(x => x.tags.filter(t => t.active).length > 0).map(t => (
        <li key={t.id}>{t.name}</li>
      ))}
    </ul>
  )
}
`, adapter)
      adapter.generate(ir)
      const bf101 = adapter.errors.filter(e => e.code === 'BF101')
      expect(bf101).toEqual([])
    })

    test('nested-callback refusal keeps the emitted template syntactically valid (#2038)', () => {
      // The BF101 contract itself is pinned at the shared conformance layer
      // (`filter-nested-callback-predicate` / `filter-nested-find-predicate`
      // expectedDiagnostics; the `/* @client */` suppression twin renders
      // clean). This test pins the GO-SPECIFIC half: the refusal must emit
      // the `false` sentinel — not a half-rendered predicate like `.Some` —
      // so `text/template` parsing doesn't cascade into secondary errors.
      const adapter = new GoTemplateAdapter()
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

type Item = { id: number }

export function Picker() {
  const [items, setItems] = createSignal<Item[]>([])
  const [picked, setPicked] = createSignal<Item[]>([])
  return <ul>{items().filter(t => !picked().some(p => p.id === t.id)).map(t => <li key={t.id}>{t.id}</li>)}</ul>
}
`, adapter)
      expect(adapter.errors.some(e => e.code === 'BF101')).toBe(true)
      expect(result.template).not.toContain('.Some')
      expect(result.template).toContain('{{if false}}')
    })
  })

  describe('find/findIndex - adapter specific', () => {
    test('renders find() with equality + comparison mixed predicate', () => {
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

type Item = { price: number; category: string }

export function ItemFinder() {
  const [items, setItems] = createSignal<Item[]>([])
  const [type, setType] = createSignal('')
  return <div>{items().find(t => t.price > 100 && t.category === type())}</div>
}
`)
      expect(result.template).toContain('{{range')
      expect(result.template).toContain('gt .Price 100')
      expect(result.template).toContain('eq .Category $.Type')
      expect(result.template).toContain('{{break}}')
    })

    test('renders find() in condition', () => {
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

type Item = { name: string; done: boolean }

export function ItemChecker() {
  const [items, setItems] = createSignal<Item[]>([])
  return <div>{items().find(t => t.done) ? 'Found' : 'Not found'}</div>
}
`)
      // #2018 P2: `.find(t => t.done)` lowers through the evaluator; the
      // trailing `true` is the forward-search flag (find / findIndex).
      expect(result.template).toContain('bf_find_eval .Items')
      expect(result.template).toContain('true bf_env')
      expect(result.template).toContain('Found')
    })
  })

  describe('findLast/findLastIndex - adapter specific', () => {
    test('renders findLast() with equality predicate via bf_find_last', () => {
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

type Item = { name: string; done: boolean }

export function ItemChecker() {
  const [items, setItems] = createSignal<Item[]>([])
  return <div>{items().findLast(t => t.done) ? 'Found' : 'Not found'}</div>
}
`)
      // #2018 P2: `.findLast(t => t.done)` shares `bf_find_eval` with `.find`,
      // distinguished by the `false` (backward) forward-flag.
      expect(result.template).toContain('bf_find_eval .Items')
      expect(result.template).toContain('false bf_env')
      expect(result.template).toContain('Found')
    })

    test('renders findLast() with complex predicate via range without break', () => {
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

type Item = { price: number; category: string }

export function ItemFinder() {
  const [items, setItems] = createSignal<Item[]>([])
  const [type, setType] = createSignal('')
  return <div>{items().findLast(t => t.price > 100 && t.category === type())}</div>
}
`)
      expect(result.template).toContain('{{range')
      expect(result.template).toContain('$bf_r')
      expect(result.template).not.toContain('{{break}}')
    })

    test('renders findLastIndex() with equality predicate via bf_find_last_index', () => {
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

type Item = { name: string; done: boolean }

export function ItemChecker() {
  const [items, setItems] = createSignal<Item[]>([])
  return <div>idx: {items().findLastIndex(t => t.done)}</div>
}
`)
      // #2018 P2: `.findLastIndex` lowers via `bf_find_index_eval` with the
      // `false` (backward) forward-flag.
      expect(result.template).toContain('bf_find_index_eval .Items')
      expect(result.template).toContain('false bf_env')
    })

    test('renders findLastIndex() with a pure complex predicate via the evaluator', () => {
      // #2018 P2: a pure (call-free) complex predicate like
      // `t.price > 50 && t.active` is no longer confined to the
      // field-equality catalogue — it serializes to a ParsedExpr and lowers
      // through `bf_find_index_eval` (backward `false` flag), replacing the
      // old `{{range}}` $bf_r accumulator. The range fallback is now reserved
      // for predicates the evaluator can't model (e.g. a signal-getter call,
      // covered by the findLast test above).
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

type Item = { price: number; active: boolean }

export function ItemFinder() {
  const [items, setItems] = createSignal<Item[]>([])
  return <div>{items().findLastIndex(t => t.price > 50 && t.active)}</div>
}
`)
      expect(result.template).toContain('bf_find_index_eval .Items')
      expect(result.template).toContain('false bf_env')
      expect(result.template).not.toContain('$bf_r')
    })

    test('findLast() complex predicate in IR-level ternary works via preamble splitting', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

type Item = { price: number; category: string }

export function ItemFinder() {
  const [items, setItems] = createSignal<Item[]>([])
  const [type, setType] = createSignal('')
  return <div>{items().findLast(t => t.price > 100 && t.category === type()) ? 'yes' : 'no'}</div>
}
`, adapter)
      const output = adapter.generate(ir)
      expect(adapter.errors.filter(e => e.code === 'BF101')).toEqual([])
      expect(output.template).toMatch(/\$bf_r\d+ := ""/)
      expect(output.template).toContain('yes')
    })

    test('findLast() complex predicate in binary expression compiles via preamble hoisting', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

type Item = { price: number; category: string }

export function ItemFinder() {
  const [items, setItems] = createSignal<Item[]>([])
  const [type, setType] = createSignal('')
  return <div class={items().findLast(t => t.price > 100 && t.category === type()) === 'special' ? 'highlight' : 'normal'}>test</div>
}
`, adapter)
      const output = adapter.generate(ir)
      expect(adapter.errors.filter(e => e.code === 'BF101')).toEqual([])
      expect(output.template).toMatch(/\$bf_r\d+ := ""/)
      expect(output.template).toContain('eq')
      expect(output.template).toContain('"special"')
    })
  })

  describe('component root scope comment propagation', () => {
    test('component root in client component outputs bfScopeComment', () => {
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Wrapper() {
  const [active, setActive] = createSignal(false)
  return <Badge active={active()} />
}
`)
      // Component root should have scope comment for hydration boundary
      expect(result.template).toContain('{{bfScopeComment .}}')
      expect(result.template).toContain('{{template "Badge"')
    })

    test('element root in client component does NOT output bfScopeComment', () => {
      // Element roots use bf-s attribute directly, not scope comments
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Counter() {
  const [count, setCount] = createSignal(0)
  return <div>{count()}</div>
}
`)
      expect(result.template).not.toContain('{{bfScopeComment .}}')
      expect(result.template).toContain('<div')
    })

    test('if-statement root with component branches outputs bfScopeComment', () => {
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

export function ConditionalComponent(props: { variant: string }) {
  const [active, setActive] = createSignal(false)
  if (props.variant === 'primary') {
    return <PrimaryBadge active={active()} />
  }
  return <DefaultBadge active={active()} />
}
`)
      // Both branches should have scope comments
      const template = result.template
      const scopeCommentCount = (template.match(/\{\{bfScopeComment \.\}\}/g) ?? []).length
      expect(scopeCommentCount).toBeGreaterThanOrEqual(2)
    })

    test('non-transparent fragment root outputs paired begin/end scope comments (#2289)', () => {
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

export function Wrapper({ children }) {
  const [open, setOpen] = createSignal(false)
  return (
    <>
      <div>Header</div>
      {children}
    </>
  )
}
`)
      // The end marker closes the scope range so a later sibling's markup
      // isn't swept into this fragment's client-side query (#2289).
      expect(result.template).toContain('{{bfScopeComment .}}')
      expect(result.template).toContain('{{bfScopeCommentEnd .}}')
      // Both markers are driven off the same context (`.`), so they carry
      // the same ScopeID at render time — assert ordering: end follows the
      // fragment's rendered children, not interleaved with them.
      const beginIndex = result.template.indexOf('{{bfScopeComment .}}')
      const endIndex = result.template.indexOf('{{bfScopeCommentEnd .}}')
      expect(beginIndex).toBeGreaterThanOrEqual(0)
      expect(endIndex).toBeGreaterThan(beginIndex)
    })

    test('transparent fragment root (single children passthrough) does NOT output scope comments', () => {
      // <>{children}</> is transparent (jsx-to-ir.ts) — scope is carried by
      // the child's own markup, so no begin/end pair should be emitted.
      const result = compileAndGenerate(`
"use client"
import { createSignal } from "@barefootjs/client"

export function DialogRoot({ children }) {
  const [open, setOpen] = createSignal(false)
  return <>{children}</>
}
`)
      expect(result.template).not.toContain('bfScopeComment')
      expect(result.template).not.toContain('bfScopeCommentEnd')
    })
  })

  describe('script registration - asset paths', () => {
    const source = `
"use client"
import { createSignal } from "@barefootjs/client"

export function Counter() {
  const [count, setCount] = createSignal(0)
  return <div>{count()}</div>
}
`

    test('defaults to /static/client/', () => {
      const result = compileAndGenerate(source)
      expect(result.template).toContain('{{.Scripts.Register "/static/client/barefoot.js"}}')
      expect(result.template).toContain('{{.Scripts.Register "/static/client/Counter.client.js"}}')
    })

    test('honors clientJsBasePath and barefootJsPath options', () => {
      const adapter = new GoTemplateAdapter({
        clientJsBasePath: '/examples/echo/client/',
        barefootJsPath: '/examples/echo/client/barefoot.js',
      })
      const result = compileAndGenerate(source, adapter)
      expect(result.template).toContain('{{.Scripts.Register "/examples/echo/client/barefoot.js"}}')
      expect(result.template).toContain('{{.Scripts.Register "/examples/echo/client/Counter.client.js"}}')
      expect(result.template).not.toContain('/static/client/')
    })
  })

  describe('cva-style class derivation (#1177)', () => {
    // The registry <Button> uses
    //   const classes = `${baseClasses} ${variantClasses[variant]} ${sizeClasses[size]} ${className}`
    // Make sure jsx-to-ir's const resolution + the adapter's
    // template-literal renderer agree on every piece of that.
    const variantSource = `
"use client"

const baseClasses = 'inline-flex items-center'
const variantClasses: Record<string, string> = {
  default: 'bg-primary',
  secondary: 'bg-secondary',
}

export function Tag(props: { variant?: 'default' | 'secondary'; className?: string }) {
  const classes = \`\${baseClasses} \${variantClasses[props.variant ?? 'default']} \${props.className ?? ''}\`
  return <span className={classes}>tag</span>
}
`

    test('inlines string-literal const + emits switch for Record lookup', () => {
      const result = compileAndGenerate(variantSource)
      const tpl = result.template
      // baseClasses substituted as static text:
      expect(tpl).toContain('inline-flex items-center')
      // variantClasses[...] became a Go switch with both cases:
      expect(tpl).toMatch(/\{\{if eq [^}]+ "default"\}\}bg-primary/)
      expect(tpl).toMatch(/\{\{else if eq [^}]+ "secondary"\}\}bg-secondary/)
      expect(tpl).toContain('{{end}}')
    })

    test('html-escapes UnoCSS arbitrary-value classes inside attribute values', () => {
      const escapingSource = `
"use client"

const baseClasses = '[class*="size-"]:size-4'

export function Tagged(props: { className?: string }) {
  const classes = \`\${baseClasses} \${props.className ?? ''}\`
  return <span className={classes}>x</span>
}
`
      const tpl = compileAndGenerate(escapingSource).template
      // The literal `"` in `[class*="size-"]` would otherwise terminate
      // the wrapping attribute. Must be entity-escaped.
      expect(tpl).toContain('[class*=&quot;size-&quot;]:size-4')
      // And no raw `"` should appear inside the class= value (any
      // remaining `"` must be an attribute boundary, not literal).
      const classAttrMatch = tpl.match(/class="([^"]*)/)
      expect(classAttrMatch).not.toBeNull()
      expect(classAttrMatch![1]).not.toContain('"')
    })
  })

  describe('templatePrimitives — JS-compat callees (#1188)', () => {
    // The registry fires when the call appears DIRECTLY in a JSX
    // expression position (`<div data-x={JSON.stringify(...)}>`).
    // Chained-const usage (`const j = JSON.stringify(...); <div
    // data-x={j}>`) routes through the Go adapter's struct-field
    // lift today and doesn't invoke the registry — that's a
    // separate limitation not addressed here. The conformance
    // test for the via-const shape inspects the CLIENT JS, where
    // the call IS inlined (relocate accepts it via the registry's
    // boolean-acceptance side).

    test('JSON.stringify(props.x) emits bf_json in SSR template (inline)', () => {
      const result = compileAndGenerate(`
        'use client'
        export function Foo(props: { config: object }) {
          return <div data-config={JSON.stringify(props.config)}>hi</div>
        }
      `)
      expect(result.template).toContain('bf_json .Config')
      // No raw JS leaked into the Go template.
      expect(result.template).not.toContain('JSON.stringify')
    })

    test('Math.floor(props.score) emits bf_floor in SSR template (inline)', () => {
      const result = compileAndGenerate(`
        'use client'
        export function Foo(props: { score: number }) {
          return <div data-rounded={Math.floor(props.score)}>hi</div>
        }
      `)
      expect(result.template).toContain('bf_floor .Score')
      expect(result.template).not.toContain('Math.floor')
    })

    test('Math.ceil / Math.round both map to their bf_* equivalents', () => {
      const ceilResult = compileAndGenerate(`
        'use client'
        export function Foo(props: { v: number }) {
          return <div data-x={Math.ceil(props.v)}>hi</div>
        }
      `)
      expect(ceilResult.template).toContain('bf_ceil .V')

      const roundResult = compileAndGenerate(`
        'use client'
        export function Foo(props: { v: number }) {
          return <div data-x={Math.round(props.v)}>hi</div>
        }
      `)
      expect(roundResult.template).toContain('bf_round .V')
    })

    test('String(props.x) and Number(props.x) emit bf_to_string / bf_to_number', () => {
      const stringResult = compileAndGenerate(`
        'use client'
        export function Foo(props: { v: number }) {
          return <div data-x={String(props.v)}>hi</div>
        }
      `)
      expect(stringResult.template).toContain('bf_to_string .V')

      const numberResult = compileAndGenerate(`
        'use client'
        export function Foo(props: { v: string }) {
          return <div data-x={Number(props.v)}>hi</div>
        }
      `)
      expect(numberResult.template).toContain('bf_to_number .V')
    })

    test('Math.min(a, b) emits bf_min and parenthesises compound operands', () => {
      // The blog's NowPlaying progress bar: `Math.min(100, (elapsed / TRACK) *
      // 100)`. Math.min must lower to bf_min, the nested arithmetic must keep
      // its inner parens (so bf_mul / bf_div get exactly two args each), and the
      // module const TRACK must inline to its literal value.
      const result = compileAndGenerate(`
        'use client'
        const TRACK = 8
        export function Foo(props: { elapsed: number }) {
          return <div data-x={Math.min(100, (props.elapsed / TRACK) * 100)}>hi</div>
        }
      `)
      expect(result.template).toContain('bf_min 100 (bf_mul (bf_div .Elapsed 8) 100)')
    })

    test('Math.max(a, b) emits bf_max', () => {
      const result = compileAndGenerate(`
        'use client'
        export function Foo(props: { a: number; b: number }) {
          return <div data-x={Math.max(props.a, props.b)}>hi</div>
        }
      `)
      expect(result.template).toContain('bf_max .A .B')
    })

    test('nested arithmetic parenthesises a compound operand', () => {
      // Without wrapping, `(a / b) * c` would emit `bf_mul bf_div .A .B .C`,
      // handing bf_mul four args. Each compound operand must be parenthesised.
      const result = compileAndGenerate(`
        'use client'
        export function Foo(props: { a: number; b: number; c: number }) {
          return <div data-x={(props.a / props.b) * props.c}>hi</div>
        }
      `)
      expect(result.template).toContain('bf_mul (bf_div .A .B) .C')
    })

    test('module numeric const inlines its literal value', () => {
      const result = compileAndGenerate(`
        'use client'
        const SIZE = 12
        export function Foo(props: { n: number }) {
          return <div data-x={props.n + SIZE}>hi</div>
        }
      `)
      // SIZE inlines to 12 rather than emitting a bogus `.SIZE` Props field.
      expect(result.template).toContain('bf_add .N 12')
    })

    test('module numeric const with separators inlines the stripped value', () => {
      const result = compileAndGenerate(`
        'use client'
        const GAP = 100_000
        export function Foo(props: { n: number }) {
          return <div data-x={props.n + GAP}>hi</div>
        }
      `)
      // 100_000 (TS numeric separator) → 100000; Go template literals reject "_".
      expect(result.template).toContain('bf_add .N 100000')
    })

    test('registry exposes the expected V1 callees', () => {
      // Pin the V1 surface so a future refactor doesn't accidentally
      // drop a primitive. New entries are additive — extend this
      // list rather than replace.
      const a = new GoTemplateAdapter()
      const keys = Object.keys(a.templatePrimitives ?? {}).sort()
      expect(keys).toEqual(['JSON.stringify', 'Math.abs', 'Math.ceil', 'Math.floor', 'Math.max', 'Math.min', 'Math.round', 'Number', 'String'])
    })

    test('unregistered identifier-path callee is NOT accepted by the registry', () => {
      // The registry is identifier-path-only and explicit. A
      // user-import like `customSerialize` is NOT registered, so
      // the Go adapter can't render it server-side. Pin so a
      // future refactor doesn't accidentally start accepting
      // arbitrary identifier-paths via this map.
      const a = new GoTemplateAdapter()
      expect(a.templatePrimitives?.['customSerialize']).toBeUndefined()
    })

    test('wrong-arity primitive call falls back to BF101 instead of emitting invalid template', () => {
      // V1 emit fns blindly read `args[0]`. The arity gate must
      // reject 0-arg / 2-arg shapes so we don't ship invalid Go
      // template syntax (`bf_json` with no operand) or silently
      // drop extra args.
      const result = compileAndGenerate(`
        'use client'
        export function Foo(props: { config: object; replacer: any }) {
          return <div data-x={JSON.stringify(props.config, props.replacer)}>hi</div>
        }
      `)
      // The substituted form must NOT appear with a stray second
      // arg; the call falls through and surfaces an error
      // instead.
      expect(result.template).not.toContain('bf_json')
    })

    test('computed-member callee does NOT match a string-keyed registry path', () => {
      // `arr[0](x)` parses as a call whose callee is a
      // computed-member. `identifierPath` must return null for
      // computed members so a same-named primitive in the
      // registry can't be triggered through array indexing.
      // Pin: the substitution path doesn't fire here.
      const result = compileAndGenerate(`
        'use client'
        export function Foo(props: { fns: ((x: any) => string)[]; v: any }) {
          return <div data-x={props.fns[0](props.v)}>hi</div>
        }
      `)
      expect(result.template).not.toContain('bf_json')
      expect(result.template).not.toContain('bf_string')
    })

    test('two-tier source-of-truth keeps emit + arity in sync', () => {
      // Regression for the previous parallel-map shape (#1200
      // review): ensure every `templatePrimitives` key has a
      // matching arity entry, so a registry-only addition can't
      // silently bypass the arity gate.
      const a = new GoTemplateAdapter()
      const arities = (a as unknown as { templatePrimitiveArities: Record<string, number> }).templatePrimitiveArities
      for (const key of Object.keys(a.templatePrimitives ?? {})) {
        expect(arities[key]).toBeGreaterThan(0)
      }
    })

    test('Math.floor(Number(...)) end-to-end via go run produces the expected rendered HTML', async () => {
      // The other tests assert template emission strings; this one
      // closes the loop by actually running `go run` against the
      // generated template + Go runtime helpers, so a regression in
      // the Go-side `Floor`/`Number` funcs surfaces here. Also
      // exercises chained-primitive composition (`bf_floor
      // (bf_number .Score)`) which the inline-direct emit path
      // produces for nested calls.
      //
      // The prop is typed `string` rather than `number` because
      // generateTypes maps TS `number` to Go `int`, and an `int`
      // field can't hold the fractional value we need to actually
      // exercise floor's rounding behaviour. Coercing through
      // `Number(props.score)` keeps the Go field as `string` and
      // shifts the float arithmetic into the runtime helpers.
      // Skipped on hosts without Go ≥ 1.25 (existing harness
      // GoNotAvailableError path).
      try {
        const html = await renderGoTemplateComponent({
          source: `
'use client'
export function Foo(props: { score: string }) {
  return <div data-rounded={Math.floor(Number(props.score))}>hi</div>
}
          `,
          adapter: new GoTemplateAdapter(),
          props: { score: '3.7' },
        })
        // Math.floor(Number("3.7")) === 3. Go float64 with integer
        // value formats as "3" via %v.
        expect(html).toContain('data-rounded="3"')
      } catch (err) {
        if (err instanceof GoNotAvailableError) {
          console.log('Skipping Math.floor e2e: go command not found')
          return
        }
        throw err
      }
    })

    test('JSON.stringify end-to-end via go run produces the expected rendered HTML', async () => {
      try {
        const html = await renderGoTemplateComponent({
          source: `
'use client'
export function Foo(props: { name: string }) {
  return <div data-config={JSON.stringify(props.name)}>hi</div>
}
          `,
          adapter: new GoTemplateAdapter(),
          props: { name: 'alice' },
        })
        // `JSON.stringify("alice")` → `"alice"` (with quotes).
        // The template interpolates into an attribute value, so the
        // outer quotes get HTML-entity escaped.
        expect(html).toContain('&#34;alice&#34;')
      } catch (err) {
        if (err instanceof GoNotAvailableError) {
          console.log('Skipping JSON.stringify e2e: go command not found')
          return
        }
        throw err
      }
    })
  })

  describe('NewXxxProps template-parts dispatch (#1275)', () => {
    // Companion to the Mojo / Hono unit tests for the
    // `record-index-lookup-via-child-prop` conformance fixture. The IR
    // producer collapses `template` → `expression` for component props
    // but preserves the parts on `ExpressionAttr.parts`; the Go adapter
    // must read those parts and emit an IIFE (`switch`-based) in the
    // generated `NewXxxProps` so the variant class is materialised at
    // SSR time. The previous behaviour silently dropped the prop —
    // visible end-to-end as `class=""` on the scaffold's Button.
    test('record-index-lookup via child prop emits a Go switch IIFE, not a dropped field', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
import { Slot } from './slot'
export function V({ variant }: { variant: 'a' | 'b' }) {
  const classes: Record<'a' | 'b', string> = { a: 'class-a', b: 'class-b' }
  return <Slot className={\`base \${classes[variant]}\`}>hi</Slot>
}
`, adapter)
      const out = adapter.generate(ir)
      const goCode = out.types ?? ''
      // The ClassName field MUST be set on the SlotInput literal.
      expect(goCode).toContain('ClassName:')
      // The IIFE shape: a self-invoking func that switches on the
      // variant key and returns the matching case. The switch key goes
      // through `fmt.Sprint` (not a `.(string)` assertion) so it
      // compiles for both `interface{}`-typed fields and the `string`
      // fields the shared inherited-prop augmentation synthesises
      // (#1896).
      expect(goCode).toContain('func() string {')
      expect(goCode).toContain('switch fmt.Sprint(in.Variant)')
      expect(goCode).toContain('case "a": return "class-a"')
      expect(goCode).toContain('case "b": return "class-b"')
    })

    test('string-tolerant eq keeps a compound operand grouped (#1903 review)', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
export function T(props: { placement?: 'top' | 'left' }) {
  return <div data-side={(props.placement ?? 'top') === 'left' ? 'l' : 'o'}>x</div>
}
`, adapter)
      const out = adapter.generate(ir)
      // The non-literal side routes through bf_string as ONE argument:
      // `(bf_string (index (or …) 0))`. Stripping the inner parens would
      // hand the parser several arguments and fail at runtime with
      // `bf_string: want 1 got 3`.
      expect(out.template).toContain('bf_eq (bf_string (index (or (bf_keep_nonnil .Placement) (bf_arr "top")) 0)) "left"')
      expect(out.template).not.toContain('bf_string index ')
    })

    test('intermediate-const composition (Button shape) carries through', () => {
      const adapter = new GoTemplateAdapter()
      const ir = compileToIR(`
import { Slot } from './slot'
export function V({ variant }: { variant: 'a' | 'b' }) {
  const classes: Record<'a' | 'b', string> = { a: 'class-a', b: 'class-b' }
  const composed = \`base \${classes[variant]}\`
  return <Slot className={composed}>hi</Slot>
}
`, adapter)
      const out = adapter.generate(ir)
      const goCode = out.types ?? ''
      expect(goCode).toContain('ClassName:')
      expect(goCode).toContain('case "a": return "class-a"')
    })
  })

  describe('destructured / function-keyword filter shapes (#1443)', () => {
    test('.filter(({done}) => done).map(...) lowers cleanly', () => {
      // Pre-#1443 the destructured arrow rejected at the parser and the
      // surrounding `.map()` loop fell back to a BF101 path. With the
      // parser rewriting `({done}) => done` to `_t => _t.done`, the
      // adapter's existing IRLoop.filterPredicate path renders the
      // chain as `bf_filter .Items "Done" true`.
      const result = compileAndGenerate(`'use client'
import { createSignal } from '@barefootjs/client'
export function C() {
  const [items] = createSignal<any[]>([])
  return <ul>{items().filter(({done}) => done).map(t => <li key={t.id}>{t.name}</li>)}</ul>
}`)
      expect(result.errors?.filter(e => e.code === 'BF101') ?? []).toEqual([])
      // #2018 P2: the normalised `_t => _t.done` predicate lowers through the
      // evaluator (`bf_filter_eval`).
      expect(result.template).toContain('bf_filter_eval .Items')
    })

    test('.filter(function (x) { return x.done }).map(...) lowers cleanly', () => {
      // Function expressions with a single `return <expr>` body
      // normalise to the arrow-fn IR shape at parse time.
      const result = compileAndGenerate(`'use client'
import { createSignal } from '@barefootjs/client'
export function C() {
  const [items] = createSignal<any[]>([])
  return <ul>{items().filter(function (x) { return x.done }).map(t => <li key={t.id}>{t.name}</li>)}</ul>
}`)
      expect(result.errors?.filter(e => e.code === 'BF101') ?? []).toEqual([])
      // #2018 P2: the normalised `_t => _t.done` predicate lowers through the
      // evaluator (`bf_filter_eval`).
      expect(result.template).toContain('bf_filter_eval .Items')
    })
  })

  describe('registry Slot class-merge chain (#1443)', () => {
    test('[a, b].filter(Boolean).join(\' \') lowers to bf_join (bf_filter_truthy (bf_arr ...)) " "', () => {
      // The registry `<Slot>` merges className via
      // `[className, childClass].filter(Boolean).join(' ')`. Pre-#1443
      // each link in the chain (array literal, `Boolean` callable
      // filter, `.join`) hit a Go-side refusal gate and the chain
      // emitted BF101 — making the scaffold `<Button>` / `<Card>`
      // unusable on Go templates. The fix lowers all three:
      //
      //   - `[a, b]`              → `bf_arr a b`     (variadic helper)
      //   - `.filter(Boolean)`    → `bf_filter_truthy <arr>`
      //   - `.join(sep)`          → `bf_join <arr> <sep>`
      //
      // Composing through paren-wrapped function calls keeps Go
      // template's prefix-call precedence well-formed.
      const result = compileAndGenerate(`
"use client"
function Slot({ children, className }: { children?: unknown; className?: string }) {
  if (children) {
    const merged = [className].filter(Boolean).join(' ')
    return <div className={merged}>x</div>
  }
  return <div>fallback</div>
}
export { Slot }
`.trimStart())
      expect(result.errors?.filter(e => e.code === 'BF101') ?? []).toEqual([])
      expect(result.template).toContain('bf_join (bf_filter_truthy (bf_arr .ClassName)) " "')
    })
  })

  describe('.includes lowering (#1448 Tier A)', () => {
    test('items.includes(target) emits `bf_includes .Items .Target` in condition position', () => {
      // Pre-#1448: BF102 ("Condition not supported") because the
      // `array-method` IR variant didn't include `includes`, so
      // `isSupported` refused. Now the parser produces an
      // `array-method` node and the condition-position dispatcher
      // (`renderConditionExpr`'s `array-method` arm) delegates to
      // the same `arrayMethod` emit as expression position, so the
      // `{{if bf_includes ...}}` shape works.
      const result = compileAndGenerate(`'use client'
import { createSignal } from '@barefootjs/client'
export function C() {
  const [items] = createSignal<string[]>([])
  const [target] = createSignal('x')
  return <div>{items().includes(target()) ? 'yes' : 'no'}</div>
}`)
      expect(result.template).toContain('{{if (bf_truthy (bf_includes .Items .Target))}}')
    })

    test('value.includes(needle) emits the same bf_includes form (runtime dispatches on receiver)', () => {
      // String and array `.includes` share the parser surface; the
      // adapter emits the same `bf_includes` call and the Go
      // runtime helper inspects `reflect.Kind()` at evaluation time.
      const result = compileAndGenerate(`'use client'
import { createSignal } from '@barefootjs/client'
export function C() {
  const [value] = createSignal('hello world')
  const [needle] = createSignal('world')
  return <div>{value().includes(needle()) ? 'yes' : 'no'}</div>
}`)
      expect(result.template).toContain('{{if (bf_truthy (bf_includes .Value .Needle))}}')
    })
  })

  describe('.indexOf / .lastIndexOf lowering (#1448 Tier A)', () => {
    test('items.indexOf(target) emits `bf_index_of .Items .Target`', () => {
      // Pre-#1448: parser refused `.indexOf` via `UNSUPPORTED_METHODS`
      // and surfaced BF101. The new `array-method` arm + the
      // `bf_index_of` runtime helper give it value-equality semantics
      // (DeepEqual against scalars / structs), disjoint from the
      // struct-field `bf_find_index` used by `.find`.
      const result = compileAndGenerate(`'use client'
import { createSignal } from '@barefootjs/client'
export function C() {
  const [items] = createSignal<string[]>([])
  const [target] = createSignal('x')
  return <div>idx: {items().indexOf(target())}</div>
}`)
      expect(result.template).toContain('bf_index_of .Items .Target')
      // Defensive: must not route through the struct-field helper.
      expect(result.template).not.toContain('bf_find_index')
    })

    test('items.lastIndexOf(target) emits `bf_last_index_of .Items .Target`', () => {
      // Backward-walk variant of indexOf — disambiguating the
      // duplicated-value case is the canonical reason an author
      // reaches for `.lastIndexOf` over `.indexOf`.
      const result = compileAndGenerate(`'use client'
import { createSignal } from '@barefootjs/client'
export function C() {
  const [items] = createSignal<string[]>([])
  const [target] = createSignal('x')
  return <div>last: {items().lastIndexOf(target())}</div>
}`)
      expect(result.template).toContain('bf_last_index_of .Items .Target')
    })
  })

  describe('.at lowering (#1448 Tier A)', () => {
    test('items.at(-1) emits `bf_at .Items -1` (negative-index pass-through; the literal folds, #3824 step 6)', () => {
      // The Go runtime's `At` already handles negative indices —
      // `bf_at .Items -1` returns the last element. Go template
      // syntax doesn't accept literal negative numbers in prefix-
      // call positions, so the adapter routes the unary minus
      // through `bf_neg`; the runtime is unchanged.
      const result = compileAndGenerate(`function A({ items }: { items: string[] }) {
  return <div>last: {items.at(-1)}</div>
}
export { A }`)
      expect(result.template).toContain('bf_at .Items -1')
    })

    test('items.at(i) with a signal index emits `bf_at .Items .I`', () => {
      // Non-literal index — the inner expression goes through the
      // standard `emit(arg)` path, so any supported expression form
      // composes (signal call, prop access, arithmetic, etc.).
      const result = compileAndGenerate(`'use client'
import { createSignal } from '@barefootjs/client'
export function C() {
  const [items] = createSignal<string[]>([])
  const [i] = createSignal(0)
  return <div>el: {items().at(i())}</div>
}`)
      expect(result.template).toContain('bf_at .Items .I')
    })
  })

  describe('.slice lowering (#1448 Tier A)', () => {
    test('items.slice(1, 3).join(\' \') chains through bf_slice → bf_join', () => {
      // 2-arg form. The canonical Tier A fixture pins the two-arg
      // start-and-end shape since a lowering that only handled
      // single-arg `.slice(start)` would still pass `.slice(1)`
      // but fail here.
      const result = compileAndGenerate(`function A({ items }: { items: string[] }) {
  return <div>{items.slice(1, 3).join(' ')}</div>
}
export { A }`)
      expect(result.template).toContain('bf_join (bf_slice .Items 1 3) " "')
    })

    test('optional slice call lowers through bf_slice', () => {
      const adapter = new GoTemplateAdapter()
      const result = compileAndGenerate(`function A({ items }: { items: string[] }) {
  return <p>{items.slice?.(1).join(',')}</p>
}
export { A }`, adapter)
      expect(adapter.errors).toEqual([])
      expect(result.template).toContain('bf_join (bf_slice .Items 1) ","')
    })

    test('items.slice(start) emits the 1-arg form (no `end`)', () => {
      // 1-arg form. The Go helper's variadic `end ...int` parameter
      // distinguishes "absent" from "0"; the absent case slices to
      // length, the explicit `0` case slices to empty.
      const result = compileAndGenerate(`function A({ items }: { items: string[] }) {
  return <div>{items.slice(2).join(' ')}</div>
}
export { A }`)
      expect(result.template).toContain('bf_join (bf_slice .Items 2) " "')
    })
  })

  describe('.toLowerCase / .toUpperCase lowering (#1448 Tier A)', () => {
    test('value.toLowerCase() emits `bf_lower .Value`', () => {
      // Pre-#1448: parser refused `.toLowerCase` via
      // `UNSUPPORTED_METHODS` and surfaced BF101. The runtime's
      // `bf_lower` helper has been registered from a prior code
      // path; this PR wires the JS method name to it.
      const result = compileAndGenerate(`function A({ value }: { value: string }) {
  return <div>{value.toLowerCase()}</div>
}
export { A }`)
      expect(result.template).toContain('bf_lower .Value')
    })

    test('value.toUpperCase() emits `bf_upper .Value`', () => {
      // Mirrors toLowerCase — pre-existing `bf_upper` runtime
      // helper, JS method name wired at the adapter layer.
      const result = compileAndGenerate(`function A({ value }: { value: string }) {
  return <div>{value.toUpperCase()}</div>
}
export { A }`)
      expect(result.template).toContain('bf_upper .Value')
    })

    test('value.trim() emits `bf_trim .Value`', () => {
      // Pre-existing `bf_trim` (wraps `strings.TrimSpace`); only
      // adapter wiring is new.
      const result = compileAndGenerate(`function A({ value }: { value: string }) {
  return <div>[{value.trim()}]</div>
}
export { A }`)
      expect(result.template).toContain('bf_trim .Value')
    })
  })

  describe('.reverse / .toReversed lowering (#1448 Tier A)', () => {
    test('items.reverse().join(\' \') chains through bf_reverse → bf_join', () => {
      // `Array.prototype.reverse()` mutates the receiver in JS, but
      // in SSR template context the receiver is never observed,
      // so the helper returns a new slice. Composes with .join(' ')
      // to make the reversed order visible in the rendered output.
      const result = compileAndGenerate(`function A({ items }: { items: string[] }) {
  return <div>{items.reverse().join(' ')}</div>
}
export { A }`)
      expect(result.template).toContain('bf_join (bf_reverse .Items) " "')
    })

    test('items.toReversed().join(\' \') routes through the same helper', () => {
      // `.toReversed()` is the non-mutating sibling. Sharing a
      // lowering with `.reverse()` is fine in template context.
      const result = compileAndGenerate(`function A({ items }: { items: string[] }) {
  return <div>{items.toReversed().join(' ')}</div>
}
export { A }`)
      expect(result.template).toContain('bf_join (bf_reverse .Items) " "')
    })
  })

  describe('.concat lowering (#1448 Tier A)', () => {
    test('left.concat(right).join(\' \') chains through bf_concat → bf_join', () => {
      // Composition pin: the canonical Tier A fixture
      // (`packages/adapter-tests/fixtures/methods/array-concat.ts`)
      // composes `.concat(...).join(' ')` so the concatenation
      // result must be a real iterable (`[]any` from `bf_concat`),
      // not a stringified `[object Object]` from a wrong lowering.
      const result = compileAndGenerate(`function A({ left, right }: { left: string[]; right: string[] }) {
  return <div>{left.concat(right).join(' ')}</div>
}
export { A }`)
      expect(result.template).toContain('bf_join (bf_concat .Left .Right) " "')
    })
  })

  describe('.entries() / .keys() / .values() iteration shapes (#1448 Tier B)', () => {
    test('.entries().map(([i, v]) => ...) emits {{range $i, $v := .Items}}', () => {
      const result = compileAndGenerate(`function A({ items }: { items: string[] }) {
  return <ul>{items.entries().map(([i, v]) => <li key={i}>{i}: {v}</li>)}</ul>
}
export { A }`)
      expect(result.template).toContain('{{range $i, $v := .Items}}')
    })

    test('.keys().map(k => ...) emits {{range $k, $_ := .Items}}', () => {
      const result = compileAndGenerate(`function A({ items }: { items: string[] }) {
  return <ul>{items.keys().map(k => <li key={k}>{k}</li>)}</ul>
}
export { A }`)
      expect(result.template).toContain('{{range $k, $_ := .Items}}')
    })

    test('.values().map(v => ...) emits standard {{range $_, $v := .Items}}', () => {
      const result = compileAndGenerate(`function A({ items }: { items: string[] }) {
  return <ul>{items.values().map(v => <li key={v}>{v}</li>)}</ul>
}
export { A }`)
      expect(result.template).toContain('{{range $_, $v := .Items}}')
    })
  })
})

// =============================================================================
// #1448 Tier A — fixture-driven lowering pins
// =============================================================================
//
// Companion to the Mojo adapter's fixture-driven block (see
// `packages/adapter-mojolicious/src/__tests__/mojo-adapter.test.ts`).
// The conformance test suite above renders every fixture end-to-end
// through `go run` and compares HTML — strongest possible signal —
// but skips with `GoNotAvailableError` on hosts without Go installed.
// This block compiles each Tier A fixture's `source` through the
// adapter and pins the emitted helper-call substring directly on
// the Go template string. No `go run` needed; runs on every host.
//
// One row per Tier A method fixture from
// packages/adapter-tests/fixtures/methods/. Each PR in the Tier A
// stack appends its rows as the corresponding lowering lands.

import { fixture as arrayIncludesFixture } from '../../../adapter-tests/fixtures/methods/array-includes'
import { fixture as stringIncludesFixture } from '../../../adapter-tests/fixtures/methods/string-includes'
import { fixture as arrayIndexOfFixture } from '../../../adapter-tests/fixtures/methods/array-indexOf'
import { fixture as arrayLastIndexOfFixture } from '../../../adapter-tests/fixtures/methods/array-lastIndexOf'
import { fixture as arrayAtFixture } from '../../../adapter-tests/fixtures/methods/array-at'
import { fixture as arrayConcatFixture } from '../../../adapter-tests/fixtures/methods/array-concat'
import { fixture as arraySliceFixture } from '../../../adapter-tests/fixtures/methods/array-slice'
import { fixture as arraySliceCopyFixture } from '../../../adapter-tests/fixtures/methods/array-slice-copy'
import { fixture as arrayJoinDefaultFixture } from '../../../adapter-tests/fixtures/methods/array-join-default'
import { fixture as arrayAtDefaultFixture } from '../../../adapter-tests/fixtures/methods/array-at-default'
import { fixture as arrayConcatCopyFixture } from '../../../adapter-tests/fixtures/methods/array-concat-copy'
import { fixture as arrayReverseFixture } from '../../../adapter-tests/fixtures/methods/array-reverse'
import { fixture as arrayToReversedFixture } from '../../../adapter-tests/fixtures/methods/array-toReversed'
import { fixture as stringToLowerCaseFixture } from '../../../adapter-tests/fixtures/methods/string-toLowerCase'
import { fixture as stringToUpperCaseFixture } from '../../../adapter-tests/fixtures/methods/string-toUpperCase'
import { fixture as stringTrimFixture } from '../../../adapter-tests/fixtures/methods/string-trim'
// #1448 Tier B — string methods.
import { fixture as stringSplitFixture } from '../../../adapter-tests/fixtures/methods/string-split'
import { fixture as stringSplitLimitFixture } from '../../../adapter-tests/fixtures/methods/string-split-limit'
import { fixture as stringStartsWithFixture } from '../../../adapter-tests/fixtures/methods/string-startsWith'
import { fixture as stringStartsWithPositionFixture } from '../../../adapter-tests/fixtures/methods/string-startsWith-position'
import { fixture as stringEndsWithFixture } from '../../../adapter-tests/fixtures/methods/string-endsWith'
import { fixture as stringEndsWithPositionFixture } from '../../../adapter-tests/fixtures/methods/string-endsWith-position'
import { fixture as stringReplaceFixture } from '../../../adapter-tests/fixtures/methods/string-replace'
import { fixture as stringRepeatFixture } from '../../../adapter-tests/fixtures/methods/string-repeat'
import { fixture as stringPadStartFixture } from '../../../adapter-tests/fixtures/methods/string-padStart'
import { fixture as stringPadEndFixture } from '../../../adapter-tests/fixtures/methods/string-padEnd'
// #1448 Tier B — .sort / .toSorted fixtures.
import { fixture as arraySortFieldAscFixture } from '../../../adapter-tests/fixtures/methods/array-sort-field-asc'
import { fixture as arraySortFieldDescFixture } from '../../../adapter-tests/fixtures/methods/array-sort-field-desc'
import { fixture as arraySortPrimitiveFixture } from '../../../adapter-tests/fixtures/methods/array-sort-primitive'
import { fixture as arraySortLocaleFixture } from '../../../adapter-tests/fixtures/methods/array-sort-locale'
import { fixture as arraySortMultiKeyFixture } from '../../../adapter-tests/fixtures/methods/array-sort-multikey'
import { fixture as arraySortTernaryFixture } from '../../../adapter-tests/fixtures/methods/array-sort-ternary'
import { fixture as arrayToSortedFixture } from '../../../adapter-tests/fixtures/methods/array-toSorted'
// #1448 Tier B — .entries / .keys / .values iteration shapes.
import { fixture as arrayEntriesFixture } from '../../../adapter-tests/fixtures/methods/array-entries'
import { fixture as arrayKeysFixture } from '../../../adapter-tests/fixtures/methods/array-keys'
import { fixture as arrayValuesFixture } from '../../../adapter-tests/fixtures/methods/array-values'

describe('GoTemplateAdapter - keyed loop-child data-key (#1297, toggle-shared)', () => {
  // A keyed `.map` of a child component stamps each item's `data-key` from the
  // loop `key` expression, emitted on the child component's scope root —
  // matching Hono.
  // `List` is declared first so `compileToIR` (which picks the first IR)
  // returns the parent that owns the keyed loop.
  const source = `
"use client"
import { createSignal } from "@barefootjs/client"
type ItemProps = { label: string; defaultOn?: boolean }
export function List({ items }: { items: ItemProps[] }) {
  return <ul>{items.map((item) => <Item key={item.label} label={item.label} defaultOn={item.defaultOn} />)}</ul>
}
function Item(props: ItemProps) {
  const [on] = createSignal(props.defaultOn ?? false)
  return <div className="item">{on() ? props.label : ''}</div>
}
`
  test('Props carries a BfDataKey field', () => {
    const { types } = compileAndGenerate(source)
    expect(types).toContain('BfDataKey *string `json:"-"`')
  })

  test('loop-child init stamps BfDataKey from the loop key (item.Label)', () => {
    const { types } = compileAndGenerate(source)
    // `bf.RowKey` stringifies as `bf.String` does, not as `fmt.Sprint`: a
    // `number` key is a float64, which `fmt.Sprint` would spell `1.7e+12`.
    // It is a key even when empty.
    expect(types).toContain('[i].BfDataKey = bf.RowKey(item.Label)')
  })

  test('child component root emits data-key from BfDataKey', () => {
    const { template } = compileAndGenerate(source)
    // Space is inside the `{{if}}` so a non-keyed render adds nothing.
    expect(template).toContain('{{if .BfDataKey}} data-key="{{.BfDataKey}}"{{end}}')
  })
})

describe('GoTemplateAdapter - #1448 Tier A/B fixture-driven lowering pins', () => {
  const cases = [
    // The `.includes` fixtures sit at condition position
    // (`{cond ? 'yes' : 'no'}`), so the emit lands inside `{{if ...}}`.
    { fixture: arrayIncludesFixture,    expect: '{{if (bf_truthy (bf_includes .Items .Target))}}' },
    { fixture: stringIncludesFixture,   expect: '{{if (bf_truthy (bf_includes .Value .Needle))}}' },
    { fixture: arrayIndexOfFixture,     expect: 'bf_index_of .Items .Target' },
    { fixture: arrayLastIndexOfFixture, expect: 'bf_last_index_of .Items .Target' },
    // The literal `-1` lowers through `bf_neg 1` — Go template
    // doesn't accept literal negative numbers in prefix-call
    // positions. Pre-existing unary-emit pattern.
    { fixture: arrayAtFixture,          expect: 'bf_at .Items -1' },
    { fixture: arrayConcatFixture,      expect: 'bf_concat .Left .Right' },
    { fixture: arraySliceFixture,       expect: 'bf_slice .Items 1 3' },
    // #1448 full-arity — zero-arg defaults. `.slice()` → start 0 (full
    // copy); `.join()` → default `,` separator.
    { fixture: arraySliceCopyFixture,   expect: 'bf_slice .Items 0' },
    { fixture: arrayJoinDefaultFixture, expect: 'bf_join (.Items) ","' },
    // `.at()` → index 0; `.concat()` → the receiver (shallow copy).
    { fixture: arrayAtDefaultFixture,   expect: 'bf_at .Items 0' },
    { fixture: arrayConcatCopyFixture,  expect: 'bf_join (.Items) "|"' },
    { fixture: arrayReverseFixture,     expect: 'bf_reverse .Items' },
    // .toReversed shares the helper with .reverse — pinning both
    // routings catches a future divergence between them.
    { fixture: arrayToReversedFixture,  expect: 'bf_reverse .Items' },
    { fixture: stringToLowerCaseFixture,expect: 'bf_lower .Value' },
    { fixture: stringToUpperCaseFixture,expect: 'bf_upper .Value' },
    { fixture: stringTrimFixture,       expect: 'bf_trim .Value' },
    // #1448 Tier B — string → array. `.split(',')` lowers to
    // `bf_split`, here chained into `.join('|')` so the slice is
    // observable (`bf_join (bf_split .Value ",") "|"`).
    { fixture: stringSplitFixture,      expect: 'bf_split .Value ","' },
    { fixture: stringSplitLimitFixture, expect: 'bf_split .Value "," 2' },
    // #1448 Tier B — string → boolean at condition position, so the
    // emit lands inside `{{if ...}}`.
    { fixture: stringStartsWithFixture, expect: '{{if (bf_truthy (bf_starts_with .Value .Prefix))}}' },
    { fixture: stringStartsWithPositionFixture, expect: '{{if (bf_truthy (bf_starts_with .Value "world" 6))}}' },
    { fixture: stringEndsWithFixture,   expect: '{{if (bf_truthy (bf_ends_with .Value .Suffix))}}' },
    { fixture: stringEndsWithPositionFixture,   expect: '{{if (bf_truthy (bf_ends_with .Value "hello" 5))}}' },
    // #1448 Tier B — string → string, first-occurrence replace.
    { fixture: stringReplaceFixture,    expect: 'bf_replace .Value "o" "0"' },
    // #1448 Tier B — string → string, repeat n times.
    { fixture: stringRepeatFixture,     expect: 'bf_repeat .Value 3' },
    // #1448 Tier B — string → string, padded to a target width.
    { fixture: stringPadStartFixture,   expect: 'bf_pad_start .Value 5 "0"' },
    { fixture: stringPadEndFixture,     expect: 'bf_pad_end .Value 5 "."' },
    // #1448 Tier B — sort / toSorted. Both the standalone shapes and the
    // `.sort().map()` loop-hoist now lower through the evaluator (#2018 P1/P3):
    // the comparator body travels as serialized ParsedExpr to `bf_sort_eval`.
    { fixture: arraySortFieldAscFixture,  expect: 'bf_sort_eval .Items' },
    { fixture: arraySortFieldDescFixture, expect: 'bf_sort_eval .Items' },
    { fixture: arraySortPrimitiveFixture, expect: 'bf_sort_eval .Nums' },
    // localeCompare can't be evaluated, so it keeps the legacy `bf_sort` path
    // (both standalone and loop-hoist fall back).
    { fixture: arraySortLocaleFixture,    expect: 'bf_sort .Names "self" "" "string" "asc"' },
    // Multi-key (`||`-chain) here ends in a `localeCompare`, so the whole
    // comparator falls back to the structured `bf_sort` (one 4-string group
    // per comparison key, applied in priority order as tie-breakers).
    { fixture: arraySortMultiKeyFixture,  expect: 'bf_sort .Items "field" "Price" "numeric" "asc" "field" "Name" "string" "asc"' },
    // Relational-ternary comparator — a pure body, so it lowers via the
    // evaluator like the other field sorts.
    { fixture: arraySortTernaryFixture,   expect: 'bf_sort_eval .Items' },
    { fixture: arrayToSortedFixture,      expect: 'bf_sort_eval .Nums' },
    // #1448 Tier B — iteration shapes. These are loop-level
    // patterns (range binding order), not helper function calls.
    { fixture: arrayEntriesFixture,       expect: '{{range $i, $v := .Items}}' },
    { fixture: arrayKeysFixture,          expect: '{{range $k, $_ := .Items}}' },
    { fixture: arrayValuesFixture,        expect: '{{range $_, $v := .Items}}' },
  ]

  for (const { fixture, expect: expectedHelper } of cases) {
    test(`[${fixture.id}] lowers to \`${expectedHelper}\``, () => {
      const adapter = new GoTemplateAdapter()
      const result = compileJSX(fixture.source, `${fixture.id}.tsx`, { adapter })
      // No BF101 — the parser arm + adapter case took the call.
      expect(result.errors?.filter(e => e.code === 'BF101') ?? []).toEqual([])
      // ...and no BF102 — `.includes` lands at condition position so
      // a regression to the "Condition not supported" path would
      // surface here.
      expect(result.errors?.filter(e => e.code === 'BF102') ?? []).toEqual([])
      const template = result.files.find(f => f.path.endsWith('.tmpl'))?.content ?? ''
      expect(template).toContain(expectedHelper)
    })
  }
})

// =============================================================================
// #1448 — `/* @client */` escape hatch for STILL-UNSUPPORTED methods
// =============================================================================
//
// The catalogue in #1448 documents `/* @client */` as the universal
// workaround for any Array/String method shape the template adapters
// can't lower. This block pins that contract for the Go adapter: for
// every remaining unsupported entry, the BARE form must surface a
// BF021/BF101 build error (so the user is told to act), and wrapping
// the expression in `/* @client */` must clear that error and emit a
// client-only placeholder so the Go SSR pass renders valid template
// the client runtime fills at hydration.
//
// History (#1448 follow-up): the unsupported *string* methods used to
// be a silent footgun — bare `.startsWith` / `.repeat` / … lowered to
// a Go method-call expression (`{{.Name.StartsWith "a"}}`) that passed
// the adapter's gate with NO diagnostic, then exploded at `go run`
// time with `can't evaluate field StartsWith in type string`. They are
// now listed in `UNSUPPORTED_METHODS`, so `isSupported` refuses them
// and `convertExpressionToGo` records BF101 — the same treatment the
// unsupported array methods already got. These tests pin that parity.
describe('GoTemplateAdapter - #2018 reduce via the evaluator', () => {
  // A standalone `.reduce(fn, init)` now lowers through the evaluator: the
  // reducer body is serialized to ParsedExpr JSON and folded by `bf_reduce_eval`.
  // The body carries the JS field name (`x.id`); the runtime field reader
  // (`getFieldValue`) resolves it case-variantly against the Go struct field
  // (`ID`) at render time, so no compile-time capitalisation is needed (the
  // former #1728 initialism gotcha is moot on this path).
  test('reduce over a field lowers to bf_reduce_eval with the serialized body', () => {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
function C({ items }: { items: { id: number }[] }) {
  return <div>{items.reduce((sum, x) => sum + x.id, 0)}</div>
}
export { C }
`, adapter)
    const template = adapter.generate(ir).template ?? ''
    expect(template).toContain('bf_reduce_eval .Items')
    // The seed is threaded through bf_number; the body is the serialized tree.
    expect(template).toContain('(bf_number "0")')
  })
})

describe('GoTemplateAdapter - #1448 Tier C .flat(depth?)', () => {
  function emitFlat(expr: string): string {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
function C({ rows }: { rows: number[][] }) {
  return <div>{${expr}}</div>
}
export { C }
`, adapter)
    return adapter.generate(ir).template ?? ''
  }

  test('.flat() emits bf_flat with default depth 1', () => {
    expect(emitFlat('rows.flat()')).toContain('bf_flat .Rows 1')
  })

  test('.flat(2) emits the explicit depth', () => {
    expect(emitFlat('rows.flat(2)')).toContain('bf_flat .Rows 2')
  })

  test('.flat(Infinity) emits the -1 full-depth sentinel', () => {
    expect(emitFlat('rows.flat(Infinity)')).toContain('bf_flat .Rows -1')
  })
})

describe('GoTemplateAdapter - #2075 searchParams()-derived memo constructor', () => {
  // A memo derived from the createSearchParams() env signal SSR-computes in
  // the generated constructor from the canonical `in.SearchParams` reader —
  // including under a local alias. `Get` returns "" for an absent key, so
  // the `??` default fires on "" — the same documented `?? → or` divergence
  // as the template-position lowering.
  test('computes an aliased `?? default` derived memo from in.SearchParams', () => {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
'use client'
import { createMemo, createSearchParams } from '@barefootjs/client'
export function SortStatus() {
  const [sp] = createSearchParams()
  const sort = createMemo(() => sp().get('sort') ?? 'date')
  return <p>sort: {sort()}</p>
}
`, adapter)
    const { types } = adapter.generate(ir)
    expect(types).toContain(
      'Sort: func() string { if v := in.SearchParams.Get("sort"); v != "" { return v }; return "date" }(),',
    )
  })

  test('computes a bare env read memo from in.SearchParams', () => {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
'use client'
import { createMemo, createSearchParams } from '@barefootjs/client'
export function QueryEcho() {
  const [searchParams] = createSearchParams()
  const q = createMemo(() => searchParams().get('q'))
  return <p>{q()}</p>
}
`, adapter)
    const { types } = adapter.generate(ir)
    expect(types).toContain('Q: in.SearchParams.Get("q"),')
  })

  // #2075 residual: a LIST-valued memo (`.filter(arrow)` over a props array)
  // chained off the env-derived `tag` memo — the `search-params-derived-filter`
  // shared fixture's shape. The field is `[]any` (not the misclassified `bool`
  // the `/=>\s*!/` heuristic used to produce from the predicate's `!tag()`),
  // and the constructor seeds it via `bf.FilterEval`, whose serialized
  // predicate JSON is embedded (escaped) in the Go string literal.
  test('computes a list-filter memo chained off a searchParams()-derived memo via bf.FilterEval', () => {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
'use client'
import { createMemo, createSearchParams } from '@barefootjs/client'
export function TaggedList(props: { items: { title: string; tags: string[] }[] }) {
  const [searchParams] = createSearchParams()
  const tag = createMemo(() => searchParams().get('tag') ?? '')
  const visible = createMemo(() => props.items.filter((p) => !tag() || p.tags.includes(tag())))
  return <ul>{visible().map((p) => <li key={p.title}>{p.title}</li>)}</ul>
}
`, adapter)
    const { types } = adapter.generate(ir)
    expect(types).toContain('Visible []any')
    expect(types).toContain('Visible: bf.FilterEval(in.Items,')
    // The predicate JSON is escaped inside a Go double-quoted string literal,
    // so assert on the substring that survives escaping (backslash-escaped
    // quotes around the JSON keys/values).
    expect(types).toContain('\\"method\\":\\"includes\\"')
  })

  // #2077 review finding 3: `tag` (an earlier sibling the `visible` filter's
  // predicate closes over) used to be recomputed verbatim a second time
  // inline in `visible`'s `bf.FilterEval` env map — the same
  // `in.SearchParams.Get("tag")` expression emitted twice in the constructor.
  // It's now hoisted to a shared local before the `return`, referenced by
  // BOTH the `Tag:` field and the env-map entry.
  test('hoists the earlier sibling memo instead of duplicating its expression', () => {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
'use client'
import { createMemo, createSearchParams } from '@barefootjs/client'
export function TaggedList(props: { items: { title: string; tags: string[] }[] }) {
  const [searchParams] = createSearchParams()
  const tag = createMemo(() => searchParams().get('tag') ?? '')
  const visible = createMemo(() => props.items.filter((p) => !tag() || p.tags.includes(tag())))
  return <ul>{visible().map((p) => <li key={p.title}>{p.title}</li>)}</ul>
}
`, adapter)
    const { types } = adapter.generate(ir)
    expect(types).toContain('var memoTag string =')
    expect(types).toContain('Tag: memoTag,')
    expect(types).toContain('"tag": memoTag')
    // The multi-token `Get("tag")` expression appears exactly once in the
    // whole constructor — the hoisted local, not a second inline copy.
    expect(types.split('in.SearchParams.Get("tag")').length).toBe(2)
  })
})

describe('GoTemplateAdapter - env-derived memo sourced from the SSR seed plan (Package I)', () => {
  // `CompileState.ssrSeedPlan` (and `envSignalReadersByLocal` derived from it)
  // is now the single authority for env-reader recognition. `compileToIR`
  // JSON-round-trips the IR like the conformance harness. Go looks up the
  // runtime reader from the serialized descriptor's key.
  // Pins that the env-derived memo constructor still SSR-computes through
  // that re-resolution instead of silently falling back to a zero value.
  test('computes an env-derived memo constructor through the JSON-round-tripped ssrSeedPlan', () => {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
'use client'
import { createMemo, createSearchParams } from '@barefootjs/client'
export function QueryEcho() {
  const [searchParams] = createSearchParams()
  const q = createMemo(() => searchParams().get('q'))
  return <p>{q()}</p>
}
`, adapter)
    const { types } = adapter.generate(ir)
    expect(types).toContain('Q: in.SearchParams.Get("q"),')
  })
})

describe('GoTemplateAdapter - widened SSR seed plan steps', () => {
  test.each([
    { templateValue: '', serverRead: false },
    { templateValue: 'data-value={value()}', serverRead: true },
  ])('consumes the authored widened plan with serverRead=$serverRead', ({ templateValue, serverRead }) => {
    const adapter = new GoTemplateAdapter()
    const generate = spyOn(adapter, 'generate')
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
const DATA = [{ id: 1 }]
export function Seed(props: { enabled: boolean }) {
  const [value] = createSignal(props.enabled ? DATA[0].id : 2)
  return <button ${templateValue} onClick={() => console.log(value())}>Read</button>
}
`, 'seed.tsx', { adapter })
    const ir = generate.mock.calls[0]?.[0]
    const sharedStep = ir?.metadata.ssrSeedPlan?.steps.find(step => step.name === 'value')
    expect(sharedStep).toMatchObject({ kind: 'derived', widened: true, serverRead })

    expect(adapter['state'].ssrSeedPlan.steps.find(step => step.name === 'value')).toEqual(sharedStep)
    expect(result.errors).toEqual([])
    if (serverRead) expect(adapter.serverValueSettlements.get('Seed.signal:value')?.outcome).toBe('lowered')
  })
})

describe('GoTemplateAdapter - #2077 review sibling-memo recursion guard', () => {
  // Finding 1: mutually-referencing memos (each resolving the other as a
  // filter-arm free var, or as a bare-getter ternary condition) used to
  // recurse without bound and blow the compiler's call stack
  // (`RangeError: Maximum call stack size exceeded`, verified by probe before
  // the fix). The cycle/declaration-order guard makes both directions fall
  // back to the field's Go zero value instead of throwing.
  test('mutual filter-arm memos compile without throwing and fall back to zero values', () => {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
'use client'
import { createMemo } from '@barefootjs/client'
export function C(props: { items: { title: string }[] }) {
  const a = createMemo(() => props.items.filter((x) => Boolean(b())))
  const b = createMemo(() => props.items.filter((x) => Boolean(a())))
  return <ul>{a().map((p) => <li key={p.title}>{p.title}</li>)}</ul>
}
`, adapter)
    let types = ''
    expect(() => { types = adapter.generate(ir).types }).not.toThrow()
    expect(types).toContain('A []any')
    expect(types).toContain('B []any')
    // Neither memo can resolve the OTHER as a free var (order rules out both
    // directions at once — `a` can't see `b` because `b` is declared later,
    // and vice versa), so `a`'s own computation falls back to the `[]any`
    // zero value (hoisted since `b` references it), and `b`'s free-var
    // resolution of `a` reuses that hoisted zero-valued local.
    expect(types).toContain('var memoA []any = nil')
    expect(types).toContain('A: memoA,')
    expect(types).toContain('B: bf.FilterEval(in.Items,')
    expect(types).toContain('map[string]any{"a": memoA}')
  })

  test('mutual ternary memos compile without throwing and report the uncomputable server read', () => {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
'use client'
import { createMemo } from '@barefootjs/client'
export function C() {
  const a = createMemo(() => (b() ? 'A' : 'Z'))
  const b = createMemo(() => (a() ? 'B' : 'Y'))
  return <p>{a()}{b()}</p>
}
`, adapter)
    let types = ''
    expect(() => { types = adapter.generate(ir).types }).not.toThrow()
    expect(types).toContain('A: "",')
    expect(types).not.toContain('B: "",')
    expect(adapter.errors).toContainEqual(expect.objectContaining({ code: 'BF101', loc: ir.metadata.memos[1].loc }))
  })

  test('self-referencing filter-arm memo compiles without throwing', () => {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
'use client'
import { createMemo } from '@barefootjs/client'
export function C(props: { items: { title: string }[] }) {
  const a = createMemo(() => props.items.filter((x) => Boolean(a())))
  return <ul>{a().map((p) => <li key={p.title}>{p.title}</li>)}</ul>
}
`, adapter)
    let types = ''
    expect(() => { types = adapter.generate(ir).types }).not.toThrow()
    expect(types).toContain('A: nil,')
  })

  test('self-referencing ternary memo compiles without throwing', () => {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
'use client'
import { createMemo } from '@barefootjs/client'
export function C() {
  const a = createMemo(() => (a() ? 'A' : 'Z'))
  return <p>{a()}</p>
}
`, adapter)
    let types = ''
    expect(() => { types = adapter.generate(ir).types }).not.toThrow()
    expect(types).toContain('A: "",')
  })
})

describe('GoTemplateAdapter - #2073 value-producing .map(cb)', () => {
  function emitMap(expr: string): string {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
function C({ tags, users }: { tags: string[]; users: { name: string }[] }) {
  return <div>{${expr}}</div>
}
export { C }
`, adapter)
    return adapter.generate(ir).template ?? ''
  }

  // The blog-showcase shape (#1938/#1939): a value-returning `.map` (string
  // projection, not JSX) lowers through the evaluator — `bf_map_eval` projects
  // each element (no flatten) and composes through `bf_join`. (Like the
  // flatMap pins below, the projection JSON's quotes are backslash-escaped in
  // the Go-template string; the JSON itself is verified by the render
  // conformance fixtures + the runtime TestMapEval.)
  test('.map(t => `#${t}`).join(" ") emits bf_map_eval composed into bf_join', () => {
    const t = emitMap("tags.map(t => `#${t}`).join(' ')")
    expect(t).toContain('bf_join (bf_map_eval .Tags')
  })

  test('.map(u => u.name) emits bf_map_eval with the receiver', () => {
    const t = emitMap("users.map(u => u.name).join(', ')")
    expect(t).toContain('bf_map_eval .Users')
  })

  // The function-reference `.map(format)` case is now covered cross-adapter
  // by the `array-map-function-reference` shared fixture — `format` resolves
  // to its declaration (#2206) and the fixture compiles clean rather than
  // refusing with BF101.
})

describe('GoTemplateAdapter - #1448 Tier C .flatMap(field projection)', () => {
  function emitFlatMap(expr: string): string {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
function C({ rows }: { rows: { a: string; b: string; tags: string[] }[] }) {
  return <div>{${expr}}</div>
}
export { C }
`, adapter)
    return adapter.generate(ir).template ?? ''
  }

  // #2018 P3: `.flatMap(proj)` lowers through the evaluator — the projection
  // body serializes to ParsedExpr JSON and `bf_flat_map_eval` flattens the
  // results one level. The raw (lowercase) field name travels in the JSON; the
  // runtime field reader resolves it case-insensitively against Go data.
  // (The serialized projection JSON is embedded in a Go-template double-quoted
  // string — its quotes are backslash-escaped — so these pins assert the helper
  // + receiver; the projection JSON itself is verified by the render
  // conformance fixtures + the runtime TestFlatMapEval.)
  test('.flatMap(i => i.field) emits bf_flat_map_eval', () => {
    expect(emitFlatMap('rows.flatMap(i => i.tags).join(" ")')).toContain('bf_flat_map_eval .Rows')
  })

  test('.flatMap(i => i) emits bf_flat_map_eval (self projection)', () => {
    expect(emitFlatMap('rows.flatMap(i => i).join(" ")')).toContain('bf_flat_map_eval .Rows')
  })

  test('.flatMap(i => [i.a, i.b]) emits bf_flat_map_eval (array-literal projection)', () => {
    expect(emitFlatMap('rows.flatMap(i => [i.a, i.b]).join(" ")')).toContain('bf_flat_map_eval .Rows')
  })

  // (#2018 P5) A tuple with a string-literal element lowers the same way: the
  // whole array-literal body serializes and `bf_flat_map_eval` evaluates it per
  // item, so a non-member element no longer refuses (it did under the structured
  // `bf_flat_map_tuple` catalogue).
  test('.flatMap(i => [i.name, "x"]) emits bf_flat_map_eval (literal element)', () => {
    expect(emitFlatMap('rows.flatMap(i => [i.name, "x"]).join(" ")')).toContain('bf_flat_map_eval .Rows')
  })
})

describe('GoTemplateAdapter - #1448 @client escape hatch (unsupported methods)', () => {
  // Compile a single expression placed in `<div>` text position, with
  // and without the directive, and return both the build errors and
  // the emitted template.
  function emit(expr: string, client: boolean) {
    const marker = client ? '/* @client */ ' : ''
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"
export function C() {
  const [items, setItems] = createSignal<{ name: string; n: number; tags: string[] }[]>([])
  const [name, setName] = createSignal("x")
  const myCmp = (a: { n: number }, b: { n: number }) => a.n - b.n
  return <div>{${marker}${expr}}</div>
}
`, adapter)
    const template = adapter.generate(ir).template ?? ''
    return { errors: adapter.errors ?? [], template }
  }

  // Same shape but the expression is a `.map()` chain that renders a
  // loop (sort follow-ups land here). The client placeholder is a
  // loop comment rather than a text comment.
  function emitLoop(chain: string, client: boolean) {
    const marker = client ? '/* @client */ ' : ''
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"
export function C() {
  const [items, setItems] = createSignal<{ name: string; n: number }[]>([])
  const myCmp = (a: { n: number }, b: { n: number }) => a.n - b.n
  return <ul>{${marker}${chain}}</ul>
}
`, adapter)
    const template = adapter.generate(ir).template ?? ''
    return { errors: adapter.errors ?? [], template }
  }

  // Unsupported methods that surface as BF101 at build time: Tier C
  // array methods + Tier B/C string methods. `badEmit` is the invalid
  // Go fragment that must NOT survive into the template (the pre-fix
  // silent-footgun output for the string rows).
  const unsupported: Array<{ name: string; expr: string; badEmit: string }> = [
    // Tier C array methods. The arithmetic-fold `.reduce(fn, init)`
    // catalogue now lowers (pinned in the positive reduce-* fixtures);
    // the no-initial-value form stays refused — JS throws on an empty
    // array there, which a template can't mirror.
    { name: 'reduce (no init)', expr: `items().reduce((a, b) => a + b.n)`, badEmit: '.Reduce' },
    // (#2018 P5) The literal-element tuple `.flatMap(i => [i.name, "x"])` now
    // lowers through the evaluator (`bf_flat_map_eval` serializes the array-
    // literal body and flattens), so it is no longer refused — pinned positively
    // in the `.flatMap` describe block alongside the `[i.a, i.b]` form.
    // Lowered methods whose MEANINGFUL extra argument isn't lowered yet
    // (#1448): the `fromIndex` of `.includes`/`.indexOf`/`.lastIndexOf`
    // and the variadic `.concat`. The parser refuses these (silently
    // dropping the arg would change the result) rather than emitting a
    // render-crashing `.Includes` / `.Concat` field access. (The
    // zero-arg defaults `.join()`/`.slice()` and JS-ignored trailing
    // args like `.trim(1)` are accepted — pinned in the positive blocks.)
    { name: 'includes (2-arg fromIndex)', expr: `items().includes("a", 1)`, badEmit: '.Includes' },
    { name: 'concat (variadic)', expr: `items().concat(items(), items())`, badEmit: '.Concat' },
    // Tier B/C string methods — previously slipped through with no
    // diagnostic; now gated by `UNSUPPORTED_METHODS`. The full Tier B
    // string set (`split`, `startsWith`, `endsWith`, `replace`,
    // `repeat`, `padStart`, `padEnd`) has since landed its full-arity
    // lowering and moved to the positive fixture-pin block above. The
    // regex-pattern `replace` form is pinned separately below; `charAt`
    // is Tier C and stays refused entirely.
    { name: 'charAt', expr: `name().charAt(0)`, badEmit: '.Name.CharAt' },
  ]
  for (const { name, expr, badEmit } of unsupported) {
    test(`.${name}: bare raises BF101, @client clears it + emits client placeholder`, () => {
      const bare = emit(expr, false)
      expect(bare.errors.some(e => e.code === 'BF101')).toBe(true)
      // The unlowerable method call must NOT leak into the template;
      // the adapter degrades to a safe empty slot alongside the error.
      expect(bare.template).not.toContain(badEmit)

      const guarded = emit(expr, true)
      expect(guarded.errors).toEqual([])
      // Slot unification Step B: this expression is the `<div>`'s only,
      // non-adjacent child, so `client-only-elision.ts` elides its marker
      // pair entirely — no `bfTextStart`/`bfTextEnd` reaches the SSR
      // template at all (empty at SSR either way; the client's claim plan
      // creates the missing Text node from `elidedPath` alone).
      expect(guarded.template).not.toContain('bfTextStart')
      expect(guarded.template).not.toContain('bfTextEnd')
      expect(guarded.template).not.toContain(badEmit)
    })
  }

  // The diagnostic's `suggestion.message` is shaped by `isSupported`'s
  // `selfContained` flag: reasons that already spell out the fix are shown
  // as-is, while low-level parser reasons still get the adapter's generic
  // "Options" remediation appended so users never lose actionable steps.
  function suggestionFor(expr: string): string {
    const { errors } = emit(expr, false)
    const e = errors.find(e => e.code === 'BF101' || e.code === 'BF102')
    return e?.suggestion?.message ?? ''
  }

  test('self-contained reason is shown without the generic Options block', () => {
    // Generic unsupported-method reason already carries the remedy.
    const msg = suggestionFor('items().reduce((a, b) => a + b.n)')
    expect(msg).toContain('no SSR')
    expect(msg).not.toContain('Options:')
  })

  test('tailored forEach reason keeps its own guidance, no Options block', () => {
    const msg = suggestionFor('items().forEach(x => x)')
    expect(msg).toContain("'.map(")
    // The forEach message deliberately steers away from @client; the
    // generic Options block (which re-suggests it) must not be appended.
    expect(msg).not.toContain('Options:')
    expect(msg).not.toContain('@client')
  })

  test('low-level reason still gets the actionable Options block appended', () => {
    // `typeof` has no structured remedy reason → users must keep the
    // generic next steps (regression guard for #1730 review).
    const msg = suggestionFor('typeof items()')
    expect(msg).toContain('Options:')
    expect(msg).toContain('@client')
  })

  // Predicate-level use of an unsupported string method also fails the
  // build loudly (intended): a `.filter(t => t.name.charAt(0) === "a")`
  // whose predicate calls one of the gated methods now refuses the whole
  // loop with BF101 (via the shared `isSupported` predicate gate in
  // jsx-to-ir) rather than lowering to a broken `.CharAt` inside the
  // range. Pinning this so the loud-failure contract can't silently
  // regress back to the old emit-broken-template behaviour. (`charAt`
  // is a Tier C method that stays refused — earlier this test used
  // `startsWith`, which has since landed its Tier B lowering.)
  test('unsupported string method inside a .filter() predicate raises BF101', () => {
    const result = compileJSX(`
"use client"
import { createSignal } from "@barefootjs/client"
export function C() {
  const [items, setItems] = createSignal<{ name: string }[]>([])
  return <ul>{items().filter(t => t.name.charAt(0) === "a").map(t => <li key={t.name}>{t.name}</li>)}</ul>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter() })
    expect(result.errors?.some(e => e.code === 'BF101')).toBe(true)
  })

  // The string-pattern form of `.replace` lowers (#1448 Tier B), but
  // the regex-pattern form stays refused with BF101 — the Perl `s///`
  // vs Go `regexp.ReplaceAllString` flavour gap is the open design
  // question. Pinning the refusal so the string-form lowering can't
  // accidentally start emitting a broken `.Replace` for the regex form.
  test('regex-pattern .replace raises BF101 (string-pattern form is lowered)', () => {
    const result = compileJSX(`
function C({ value }: { value: string }) {
  return <div>{value.replace(/o/g, "0")}</div>
}
export { C }
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter() })
    expect(result.errors?.some(e => e.code === 'BF101')).toBe(true)
    const template = result.files?.find(f => f.path.endsWith('.tmpl'))?.content ?? ''
    expect(template).not.toContain('.Replace')
  })

  // Tier B `.sort` / `.toSorted` follow-ups still refused with BF021.
  const unsupportedSort: Array<[string, string]> = [
    ['localeCompare locale/options arg', `items().toSorted((a, b) => a.name.localeCompare(b.name, "ja", { numeric: true })).map(x => <li key={x.name}>{x.name}</li>)`],
  ]
  for (const [label, chain] of unsupportedSort) {
    test(`sort follow-up (${label}): bare raises BF021, @client clears it`, () => {
      const bare = compileJSX(`
"use client"
import { createSignal } from "@barefootjs/client"
export function C() {
  const [items, setItems] = createSignal<{ name: string; n: number }[]>([])
  const myCmp = (a: { n: number }, b: { n: number }) => a.n - b.n
  return <ul>{${chain}}</ul>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter() })
      expect(bare.errors?.some(e => e.code === 'BF021')).toBe(true)

      const guarded = emitLoop(chain, true)
      expect(guarded.errors).toEqual([])
      // Client-only loop → `{{bfComment "loop:lN"}}…{{bfComment "/loop:lN"}}`.
      expect(guarded.template).toMatch(/bfComment "loop:l\d+"/)
    })
  }

  // #2090: a function-reference comparator (`.toSorted(myCmp)`, `myCmp` a
  // same-file const arrow) now resolves through the analyzer's scope
  // machinery and compiles — no BF021, and the sort lowers exactly like an
  // inline comparator (`bf_sort` / `bf_sort_eval` group in the template).
  test('sort follow-up (function-reference comparator): resolves and compiles without BF021', () => {
    const chain = `items().toSorted(myCmp).map(x => <li key={x.name}>{x.name}</li>)`
    const result = emitLoop(chain, false)
    expect(result.errors).toEqual([])
    expect(result.template).toMatch(/bf_sort/)
  })

  // End-to-end proof via `go run`: the `@client` form renders an empty,
  // render-safe placeholder. Before slot unification Step B this was a
  // claimed 'text' slot marker pair, `<!--bf:sN--><!--/-->` (A3). Step B's
  // `client-only-elision.ts` now elides that pair for exactly this shape
  // — a `/* @client */` text expression that is a `<div>`'s only,
  // non-adjacent child, outside any loop/conditional — since the SSR
  // width is deterministically zero, so the `<div>` renders with no
  // marker at all; the client's claim plan creates the missing Text node
  // from the compiled `elidedPath` alone at hydration (verified in the
  // `.tmpl`-level test above via `not.toContain('bfTextStart'/'bfTextEnd')`;
  // this test is the real-render proof of the same claim). The bare form
  // is caught at build with BF101 and degrades to an empty, render-safe
  // slot (no more `can't evaluate field …` crash), so we assert the build
  // error rather than a render crash. Skipped on hosts without Go.
  test('e2e: @client renders placeholder; bare is caught at build with BF101', async () => {
    // Uses the Tier C `charAt` (still refused) — earlier this test used
    // `repeat`, which has since landed its #1448 Tier B lowering.
    const bare = emit(`name().charAt(0)`, false)
    expect(bare.errors.some(e => e.code === 'BF101')).toBe(true)

    try {
      const html = await renderGoTemplateComponent({
        source: `
"use client"
import { createSignal } from "@barefootjs/client"
export function C() {
  const [name, setName] = createSignal("hello")
  return <div>{/* @client */ name().charAt(0)}</div>
}
`.trimStart(),
        adapter: new GoTemplateAdapter(),
      })
      // Slot unification Step B: no marker pair reaches SSR output for
      // this eligible shape — the `<div>` renders fully empty.
      expect(html).not.toContain('<!--bf:s0-->')
      expect(html).not.toContain('<!--/-->')
      expect(html).toMatch(/<div[^>]*bf="s1"><\/div>/)
    } catch (err) {
      if (err instanceof GoNotAvailableError) {
        console.log('Skipping #1448 @client e2e: go command not found')
        return
      }
      throw err
    }
  })
})

// =============================================================================
// #1966 — `/* @client */` defers ATTRIBUTE bindings (not just child/text)
// =============================================================================
//
// Before #1966 the directive was honoured for JSX child/text expressions
// but silently ignored on attribute initializers: a Go-unsupported
// predicate in `data-x={/* @client */ pred(x)}` still got lowered, raising
// BF101/BF102 even though the author had explicitly opted out of SSR. That
// made the BF102 remediation ("defer it with /* @client */") misleading for
// attribute-only reactive state (the Calendar case in #1467 / PR #1965).
//
// The fix carries the existing `attr.clientOnly` flag (already set in
// jsx-to-ir, already honoured by the client-JS reactive-attribute path —
// CSR template omits the attr and a mount effect sets it) through to the
// adapter: `renderAttributes` skips SSR emission for `clientOnly` attrs, so
// the unsupported-expression lowering is never reached.
describe('GoTemplateAdapter - #1966 @client defers attribute bindings', () => {
  function compileAttr(attrExpr: string) {
    const adapter = new GoTemplateAdapter()
    const result = compileJSX(`
"use client"
import { createSignal } from "@barefootjs/client"
export function C() {
  const [sel] = createSignal(0)
  const [s] = createSignal("a")
  const pred = (n: number) => sel() === n
  return <div data-x={${attrExpr}}>hi</div>
}
`.trimStart(), 'test.tsx', { adapter })
    const template = result.files?.find(f => f.path.endsWith('.tmpl'))?.content ?? ''
    return { errors: result.errors ?? [], template }
  }

  test('Go-lowerable predicate: bare emits data-x; @client omits it from SSR', () => {
    // `sel() === 1` lowers to `{{eq .Sel 1}}`, so the bare form is valid
    // Go and emits the attribute — the directive is what removes it.
    const bare = compileAttr('pred(1)')
    expect(bare.errors).toEqual([])
    expect(bare.template).toContain('data-x=')

    const deferred = compileAttr('/* @client */ pred(1)')
    expect(deferred.errors).toEqual([])
    // Server omits the attribute; the client patches it on hydrate.
    expect(deferred.template).not.toContain('data-x')
  })

  test('Go-unsupported predicate: bare raises BF101; @client clears it and omits the attr', () => {
    const bare = compileAttr('/[0-9]/.test(s())')
    expect(bare.errors.some(e => e.code === 'BF101' || e.code === 'BF102')).toBe(true)

    const deferred = compileAttr('/* @client */ /[0-9]/.test(s())')
    // No BF101/BF102 — the lowering is never reached for a deferred attr.
    expect(deferred.errors).toEqual([])
    expect(deferred.template).not.toContain('data-x')
  })

  test('@client attribute inside a keyed .map() loop body is also deferred', () => {
    const adapter = new GoTemplateAdapter()
    // `days` is signal-backed (not a bare function-scope local) so the loop
    // array itself resolves to a real `.Days []Day` field — a plain
    // `const days: Day[] = [...]` array-of-objects local has no such backing
    // (the Go adapter only binds a STRING-derived function-scope const as a
    // field; #2087's `renderLoop` BF101 check now catches that case loudly
    // instead of emitting a template that references a nonexistent field).
    // This test's actual subject is the `/* @client */` attribute deferral
    // inside a loop body, which is orthogonal to how the array is sourced.
    const result = compileJSX(`
"use client"
import { createSignal } from "@barefootjs/client"
type Day = { n: number }
export function C() {
  const [sel] = createSignal(0)
  const pred = (d: Day) => sel() === d.n
  const [days] = createSignal<Day[]>([{ n: 1 }, { n: 2 }])
  return (
    <div>
      {days().map((day: Day) => (
        <div key={day.n} data-x={/* @client */ pred(day)}>cell</div>
      ))}
    </div>
  )
}
`.trimStart(), 'test.tsx', { adapter })
    const template = result.files?.find(f => f.path.endsWith('.tmpl'))?.content ?? ''
    expect(result.errors ?? []).toEqual([])
    // The loop still renders (the array is signal-backed) but the deferred
    // attribute is absent from the emitted `<div>` cell.
    expect(template).toContain('range')
    expect(template).not.toContain('data-x')
  })
})

// #2087: the shared `isSupported` gate (expression-parser.ts, `logical` case)
// now admits an EMPTY object-literal fallback (`x ?? {}`) as `??`'s right
// operand — needed for the chart UI component's `<ChartConfigContext.Provider
// value={{ config: props.config ?? {} }}>`. Every other template adapter has
// a native `{}` dict/hashref to emit for this shape; Go's `text/template` has
// none, so `GoTemplateAdapter.objectLiteral` is the one place left to refuse
// it — self-reporting BF101 (the shared gate no longer does, since it now
// considers the expression supported) and falling back to the safe `""`
// sentinel so the emitted action stays valid Go template syntax.
describe('GoTemplateAdapter - #2087 empty object-literal `?? {}` fallback', () => {
  test('an empty object literal in a structured condition keeps its printed grouping', () => {
    const { template } = compileAndGenerate(`
export function C(props: { config?: Record<string, string> }) {
  return <div>{(props.config ?? {}) ? 'yes' : 'no'}</div>
}`)
    expect(template).toContain('(bf_arr ({}))')
  })

  test('a value-position `?? {}` (outside a Provider) raises BF101 and still emits a syntactically valid template', () => {
    const adapter = new GoTemplateAdapter()
    const result = compileJSX(`
"use client"
type Props = { config?: Record<string, string> }
export function C(props: Props) {
  return <div>{props.config ?? {}}</div>
}
`.trimStart(), 'test.tsx', { adapter })
    expect(result.errors).toContainEqual(expect.objectContaining({ code: 'BF101', message: 'Expression not supported: ({})' }))
    const template = result.files?.find(f => f.path.endsWith('.tmpl'))?.content ?? ''
    // The empty string gives the nullish fallback a valid Go template operand.
    expect(template).toContain('{{bf_text (index (or (bf_keep_nonnil .Config) (bf_arr "")) 0)}}')
    expect(template).not.toContain('UNSUPPORTED')
  })

  test('the chart shape — a Provider value member falling back to `?? {}` — compiles clean with no BF101', () => {
    const adapter = new GoTemplateAdapter()
    const result = compileJSX(`
"use client"
import { createContext, useContext } from "@barefootjs/client"
type ChartConfig = Record<string, string>
const Ctx = createContext<{ config: ChartConfig }>({ config: {} })
function Consumer() {
  const ctx = useContext(Ctx)
  return <span>{ctx.config.label ?? "none"}</span>
}
type Props = { config?: ChartConfig }
export function C(props: Props) {
  return (
    <div>
      <Ctx.Provider value={{ config: props.config ?? {} }}>
        <Consumer />
      </Ctx.Provider>
    </div>
  )
}
`.trimStart(), 'test.tsx', { adapter })
    // The object-literal provider value never reaches `objectLiteral` (it's
    // handled structurally by `extendProviderContext` /
    // `providerObjectValueToGoMap` instead), so no BF101 fires here — matching
    // the `ui/compat.lock.json` `chart` × `go-template` `ok: true` entry.
    expect(result.errors ?? []).toEqual([])
  })

  test('#2087: an object-shaped createContext default lowers the consumer field to a map, and the Provider bakes a matching Go map into the child constructor call', () => {
    // Mirrors the real cross-component wiring `renderGoTemplateComponent` does
    // (`registerChildComponentShape` for every sibling before the parent's
    // types/template are generated) — a bare `compileJSX` multi-component
    // compile never calls that hook, so it can't show the Provider→consumer
    // binding this test pins.
    const source = `
"use client"
import { createContext, useContext } from "@barefootjs/client"
type ChartConfig = Record<string, string>
const Ctx = createContext<{ config: ChartConfig }>({ config: {} })
function Consumer() {
  const ctx = useContext(Ctx)
  return <span>{ctx.config.label ?? "none"}</span>
}
type Props = { config?: ChartConfig }
export function Root(props: Props) {
  return (
    <div>
      <Ctx.Provider value={{ config: props.config ?? {} }}>
        <Consumer />
      </Ctx.Provider>
    </div>
  )
}
`.trimStart()

    const consumerCtx = analyzeComponent(source, 'test.tsx', 'Consumer')
    const consumerIR: ComponentIR = {
      version: '0.1',
      metadata: buildMetadata(consumerCtx),
      root: jsxToIR(consumerCtx)!,
      errors: [],
    }
    const rootCtx = analyzeComponent(source, 'test.tsx', 'Root')
    const rootIR: ComponentIR = {
      version: '0.1',
      metadata: buildMetadata(rootCtx),
      root: jsxToIR(rootCtx)!,
      errors: [],
    }

    const adapter = new GoTemplateAdapter()
    // Order matters: the child's shape (incl. its context consumers) must be
    // known before the parent's types/constructor are generated.
    adapter.registerChildComponentShape(consumerIR)
    const consumerTypes = adapter.generateTypes(consumerIR)!
    const rootTypes = adapter.generateTypes(rootIR)!
    const consumerTemplate = adapter.generate(consumerIR, { skipScriptRegistration: true }).template
    const rootTemplate = adapter.generate(rootIR, { skipScriptRegistration: true }).template

    // Consumer's `Ctx` field is a real map, not the scalar `string` fallback
    // every other non-literal default used to produce.
    expect(consumerTypes).toContain('Ctx map[string]interface{}')

    // The Provider's `{ config: props.config ?? {} }` bakes into a
    // `map[string]interface{}` Go expression, normalising the parent's
    // `interface{}`-typed `Config` field through `bf.AsMap` — NOT a bare
    // `.(map[string]interface{})` type assertion, which would silently drop
    // a caller-supplied typed map like `map[string]string` (the natural Go
    // shape for a `Record<string, string>` prop — #2111 review) — and
    // falling back to a real empty map when the value is nil/absent.
    expect(rootTypes).toContain('ConsumerSlot0: NewConsumerProps(ConsumerInput{')
    expect(rootTypes).toContain('Ctx: map[string]interface{}{"config": func() map[string]interface{} { if m := bf.AsMap(in.Config); m != nil { return m }; return map[string]interface{}{} }()},')

    // The consumer's `ctx.config.label ?? 'none'` reads through `bf_get`
    // (case-tolerant `getFieldValue`), not a plain `.Ctx.Config.Label` dot
    // chain — the latter would require an exact-cased struct/map field that
    // never exists and crashes real `go run` execution.
    expect(consumerTemplate).toContain('{{bf_text (index (or (bf_keep_nonnil (bf_get (bf_get .Ctx "config") "label")) (bf_arr "none")) 0)}}')
    expect(consumerTemplate).not.toContain('.Ctx.Config')
  })

  test('#2984: an imported object type on a cross-file reactive child prop resolves to a real Go struct, not interface{}', () => {
    // Two REAL files: `Dashboard` is declared only in Child.tsx and reaches
    // Parent.tsx purely through `import { Child, type Dashboard } from
    // './Child'` — Parent's own `ir.metadata.typeDefinitions` never
    // contains it, only its `ir.metadata.imports`. Mirrors the #2087/#2925
    // cross-component harness pattern: register the child's shape, generate
    // its types (populating the cross-file type registry), THEN generate
    // the parent's types.
    const childSource = `
"use client"
export type Dashboard = {
  title: string
  items: { id: string; label: string }[]
}
export function Child({ data }: { data: Dashboard }) {
  return (
    <section>
      <h1>{data.title}</h1>
    </section>
  )
}
`.trimStart()
    const parentSource = `
"use client"
import { createSignal } from "@barefootjs/client"
import { Child, type Dashboard } from "./Child"
export function Parent() {
  const [data] = createSignal<Dashboard>({ title: "hello", items: [] })
  return <Child data={data()} />
}
`.trimStart()

    const childCtx = analyzeComponent(childSource, 'Child.tsx', 'Child')
    const childIR: ComponentIR = {
      version: '0.1',
      metadata: buildMetadata(childCtx),
      root: jsxToIR(childCtx)!,
      errors: [],
    }
    const parentCtx = analyzeComponent(parentSource, 'Parent.tsx', 'Parent')
    const parentIR: ComponentIR = {
      version: '0.1',
      metadata: buildMetadata(parentCtx),
      root: jsxToIR(parentCtx)!,
      errors: [],
    }

    const adapter = new GoTemplateAdapter()
    adapter.registerChildComponentShape(childIR)
    const childTypes = adapter.generateTypes(childIR)!
    const parentTypes = adapter.generateTypes(parentIR)!

    // The child's own struct is real and unaffected.
    expect(childTypes).toContain('type Dashboard struct {')

    // The parent's signal field resolves to the imported struct type, not
    // the `interface{}` fallback for an unbacked external reference — and
    // its initial value bakes as a real `Dashboard{...}` composite literal
    // instead of the invalid-for-a-non-pointer-field `nil`.
    expect(parentTypes).toContain('Data Dashboard')
    expect(parentTypes).not.toContain('Data interface{}')
    expect(parentTypes).toMatch(/Data:\s*Dashboard\{/)
    expect(parentTypes).not.toMatch(/Data:\s*nil/)
  })

  // #2992's regression test (an unfavorably-ordered cross-file type import,
  // consumer sorting before its type's definer) lives as a real
  // `@barefootjs/vite` pipeline fixture, not here — see
  // `packages/vite/src/__tests__/plugin.test.ts`'s `#2992: cross-file type
  // resolution is independent of file discovery order` describe block,
  // which drives the real `discoverComponentFiles` alphabetical ordering
  // through `plugin.writeBundle()` instead of approximating it by hand
  // (this test above already covers the FAVORABLE order in-process).
})

describe('GoTemplateAdapter - #2130 loop with element-wrapped child component', () => {
  // The `.{Name}s` wrapper-slice retarget is ONLY valid when the loop body IS
  // a single component (`loop.childComponent`) — that's the sole condition
  // under which `findNestedComponents` generates the slice field. A component
  // merely nested inside an element item used to retarget the range at a
  // slice that never exists (`{{range … := .Tags}}` with no `Tags` field →
  // `can't evaluate field Tags in type *LoopChildProbeProps`, a 500 at
  // render time).
  test('element-wrapped child: range iterates the real collection, child renders via the parent slot instance', () => {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
'use client'
import { createSignal } from '@barefootjs/client'
import { Tag } from '@ui/components/ui/tag'

interface Row { id: number; label: string }

export function LoopChildProbe(props: { rows?: Row[] }) {
  const [rows] = createSignal(props.rows ?? [])
  return (
    <ul>
      {rows().map(row => (
        <li key={row.id}><Tag>{row.label}</Tag></li>
      ))}
    </ul>
  )
}
`, adapter)
    const { template, types } = adapter.generate(ir)

    // The range targets the generated collection field, never a
    // `.{ChildName}s` slice that no struct declares.
    expect(template).toContain(':= .Rows}}')
    expect(template).not.toContain('.Tags}}')
    expect(types).not.toContain('Tags []')

    // The wrapped child calls through the parent's once-per-slot instance
    // (root context `$`), with per-item children via the loop-body define.
    expect(template).toContain('{{template "Tag" (bf_with_children $.TagSlot1')
    expect(types).toContain('TagSlot1 TagProps')
    expect(types).toContain('TagSlot1: NewTagProps(TagInput{')
  })

  // End-to-end on real Go: the emitted template + structs must compile AND
  // execute (`go run`) — the original failure mode was a request-time 500
  // (`html/template` resolves struct fields at execute time, not at Go
  // compile time). Cross-adapter note: this stays a Go-package test rather
  // than a shared conformance fixture because the EP-family adapters
  // (Mojo / ERB / Jinja / ...) render loop-nested children with per-item
  // `ComponentName_<random>` scope ids by design (`comp.slotId &&
  // !this.inLoop` in their renderComponent), while Hono / Go emit the
  // parent-slot-derived id — same DOM, different id shape, so a single
  // `expectedHtml` cannot pin both families.
  test('element-wrapped child renders per-item content on real Go', async () => {
    const adapter = new GoTemplateAdapter()
    let html: string
    try {
      html = await renderGoTemplateComponent({
        source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Tag } from '@ui/components/ui/tag'

interface Row { id: number; label: string }

export function LoopChildProbe(props: { rows?: Row[] }) {
  const [rows] = createSignal(props.rows ?? [])
  return (
    <ul>
      {rows().map(row => (
        <li key={row.id}><Tag>{row.label}</Tag></li>
      ))}
    </ul>
  )
}
`.trimStart(),
        adapter,
        components: {
          '@ui/components/ui/tag': `
export function Tag(props: { children?: any }) {
  return <span class="tag">{props.children}</span>
}
`.trimStart(),
        },
        props: { rows: [{ id: 1, label: 'one' }, { id: 2, label: 'two' }] },
      })
    } catch (err) {
      if (err instanceof GoNotAvailableError) return
      throw err
    }
    // One <li> per row, each wrapping a rendered Tag with the row's label —
    // not a template error and not an empty loop.
    expect(html).toContain('data-key="1"')
    expect(html).toContain('data-key="2"')
    expect(html).toContain('>one<')
    expect(html).toContain('>two<')
    expect(html).toContain('class="tag"')
  })

  // Companion guard: the wrapper-slice path is untouched — a loop body that
  // IS a single component still iterates `.{Name}s` (the todo-app / data-table
  // machinery this fix must not regress).
  test('single-component body keeps iterating the wrapper slice', () => {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
'use client'
import { createSignal } from '@barefootjs/client'
import { TodoItem } from '@ui/components/ui/todo-item'

interface Todo { id: number; text: string }

export function TodoList(props: { todos?: Todo[] }) {
  const [todos] = createSignal(props.todos ?? [])
  return (
    <ul>
      {todos().map(todo => (
        <TodoItem key={todo.id} text={todo.text} />
      ))}
    </ul>
  )
}
`, adapter)
    const { template, types } = adapter.generate(ir)
    expect(template).toContain(':= .TodoItems}}')
    expect(types).toContain('TodoItems []')
  })
})

// #2445: a child component nested inside a composite loop row (row root is a
// plain element, #2130's shape) gets ONE hoisted `.{Name}SlotN` props value
// built outside `{{range}}` (see the describe block above) — correct for a
// prop that doesn't depend on the row, but stale for one that does
// (`text={row.label}` read the same value on every row, always the zero
// value, since the constructor has no per-row data to give it). Fixed by
// reapplying the row-dependent prop per row, at template-execution time,
// via `bf_with_props` — the props-argument sibling of `bf_with_children`.
describe('GoTemplateAdapter - #2445 composite loop row: per-row child prop', () => {
  // These compile through `compileJSX` directly (not the `compileToIR` +
  // `adapter.generate(ir)` two-step other tests in this file use) because
  // the fixture's child (`Badge`) is a SAME-FILE sibling of the parent
  // (a sibling-MODULE child inside a loop is refused by BF103) — the debug
  // `ir.json` `compileToIR` reads back only carries one component's IR, and
  // `IRProp.freeIdentifiers` (a `Set`) doesn't survive that JSON round trip
  // anyway. `compileJSX`'s own `types`/`markedTemplate` outputs already
  // combine both components' generated code in one pass, matching how the
  // real pipeline (and the `composite-row-child-component` fixture) compiles
  // this shape.
  test('a prop reading the row is reapplied per row via bf_with_props', () => {
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
type Item = { id: number; label: string }
function Badge(props: { text: string }) {
  return <span class="badge">{props.text}</span>
}
export function CompositeRowChildComponent(props: { items: Item[] }) {
  const [rows] = createSignal<Item[]>(props.items)
  return (
    <ul>
      {rows().map(row => (
        <li key={row.id}>
          <Badge text={row.label} />
        </li>
      ))}
    </ul>
  )
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    const types = result.files.find(f => f.type === 'types')!.content
    const template = result.files.find(f => f.type === 'markedTemplate')!.content

    // Range still iterates the real collection — this is the #2130 shape,
    // not the wrapper-slice one — and the shared base instance is still
    // built once, carrying the (correct) constructor-derived scope id.
    expect(template).toContain(':= .Rows}}')
    expect(types).toContain('BadgeSlot0 BadgeProps')
    expect(types).toContain('BadgeSlot0: NewBadgeProps(BadgeInput{')

    // The row-dependent prop is reapplied per row, inside `{{range}}`.
    expect(template).toContain('{{template "Badge" (bf_with_props $.BadgeSlot0 "Text" .Label)}}')
  })

  // Negative pin — the whole point of the loop-dependence gate: a prop that
  // does NOT read the row is left on the constructor-only path, so this
  // fix doesn't touch (and can't regress) the corpus of composite-loop
  // fixtures whose nested-child props are static/prop-derived.
  test('a prop NOT reading the row stays on the constructor-only path', () => {
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
type Item = { id: number; label: string }
function Badge(props: { text: string }) {
  return <span class="badge">{props.text}</span>
}
export function CompositeRowChildComponent(props: { items: Item[]; title: string }) {
  const [rows] = createSignal<Item[]>(props.items)
  return (
    <ul>
      {rows().map(row => (
        <li key={row.id}>
          <Badge text={props.title} />
        </li>
      ))}
    </ul>
  )
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).toContain('{{template "Badge" $.BadgeSlot0}}')
    expect(template).not.toContain('bf_with_props')
  })

  // Composition pin: a nested child with both a per-row prop AND JSX
  // children nests `bf_with_props` inside `bf_with_children` — the shared
  // base instance is overridden with the row's prop value first, then that
  // result has its per-row children injected.
  test('a per-row prop composes with per-row JSX children', () => {
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
type Item = { id: number; label: string; hint: string }
function Badge(props: { title: string; children?: any }) {
  return <span class="badge" title={props.title}>{props.children}</span>
}
export function CompositeRowChildComponent(props: { items: Item[] }) {
  const [rows] = createSignal<Item[]>(props.items)
  return (
    <ul>
      {rows().map(row => (
        <li key={row.id}>
          <Badge title={row.hint}>{row.label}</Badge>
        </li>
      ))}
    </ul>
  )
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).toContain(
      '(bf_with_children (bf_with_props $.BadgeSlot1 "Title" .Hint) (bf_tmpl "',
    )
  })

  // End-to-end on real Go: each row's Badge must render that row's OWN
  // label, not the same (previously always-empty) value for every row.
  test('each row renders its own label on real Go', async () => {
    let html: string
    try {
      html = await renderGoTemplateComponent({
        source: `
'use client'
import { createSignal } from '@barefootjs/client'
type Item = { id: number; label: string }
function Badge(props: { text: string }) {
  return <span class="badge">{props.text}</span>
}
export function CompositeRowChildComponent(props: { items: Item[] }) {
  const [rows] = createSignal<Item[]>(props.items)
  return (
    <ul>
      {rows().map(row => (
        <li key={row.id}>
          <Badge text={row.label} />
        </li>
      ))}
    </ul>
  )
}
`.trimStart(),
        adapter: new GoTemplateAdapter(),
        props: { items: [{ id: 1, label: 'one' }, { id: 2, label: 'two' }] },
      })
    } catch (err) {
      if (err instanceof GoNotAvailableError) return
      throw err
    }
    expect(html).toContain('>one<')
    expect(html).toContain('>two<')
    expect(html).toContain('class="badge"')
  })

  // A per-row prop shaped as a ternary (`row.on ? "yes" : "no"`) parses to a
  // ParsedExpr `template-literal` whose sole part is the ternary — the
  // shared `templateLiteral()` emitter wraps that single dynamic part's
  // already-bare `(bf_ternary ...)` pipeline value in a `{{...}}` shell for
  // TEXT-position embedding (#2335). `loopRowChildPropOverrides` needs the
  // BARE value (a function-argument position, not text), so it must unwrap
  // this specific single-part shape rather than refuse it as a fragment.
  test('a ternary per-row prop unwraps to a bare bf_ternary pipeline argument', () => {
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
type Item = { id: number; on: boolean }
function Badge(props: { text: string }) {
  return <span class="badge">{props.text}</span>
}
export function CompositeRowChildComponent(props: { items: Item[] }) {
  const [rows] = createSignal<Item[]>(props.items)
  return (
    <ul>
      {rows().map(row => (
        <li key={row.id}>
          <Badge text={row.on ? "yes" : "no"} />
        </li>
      ))}
    </ul>
  )
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    expect(result.errors ?? []).toEqual([])
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).toContain(
      // `row.on` is a proven boolean row field, tested natively (#3824 step 1).
      '{{template "Badge" (bf_with_props $.BadgeSlot0 "Text" (bf_ternary .On "yes" "no"))}}',
    )
  })

  // A multi-part template literal (mixed literal text and interpolation,
  // `` `#${row.id} ${row.label}` ``) folds through the shared value-operand
  // door (#2863) — a left-folded `bf_concat_str` chain — instead of being
  // refused (BF101) the way it used to be here (this call site had no
  // reduction for the multi-part case before #2863, only a single-part
  // unwrap). It must still NOT silently emit the stale constructor-only
  // value (the #2445 bug this whole fix exists to close) — it now emits the
  // correct live per-row value instead.
  test('a multi-part template-literal per-row prop folds through bf_concat_str, not silently stale (#2445, #2863)', () => {
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
type Item = { id: number; label: string }
function Badge(props: { text: string }) {
  return <span class="badge">{props.text}</span>
}
export function CompositeRowChildComponent(props: { items: Item[] }) {
  const [rows] = createSignal<Item[]>(props.items)
  return (
    <ul>
      {rows().map(row => (
        <li key={row.id}>
          <Badge text={\`#\${row.id} \${row.label}\`} />
        </li>
      ))}
    </ul>
  )
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    expect(result.errors ?? []).toEqual([])
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).toContain(
      '{{template "Badge" (bf_with_props $.BadgeSlot0 "Text" (bf_concat_str (bf_concat_str (bf_concat_str "#" (bf_to_string .ID)) " ") .Label))}}',
    )
  })

  // A prop whose expression `convertExpressionToGo` itself refuses (an
  // inline object literal isn't a supported value shape) must not ALSO
  // clobber the child with a bad `bf_with_props` pipeline argument built
  // from the `""` error sentinel — that would either silently blank a
  // string field or fail at template EXECUTE time for a non-string one.
  // The existing BF101 from the unsupported expression is enough; the prop
  // simply stays on the (already-existing, unchanged) constructor path.
  test('an unsupported per-row prop expression does not also emit a bad pipeline argument', () => {
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
type Item = { id: number; label: string }
function Badge(props: { opts: any }) {
  return <span class="badge">{JSON.stringify(props.opts)}</span>
}
export function CompositeRowChildComponent(props: { items: Item[] }) {
  const [rows] = createSignal<Item[]>(props.items)
  return (
    <ul>
      {rows().map(row => (
        <li key={row.id}>
          <Badge opts={{ align: row.label }} />
        </li>
      ))}
    </ul>
  )
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    const bf101s = (result.errors ?? []).filter(e => e.code === 'BF101')
    expect(bf101s).toHaveLength(1)
    // Copilot review (PR #2451): the error must point at the prop's own
    // source location, not `convertExpressionToGo`'s internal `makeLoc()`
    // placeholder (always line 1, column 0) — the loop-dependence gate
    // repoints it before continuing.
    expect(bf101s[0]!.loc.start.line).toBeGreaterThan(1)
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).toContain('{{template "Badge" $.BadgeSlot0}}')
    expect(template).not.toContain('bf_with_props')
  })

  // A prop that routes into the child's rest bag (not a declared param) has
  // no named Go field for `bf_with_props` to override — a pipeline argument
  // there could only ever no-op at the runtime helper's unknown-field
  // passthrough. #3062: it now has a delivery route of its own —
  // `bf_with_bag`/`WithBagEntry`, wrapping the constructor-path reference
  // rather than replacing it — instead of the prop staying undelivered on
  // every row (this test's pre-#3062 pin). Requires
  // `registerChildComponentShape` (normally the CLI's cross-file pre-pass,
  // #2131) so the adapter actually knows `Badge`'s rest-bag shape.
  test('a rest-bag-routed per-row prop is delivered via bf_with_bag, not bf_with_props', () => {
    // Mirrors the `registerChildComponentShape` pattern the `#2087` test
    // above uses: a bare `compileJSX` never calls that hook (only the CLI's
    // cross-file pre-pass, #2131, does), so this builds each component's IR
    // directly and registers `Badge`'s rest-bag shape before generating the
    // parent — the real order `renderGoTemplateComponent` / `bf build` use.
    const source = `
'use client'
import { createSignal } from '@barefootjs/client'
type Item = { id: number; label: string }
function Badge({ text, ...rest }: { text: string; [key: string]: unknown }) {
  return <span class="badge" {...rest}>{text}</span>
}
export function CompositeRowChildComponent(props: { items: Item[] }) {
  const [rows] = createSignal<Item[]>(props.items)
  return (
    <ul>
      {rows().map(row => (
        <li key={row.id}>
          <Badge text="static" tone={row.label} />
        </li>
      ))}
    </ul>
  )
}
`.trimStart()

    const badgeCtx = analyzeComponent(source, 'test.tsx', 'Badge')
    const badgeIR: ComponentIR = {
      version: '0.1',
      metadata: buildMetadata(badgeCtx),
      root: jsxToIR(badgeCtx)!,
      errors: [],
    }
    const rootCtx = analyzeComponent(source, 'test.tsx', 'CompositeRowChildComponent')
    const rootIR: ComponentIR = {
      version: '0.1',
      metadata: buildMetadata(rootCtx),
      root: jsxToIR(rootCtx)!,
      errors: [],
    }

    const adapter = new GoTemplateAdapter()
    adapter.registerChildComponentShape(badgeIR)
    adapter.generateTypes(badgeIR)
    adapter.generateTypes(rootIR)
    const template = adapter.generate(rootIR, { skipScriptRegistration: true }).template

    // `tone` isn't a declared `Badge` param, so it routes into the rest bag
    // (`emitChildField`'s rule) — no named Go field for `bf_with_props` to
    // target, so it never emits that helper. #3062: it IS still delivered,
    // through `bf_with_bag`, onto every render-consulted bag field — `Rest`
    // (a `rest.x` member read) AND `Spread_0` (Badge's OWN `{...rest}`
    // element spread onto its root) — since patching only one would leave
    // the other, whichever the child's render actually reads, stale.
    expect(template).toContain(
      '{{template "Badge" (bf_with_bag (bf_with_bag $.BadgeSlot0 "Rest" "tone" .Label) "Spread_0" "tone" .Label)}}',
    )
    expect(template).not.toContain('bf_with_props')
  })
})

// #2448: `bf_with_props` (#2445, above) overrides fields on the ALREADY-
// CONSTRUCTED shared instance — it does not re-run `New<Child>Props`. When
// the overridden prop feeds a child field the constructor DERIVES at
// construction time (a `createMemo` body or a `createSignal` initial value —
// `New<Child>Props` bakes both), patching fields would leave that field
// holding the shared instance's one-shot value on every row.
//
// The child therefore gets a generated props REBUILDER, registered from the
// generated package's `init()`, and the call site emits `bf_reprops` — which
// re-runs the real constructor per row so every derived field recomputes.
// BF101 remains only for shapes the rebuilder declines.
const DERIVED_PROP_SOURCE = `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
type Row = { id: number; label: string; n: number }
function Badge(props: { text: string; n: number }) {
  const dbl = createMemo(() => props.n * 2)
  return <span class="badge">{props.text}:{dbl()}</span>
}
export function CompositeRowChildDerivedProp(props: { rows: Row[] }) {
  const [rows] = createSignal<Row[]>(props.rows)
  return (
    <ul>
      {rows().map(row => (
        <li key={row.id}>
          <Badge text={row.label} n={row.n} />
        </li>
      ))}
    </ul>
  )
}
`.trimStart()

describe('GoTemplateAdapter - #2448 per-row override of a prop feeding a derived child field', () => {
  // Two-phase build (mirrors the rest-bag test's pattern above): the adapter
  // instance here never compiles `Badge` through `generate()`, so the explicit
  // `generateTypes(badgeIR)` is what emits its rebuilder and marks it ready.
  // (Under `compileJSX` — the tests below — the same-file child is generated
  // first and self-registers, so both doors are exercised.)
  test('a per-row-overridden prop feeding a memo field rebuilds the child per row', () => {
    const badgeCtx = analyzeComponent(DERIVED_PROP_SOURCE, 'test.tsx', 'Badge')
    const badgeIR: ComponentIR = {
      version: '0.1',
      metadata: buildMetadata(badgeCtx),
      root: jsxToIR(badgeCtx)!,
      errors: [],
    }
    const rootCtx = analyzeComponent(DERIVED_PROP_SOURCE, 'test.tsx', 'CompositeRowChildDerivedProp')
    const rootIR: ComponentIR = {
      version: '0.1',
      metadata: buildMetadata(rootCtx),
      root: jsxToIR(rootCtx)!,
      errors: [],
    }

    const adapter = new GoTemplateAdapter()
    adapter.registerChildComponentShape(badgeIR)
    // Generating `Badge`'s types RECORDS that a rebuilder is possible; it does
    // not emit one. Only a parent knows whether the child is actually
    // overridden per row, so the registration rides the PARENT's type block.
    const badgeTypes = adapter.generateTypes(badgeIR)
    expect(badgeTypes).not.toContain('RegisterReprops')

    const { template, types } = adapter.generate(rootIR, { skipScriptRegistration: true })

    expect(rootIR.errors.filter(e => e.code === 'BF101')).toHaveLength(0)
    // BOTH per-row props ride the rebuild — `n` is no longer dropped.
    expect(template).toContain('{{template "Badge" (bf_reprops "Badge" $.BadgeSlot0 "Text" .Label "N" .N)}}')

    // The rebuilder reconstructs the Input from the base Props, applies the
    // row's overrides, and re-runs the real constructor. `Badge`'s own types
    // are in the same Go package (`combineGoTypes`), so they're in scope here.
    expect(types).toContain('bf.RegisterReprops("Badge"')
    expect(types).toContain('p := NewBadgeProps(in)')
    expect(types).toContain('err = bf.RepropsAssign("Badge", "N", &in.N, kv[i+1])')
    // Identity is not the constructor's: it mints no ScopeID, and the runtime's
    // bf_reprops carries the base's identity over to the rebuilt value, so a row
    // keeps the scope the render assigned it.
    expect(types).not.toContain('ScopeID: b.ScopeID,')
    expect(types).toContain('p.Scripts = b.Scripts')
  })

  // A `createSignal` INITIAL VALUE is baked into `New<Child>Props` exactly
  // like a memo body is (`const [dbl] = createSignal(props.n)` emits
  // `Dbl: in.N`), so it takes the same rebuild path. Compiled through
  // `compileJSX` so this also pins `generate()`'s self-registration door.
  test("a per-row-overridden prop feeding a signal's initial value rebuilds too", () => {
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
type Row = { id: number; label: string; n: number }
function Badge(props: { text: string; n: number }) {
  const [dbl] = createSignal(props.n)
  return <span class="badge">{props.text}:{dbl()}</span>
}
export function SignalRowChildDerivedProp(props: { rows: Row[] }) {
  const [rows] = createSignal<Row[]>(props.rows)
  return (
    <ul>
      {rows().map(row => (
        <li key={row.id}>
          <Badge text={row.label} n={row.n} />
        </li>
      ))}
    </ul>
  )
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    expect((result.errors ?? []).filter(e => e.code === 'BF101')).toHaveLength(0)
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).toContain('(bf_reprops "Badge" $.BadgeSlot0 "Text" .Label "N" .N)')
  })

  // An ALIASED destructure (`{ n: count }`) is where the JSX attribute name
  // (`n` → `"N"`) and the child's own Go PROPS field (`Count`) diverge. #2457:
  // the parent's call-site reconciliation (`loopRowChildPropOverrides`, via
  // `childPropFieldNames`'s `propsField`) still emits the child's PROPS field
  // directly, so the pipeline call is unaffected. #2525 separately makes the
  // child's own Input field CALLER-facing (`"N"`, for a caller-side composite
  // `BadgeInput{N: 5}` literal) — so the rebuilder's switch, unlike before,
  // once again needs BOTH names: the Props field as the case label (matching
  // the call site) and the Input field as the assignment target.
  test('an aliased destructured prop maps the parent name onto the child field', () => {
    const result = compileJSX(`
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
type Row = { id: number; label: string; n: number }
function Badge({ text, n: count }: { text: string; n: number }) {
  const dbl = createMemo(() => count * 2)
  return <span class="badge">{text}:{dbl()}</span>
}
export function AliasedRowChildDerivedProp(props: { rows: Row[] }) {
  const [rows] = createSignal<Row[]>(props.rows)
  return (
    <ul>
      {rows().map(row => (
        <li key={row.id}>
          <Badge text={row.label} n={row.n} />
        </li>
      ))}
    </ul>
  )
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    expect((result.errors ?? []).filter(e => e.code === 'BF101')).toHaveLength(0)
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    // The parent now writes the child's own PROPS field name ("Count") —
    // `bf_with_props`/`bf_reprops` patch the already-constructed Props
    // instance, so the call site stays keyed by the LOCAL binding.
    expect(template).toContain('(bf_reprops "Badge" $.BadgeSlot0 "Text" .Label "Count" .N)')
    const types = result.files.find(f => f.type === 'types')!.content
    // Case label: the PROPS field, matching the call site above.
    expect(types).toContain('case "Count":')
    // Assignment target: the child's own INPUT field — CALLER-facing (#2525),
    // so it's "N" here, not "Count". 437f822 removed this field/wire pairing
    // when Input and Props field names were unified everywhere; #2525
    // reintroduces it because they diverge again for an aliased prop.
    expect(types).toContain('&in.N,')
    expect(types).not.toContain('&in.Count,')
    // "N" — the JSX attribute name — is never a case label: the switch is
    // keyed by the child's PROPS field on that side, and the parent already
    // resolved the name before emitting the call.
    expect(types).not.toContain('case "N":')
  })

  // #2525: the Input struct is keyed by the CALLER-facing name
  // (`sourceName ?? name`), so `BadgeInput{N: 5}` — the name a handler
  // actually writes — type-checks. The Props struct's field stays the LOCAL
  // binding (what `{{.X}}` in the template executes against), and its json
  // tag flips to the caller-facing name to match the hydration payload key
  // the shared client JS reads (PR A, #2524, 2e40dc6). `NewBadgeProps`
  // bridges the two: `Count: in.N`.
  test('an aliased destructured prop keys the Input struct by the caller-facing name', () => {
    const result = compileJSX(`
export function Badge({ text, n: count }: { text: string; n: number }) {
  return <span class="badge">{text}:{count}</span>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    expect((result.errors ?? []).filter(e => e.code === 'BF101')).toHaveLength(0)
    const types = result.files.find(f => f.type === 'types')!.content
    // Input struct: caller-facing field, no json tag (Input is never
    // marshalled).
    expect(types).toContain('type BadgeInput struct {')
    // Exact-field match (not `.toContain('N float64')` alone) — tightened
    // to match the adjacent negative's style.
    expect(types).toContain('\tN float64\n')
    expect(types).not.toContain('Count float64\n')
    // Props struct: LOCAL field, json tag flipped to the caller-facing key.
    expect(types).toContain('type BadgeProps struct {')
    expect(types).toContain('Count float64 `json:"n"`')
    expect(types).not.toContain('json:"count"')
    // NewBadgeProps bridges Props(local) from Input(caller-facing).
    expect(types).toContain('Count: in.N,')
  })

  // #2457: the SAME aliased destructure, but with NO derived field — the
  // shape `bf_with_props` mishandled even before #2448's rebuilder existed.
  // `bf.WithProps` documents an unknown-field pair as a silent passthrough,
  // so emitting the JSX attribute name ("N") against a child whose field is
  // "Count" used to drop the override with no diagnostic on every row. No
  // rebuilder is needed here — resolving the field name at the parent's
  // emission site is enough on its own.
  test('an aliased destructured prop with no derived field still lands on the child field', () => {
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
type Row = { id: number; label: string; n: number }
function Badge({ text, n: count }: { text: string; n: number }) {
  return <span class="badge">{text}:{count}</span>
}
export function AliasedRowChildNoDerivedProp(props: { rows: Row[] }) {
  const [rows] = createSignal<Row[]>(props.rows)
  return (
    <ul>
      {rows().map(row => (
        <li key={row.id}>
          <Badge text={row.label} n={row.n} />
        </li>
      ))}
    </ul>
  )
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    expect((result.errors ?? []).filter(e => e.code === 'BF101')).toHaveLength(0)
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    // Still bf_with_props (no derived field, so no rebuilder needed) — but
    // the pair now names a field the child actually has.
    expect(template).toContain('(bf_with_props $.BadgeSlot0 "Text" .Label "Count" .N)')
    expect(template).not.toContain('bf_reprops')
    const types = result.files.find(f => f.type === 'types')!.content
    expect(types).not.toContain('RegisterReprops')
  })

  // Copilot review on #2462: `ChildComponentShape.paramNames` is looked up by
  // the PARENT against the name it wrote at the JSX call site, so it has to be
  // keyed the same way `childPropFieldNames` is. Keyed by the local binding,
  // an aliased prop on a child that ALSO has a rest bag looked undeclared —
  // `loopRowChildPropOverrides`' rest-bag guard skipped it outright, so the
  // override never reached the template at all. Same wrong-name-at-a-
  // parent-side-lookup bug as #2457, one guard earlier.
  test('an aliased prop on a rest-bag child is not mistaken for a rest-bag prop', () => {
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
type Row = { id: number; label: string; n: number }
function Badge({ text, n: count, ...rest }: { text: string; n: number; [k: string]: unknown }) {
  return <span class="badge" {...rest}>{text}:{count}</span>
}
export function AliasedRestBagRowChild(props: { rows: Row[] }) {
  const [rows] = createSignal<Row[]>(props.rows)
  return (
    <ul>
      {rows().map(row => (
        <li key={row.id}>
          <Badge text={row.label} n={row.n} />
        </li>
      ))}
    </ul>
  )
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    expect((result.errors ?? []).filter(e => e.code === 'BF101')).toHaveLength(0)
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    // `n` is a DECLARED prop, so it rides the override under the child's own
    // field name — not silently routed into the rest bag and not dropped.
    expect(template).toContain('(bf_with_props $.BadgeSlot0 "Text" .Label "Count" .N)')
  })

  // Sound-or-loud fallback: a shape whose Input can NOT be reconstructed from
  // Props gets no rebuilder, and the refusal has to stay. A `...rest` bag adds
  // an Input field with no Props counterpart, so it is declined — and because
  // `Badge` still derives `dbl` from `n`, emitting `bf_with_props` here would
  // be the silently-stale output all of this exists to prevent.
  test('a child whose Input cannot be rebuilt still refuses with BF101', () => {
    const result = compileJSX(`
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
type Row = { id: number; label: string; n: number }
function Badge({ text, n, ...rest }: { text: string; n: number; [k: string]: unknown }) {
  const dbl = createMemo(() => n * 2)
  return <span class="badge" {...rest}>{text}:{dbl()}</span>
}
export function RestBagRowChildDerivedProp(props: { rows: Row[] }) {
  const [rows] = createSignal<Row[]>(props.rows)
  return (
    <ul>
      {rows().map(row => (
        <li key={row.id}>
          <Badge text={row.label} n={row.n} />
        </li>
      ))}
    </ul>
  )
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    const bf101s = (result.errors ?? []).filter(e => e.code === 'BF101')
    expect(bf101s).toHaveLength(1)
    expect(bf101s[0]!.message).toContain("'n'")
    expect(bf101s[0]!.message).toContain('dbl')
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).not.toContain('bf_reprops')
    expect(template).not.toContain('"N"')
    // No rebuilder was emitted, so nothing registers a "Badge" entry that
    // `bf_reprops` could have resolved at runtime.
    expect(result.files.find(f => f.type === 'types')!.content).not.toContain('RegisterReprops')
  })

  // Regression pin for #2445: a nested child with NO derived field (no
  // `createMemo`/`createSignal` reading the overridden prop) must still
  // compile clean and still emit `bf_with_props` — this refusal must not fire
  // on the shape #2445 already fixed.
  test('a per-row-overridden prop with no derived field still emits bf_with_props', () => {
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
type Item = { id: number; label: string }
function Badge(props: { text: string }) {
  return <span class="badge">{props.text}</span>
}
export function CompositeRowChildComponent(props: { items: Item[] }) {
  const [rows] = createSignal<Item[]>(props.items)
  return (
    <ul>
      {rows().map(row => (
        <li key={row.id}>
          <Badge text={row.label} />
        </li>
      ))}
    </ul>
  )
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    expect((result.errors ?? []).filter(e => e.code === 'BF101')).toHaveLength(0)
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).toContain('{{template "Badge" (bf_with_props $.BadgeSlot0 "Text" .Label)}}')
  })
})

describe('GoTemplateAdapter - #2525 collision handling', () => {
  // A caller-facing prop tag and a same-named signal's LOCAL tag are
  // different Go identifiers wanting the same string, and
  // `encoding/json.Marshal` drops BOTH fields under an ambiguous tag — the
  // identifier de-dup sets cannot catch this (see `claimJsonTag`). The
  // prop must win: on hono only props occupy `_p`.
  test("an aliased prop's caller-facing json tag wins over a same-named signal's", () => {
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
export function Counter({ count: initialCount }: { count: number }) {
  const [count, setCount] = createSignal(initialCount)
  return <button onClick={() => setCount(count() + 1)}>Count: {count()}</button>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    expect((result.errors ?? []).filter(e => e.code === 'BF101')).toHaveLength(0)
    const types = result.files.find(f => f.type === 'types')!.content
    // The prop keeps the shared "count" wire key...
    expect(types).toContain('InitialCount float64 `json:"count"`')
    // ...and the colliding signal field falls back to `json:"-"` instead of
    // silently carrying the same tag. Leading `\t` (not `.toContain('Count
    // float64 ...')`) so the assertion doesn't false-match inside
    // "InitialCount float64 ..." above.
    expect(types).toContain('\tCount float64 `json:"-"`')
    expect(types).not.toContain('\tCount float64 `json:"count"`')
    // Exactly one field claims "count".
    expect((types.match(/json:"count"/g) ?? []).length).toBe(1)
  })

  // #3616: a prop named like its own bodyless row component's plural
  // (`toggleItems` driving `<ToggleItem>` rows) keeps its own field and
  // `bf-p` tag. The rows never take that field over; they go to
  // `ToggleItemRows`, which is `json:"-"` like any prop-derived rows copy.
  // Here the prop's element type is a `*Props` alias, which never becomes a
  // Go struct, so the prop is `[]interface{}` and the constructor can't build
  // the rows from it: `ToggleItemRows` stays caller-supplied on the Input.
  test('a prop named like its bodyless row component\'s plural keeps its own field and tag (#3616)', () => {
    const result = compileJSX(`
type ToggleItemProps = { label: string; defaultOn?: boolean }
function ToggleItem(props: ToggleItemProps) {
  return <div>{props.label}</div>
}
type ToggleProps = { toggleItems: ToggleItemProps[] }
export function Toggle({ toggleItems }: ToggleProps) {
  return <div>{toggleItems.map((item) => <ToggleItem key={item.label} label={item.label} defaultOn={item.defaultOn} />)}</div>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    expect((result.errors ?? []).filter(e => e.code === 'BF101')).toHaveLength(0)
    const types = result.files.find(f => f.type === 'types')!.content
    const toggleInput = types.slice(types.indexOf('type ToggleInput struct'), types.indexOf('type ToggleProps struct'))
    expect(toggleInput).toContain('\tToggleItems []interface{}\n')
    expect(toggleInput).toContain('\tToggleItemRows []ToggleItemInput\n')
    const toggleProps = types.slice(types.indexOf('type ToggleProps struct'))
    expect(toggleProps).toContain('ToggleItems []interface{} `json:"toggleItems"`')
    expect(toggleProps).toContain('ToggleItemRows []ToggleItemProps `json:"-"`')
    expect((toggleProps.match(/json:"toggleItems"/g) ?? []).length).toBe(1)
  })

  // The same prop with an element type that becomes a Go struct: the
  // constructor builds the rows from the prop, so the Input carries only the
  // prop's own field.
  test('rows over a prop named like the row plural are built from the prop (#3616)', () => {
    const result = compileJSX(`
type ToggleSetting = { label: string; defaultOn?: boolean }
function ToggleItem(props: ToggleSetting) {
  return <div>{props.label}</div>
}
export function Toggle({ toggleItems }: { toggleItems: ToggleSetting[] }) {
  return <div>{toggleItems.map((item) => <ToggleItem key={item.label} label={item.label} defaultOn={item.defaultOn} />)}</div>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    expect((result.errors ?? []).filter(e => e.code === 'BF101')).toHaveLength(0)
    const types = result.files.find(f => f.type === 'types')!.content
    const toggleInput = types.slice(types.indexOf('type ToggleInput struct'), types.indexOf('type ToggleProps struct'))
    expect(toggleInput).toContain('\tToggleItems []ToggleSetting\n')
    expect(toggleInput).not.toContain('ToggleItemRows')
    expect(types).toContain('ToggleItemRows []ToggleItemProps `json:"-"`')
    expect(types).toContain('for i, item := range in.ToggleItems {')
    expect(types).toContain('ToggleItemRows: toggleItems,')
  })

  // An aliased prop whose caller-facing or local name is the row plural keeps
  // its field under both namings (Input caller-facing, Props local), and the
  // rows go to `RowRows` — never a second field or `bf-p` tag of that name.
  test('a row plural matching an aliased prop renames the rows field ({ rows: items } direction)', () => {
    const result = compileJSX(`
function Row(props: { label: string }) {
  return <li>{props.label}</li>
}
export function List({ rows: items }: { rows: { id: number; label: string }[] }) {
  return <ul>{items.map(item => <Row key={item.label} label={item.label} />)}</ul>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    expect((result.errors ?? []).filter(e => e.code === 'BF101')).toHaveLength(0)
    const types = result.files.find(f => f.type === 'types')!.content
    const listInput = types.slice(types.indexOf('type ListInput struct'), types.indexOf('type ListProps struct'))
    const listPropsAndAfter = types.slice(types.indexOf('type ListProps struct'))
    expect(listInput).toContain('\tRows []ListItemsItem\n')
    expect(listInput).not.toContain('RowRows')
    expect(listPropsAndAfter).toContain('Items []ListItemsItem `json:"rows"`')
    expect(listPropsAndAfter).toContain('RowRows []RowProps `json:"-"`')
    expect((listPropsAndAfter.match(/json:"rows"/g) ?? []).length).toBe(1)
  })

  test('a row plural matching an aliased prop renames the rows field ({ items: rows } direction)', () => {
    const result = compileJSX(`
function Row(props: { label: string }) {
  return <li>{props.label}</li>
}
export function List({ items: rows }: { items: { id: number; label: string }[] }) {
  return <ul>{rows.map(item => <Row key={item.label} label={item.label} />)}</ul>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    expect((result.errors ?? []).filter(e => e.code === 'BF101')).toHaveLength(0)
    const types = result.files.find(f => f.type === 'types')!.content
    const listInput = types.slice(types.indexOf('type ListInput struct'), types.indexOf('type ListProps struct'))
    const listPropsAndAfter = types.slice(types.indexOf('type ListProps struct'))
    expect(listInput).toContain('\tItems []ListRowsItem\n')
    expect(listInput).not.toMatch(/\t(Row)?Rows /)
    expect(listPropsAndAfter).toContain('Rows []ListRowsItem `json:"items"`')
    expect(listPropsAndAfter).toContain('RowRows []RowProps `json:"-"`')
    expect(types).toContain('Rows: in.Items,')
  })

  // `usesSearchParams` gates the field in Input (caller-facing names),
  // Props (LOCAL) and NewProps with ONE boolean, so its collision check
  // must union both namings — `{ q: searchParams }` collides only under
  // the LOCAL one, and a one-sided check redeclares the Go field.
  test('an aliased prop whose LOCAL binding is `searchParams` does not redeclare the field', () => {
    const result = compileJSX(`
'use client'
import { createSearchParams } from '@barefootjs/client'
export function Foo({ q: searchParams }: { q: string }) {
  const [sp] = createSearchParams()
  return <p>{searchParams}:{sp().get('tag') ?? 'none'}</p>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    expect((result.errors ?? []).filter(e => e.code === 'BF101')).toHaveLength(0)
    const types = result.files.find(f => f.type === 'types')!.content
    const structStart = types.indexOf('type FooProps struct')
    // The struct's actual closing brace is the first `}` that starts its
    // OWN line (fields are tab-indented) — a bare `indexOf('}', ...)` would
    // stop early at the embedded `}` inside `BfCallerProps map[string]interface{}` (#2684).
    const fooPropsBody = types.slice(structStart, types.indexOf('\n}', structStart))
    // Exactly one "SearchParams" field in the struct body — the prop's
    // own — never a second `SearchParams bf.SearchParams` reader field
    // colliding with it (a Go redeclaration error).
    expect((fooPropsBody.match(/SearchParams/g) ?? []).length).toBe(1)
    expect(fooPropsBody).toContain('SearchParams string `json:"q"`')
    expect(types).not.toContain('bf.SearchParams')
  })
})

// #2684: `bf-p` must carry only what the caller actually passed — required
// props always, optional ones only when supplied — never the author's
// baked default (`x ?? 7`), never `null` for an omitted optional, never a
// Go zero value standing in for "unset". `NewXxxProps` now ALSO populates a
// `BfCallerProps map[string]interface{}` sidecar (marshaled by `BfPropsAttr`
// INSTEAD OF the whole struct) with exactly the caller-supplied, raw
// (undefaulted) values — see the field's doc comment in
// `emitPropsStructHeader` for the two-consumers rationale.
describe('GoTemplateAdapter - BfCallerProps hydration sidecar (#2684)', () => {
  test('NewXxxProps populates BfCallerProps for a required prop and for each optional prop the caller passed', () => {
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
export function C(props: { x?: number; label?: string; name: string }) {
  const [x] = createSignal(props.x ?? 7)
  return <div data-name={props.name}>{x()}</div>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    expect((result.errors ?? []).filter(e => e.code === 'BF101')).toHaveLength(0)
    const types = result.files.find(f => f.type === 'types')!.content
    // The sidecar field itself, on the Props struct.
    expect(types).toContain('BfCallerProps map[string]interface{} `json:"-"`')

    const newProps = types.slice(types.indexOf('func NewCProps'))
    expect(newProps).toContain('bfCallerProps := map[string]interface{}{}')
    // Class 1 — required prop: always included, raw `in.Name` (never a
    // baked/defaulted value — there is none for a required prop anyway).
    expect(newProps).toContain('bfCallerProps["name"] = in.Name')
    // Class 2 — optional prop: a `bf.Opt` Input field, included ONLY when
    // the caller actually passed it, with its JS value. Critically, the
    // caller's value goes in the map, never the baked default `7` the
    // hoisted fallback var applies to the template-facing field.
    expect(newProps).toContain('if input.X.Passed() {')
    expect(newProps).toContain('bfCallerProps["x"] = input.X.V()')
    expect(newProps).not.toMatch(/bfCallerProps\["x"\]\s*=\s*7/)
    // Every optional prop is a `bf.Opt`, `label` too (never consumed by
    // `??`): there is no concrete-typed residual left to include
    // unconditionally.
    expect(newProps).toContain('if input.Label.Passed() {\n\t\tbfCallerProps["label"] = input.Label.V()')

    // The struct literal wires the local into the field.
    expect(newProps).toContain('BfCallerProps: bfCallerProps,')
  })

  test('a required prop named like its row component\'s plural is carried from its own Input field (#3616)', () => {
    const result = compileJSX(`
type ToggleItemProps = { label: string; defaultOn?: boolean }
function ToggleItem(props: ToggleItemProps) {
  return <div>{props.label}</div>
}
type ToggleProps = { toggleItems: ToggleItemProps[] }
export function Toggle({ toggleItems }: ToggleProps) {
  return <div>{toggleItems.map((item) => <ToggleItem key={item.label} label={item.label} defaultOn={item.defaultOn} />)}</div>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    expect((result.errors ?? []).filter(e => e.code === 'BF101')).toHaveLength(0)
    const types = result.files.find(f => f.type === 'types')!.content
    const newProps = types.slice(types.indexOf('func NewToggleProps'))
    // The prop has its own field, so the caller's value is read from it —
    // not from the rows local. Required, so unconditional.
    expect(newProps).toContain('bfCallerProps["toggleItems"] = in.ToggleItems')
    expect(newProps).not.toContain('bfCallerProps["toggleItems"] = toggleItems')
    expect(newProps).not.toContain('if in.ToggleItems != nil {')
  })
})

describe('GoTemplateAdapter - #2835 name collision with a whole-props type member', () => {
  // Same-file sibling components (`Item` alongside the exported `List`) —
  // compiled with `compileJSX` directly, like the #2445 describe block above,
  // since `compileToIR`'s single-component IR round trip isn't set up to
  // pick a specific sibling out of a multi-component file.
  const collidingSource = `
type ItemProps = { label: string }
function Item(props: ItemProps) {
  return <div>{props.label}</div>
}
const base = [{ label: 'z' }]
type Props = { base: ItemProps[] }
export function List(props: Props) {
  return <div>{base.map((item) => <Item key={item.label} label={item.label} />)}</div>
}
`
  const controlSource = `
type ItemProps = { label: string }
function Item(props: ItemProps) {
  return <div>{props.label}</div>
}
const base = [{ label: 'z' }]
type Props = { other: string }
export function List(props: Props) {
  return <div>{base.map((item) => <Item key={item.label} label={item.label} />)}</div>
}
`

  test('a module const colliding with `Props.base` is not classified prop-derived — the actual input `findNestedComponents` (component-tree.ts) feeds to Go codegen', () => {
    const ctx = analyzeComponent(collidingSource.trimStart(), 'test.tsx', 'List')
    const ir = jsxToIR(ctx)
    expect(ir).not.toBeNull()
    const item = findNestedComponents(ir!).find(c => c.name === 'Item')
    expect(item).toBeDefined()
    expect(item!.isPropDerived).toBe(false)
    expect(item!.isDynamic).toBe(false)
  })

  test('Items stays a real hydrated field (`json:"items"`), matching the non-colliding control — misclassification previously hid it behind `json:"-"` and fabricated an unrelated `Base` prop read', () => {
    const collidingResult = compileJSX(collidingSource.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    const controlResult = compileJSX(controlSource.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    const collidingTypes = collidingResult.files.find(f => f.type === 'types')!.content
    const controlTypes = controlResult.files.find(f => f.type === 'types')!.content
    // `Props.base` is a real declared member independent of the loop
    // classification, so it legitimately gets its own `Base`/`bfCallerProps`
    // entries in BOTH cases — the loop-specific signal is the `Items` field,
    // which a misclassified `isPropDerived: true` hides from JSON entirely.
    expect(collidingTypes).toContain('Items []ItemProps `json:"items"`')
    expect(collidingTypes).not.toContain('Items []ItemProps `json:"-"`')
    // #2946: `base` is a module-scope static array, so the loop is now baked
    // (`analyzeBakeableStaticChildLoop`) — each item's props are computed
    // directly in `NewListProps`, and the Input struct carries no
    // `[]ItemInput` field for a caller to (redundantly) supply, in either
    // source. Same shape as the `#2208` static-array-loop-source-baking
    // describe block below.
    const inputStruct = (src: string) => src.slice(src.indexOf('ListInput struct'), src.indexOf('ListProps struct'))
    expect(inputStruct(collidingTypes)).not.toContain('ItemInput')
    expect(inputStruct(controlTypes)).not.toContain('ItemInput')
  })
})

describe('GoTemplateAdapter - collision-derivation lowering (#2683)', () => {
  test('a signal transforming its own prop is separated: the prop field stays raw, the signal seeds its own field', () => {
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
export function C(props: { count?: number }) {
  const [count, setCount] = createSignal((props.count ?? 1) * 2)
  return <span>{count()}</span>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    expect((result.errors ?? []).filter(e => e.code === 'BF101')).toHaveLength(0)
    const types = result.files.find(f => f.type === 'types')!.content
    // The seed is no passthrough of the prop, so the analyzer renames the
    // signal (`signal-seed-same-named-transform`): the prop field stays raw
    // and nillable, so the seed's `??` still sees an omitted prop as nil,
    // and the signal's own field carries the fully derived value.
    expect(types).toContain('Count interface{}')
    const newProps = types.slice(types.indexOf('func NewCProps'))
    expect(newProps).toContain('Count: in.Count,')
    expect(newProps).toContain('BfSignal_count: bf.Number(bf.EvalExpr(')
    // `BfCallerProps` (#2684) keeps carrying the RAW caller value, never the
    // derived one.
    expect(newProps).toContain('if input.Count.Passed() {')
    expect(newProps).toContain('bfCallerProps["count"] = input.Count.V()')
    expect(newProps).not.toMatch(/bfCallerProps\["count"\]\s*=\s*count/)
  })

  test('a NON-NUMERIC `??` fallback declines collision-derivation — raw passthrough, never invalid Go (Copilot review, #2694)', () => {
    // `(props.label ?? 'x') + 2` would otherwise hoist `var label string =
    // "x"` and emit `Label: label + 2,` — invalid Go (string + int), a
    // compile BREAK where the pre-fix behavior at least built. JS semantics
    // are string concatenation here besides, so a numeric compose could
    // never be faithful; the shape stays on the raw-passthrough path.
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
export function C(props: { label?: string }) {
  const [label, setLabel] = createSignal((props.label ?? 'x') + 2)
  return <span>{label()}</span>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    const types = result.files.find(f => f.type === 'types')!.content
    const newProps = types.slice(types.indexOf('func NewCProps'))
    expect(newProps).not.toContain('label + 2')
    expect(newProps).not.toContain('var label string = "x"')
    // The field keeps the pre-existing raw passthrough.
    expect(newProps).toContain('Label: in.Label,')
  })

  test('a `/ 0` operand declines collision-derivation — Go constant division by zero is a compile error', () => {
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
export function C(props: { count?: number }) {
  const [count, setCount] = createSignal((props.count ?? 1) / 0)
  return <span>{count()}</span>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    const types = result.files.find(f => f.type === 'types')!.content
    const newProps = types.slice(types.indexOf('func NewCProps'))
    expect(newProps).not.toContain('count / 0')
    expect(newProps).toContain('Count: in.Count,')
  })

  test('the same derivation through a component-scope const hop (#2685) separates the signal from the prop', () => {
    const direct = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
export function Direct(props: { count?: number }) {
  const [count, setCount] = createSignal((props.count ?? 1) * 2)
  return <span>{count()}</span>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    const viaConst = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
export function ViaConst(props: { count?: number }) {
  const mid = props.count
  const [count, setCount] = createSignal((mid ?? 1) * 2)
  return <span>{count()}</span>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    const directTypes = direct.files.find(f => f.type === 'types')!.content
    const viaConstTypes = viaConst.files.find(f => f.type === 'types')!.content
    expect(directTypes.slice(directTypes.indexOf('func NewDirectProps'))).toContain('BfSignal_count: ')
    // The const reads the raw prop outside the signal's own initializer, so
    // the analyzer separates the signal (`signal-from-same-named-prop-raw-read`):
    // the prop field stays raw and nillable, so the seed's `??` still sees
    // an omitted prop as nil, and the signal keeps its own field.
    const viaConstNew = viaConstTypes.slice(viaConstTypes.indexOf('func NewViaConstProps'))
    expect(viaConstTypes).toContain('Count interface{}')
    expect(viaConstNew).toContain('Count: in.Count,')
    expect(viaConstNew).toContain('BfSignal_count: ')
  })

  test('a differently-named signal deriving from the same prop (no collision) is untouched — its own field, not the shared one', () => {
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
export function NonCollide(props: { count?: number }) {
  const [doubled, setDoubled] = createSignal((props.count ?? 1) * 2)
  return <span>{doubled()}</span>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    const types = result.files.find(f => f.type === 'types')!.content
    // No collision here, so no hoisted collision fallback. Since #3532 the
    // prop is nillable (`interface{}`) all the same: the seed is evaluated,
    // and an absent `count` must reach the evaluator as nil for `?? 1` to
    // apply (it used to read as 0 and seed 0 instead of 2).
    expect(types).toContain('Count interface{}')
    const newProps = types.slice(types.indexOf('func NewNonCollideProps'))
    expect(newProps).not.toContain('var count float64')
    expect(newProps).toContain('Count: in.Count,')
    expect(newProps).toContain('bf.EvalExpr(')
  })
})

// #2228: a `.filter(t => …).map(todo => <Child todo={todo} .../>)` loop whose
// body is a single child component ranges the WRAPPER slice (`.TodoItems`,
// `.{ChildName}s` — see #2130 above), so `{{if}}`'s dot context for the
// filter predicate is the wrapper `TodoItemProps` struct, not the raw datum.
// `t.done` used to lower straight to `.Done` regardless — a field that only
// exists on the raw `Todo`, nested under whichever prop forwards the loop
// param verbatim (`todo={todo}` → `.Todo`). `html/template` resolves struct
// fields at EXECUTE time, not Go-compile time, so this shipped silently
// until a predicate branch that isn't short-circuited away actually ran
// (discovered via #2209's `buildDynamicChildLoopSeeding`, which populates
// `.TodoItems` in the test harness — previously always empty).
describe('GoTemplateAdapter - filter predicate qualifies through wrapper-slice datum field (#2228)', () => {
  // Same block-body filter shape as TodoAppSSR.tsx (`filter(t => { const f =
  // filter(); if (f === 'active') return !t.done; if (f === 'completed')
  // return t.done; return true })`), folded to one expression by #2040's
  // `predicateTernaryToLogical`. `filter`'s SSR default is `'active'` (not
  // `'all'`) specifically so `!t.done` is REACHABLE — `'all'`'s short-circuit
  // is exactly what hid this bug in the shipped todo-app-ssr fixture.
  const TODO_FILTER_PROBE_SOURCE = `
'use client'
import { createSignal } from '@barefootjs/client'
import { TodoItem } from './todo-item'

type Todo = { id: number; text: string; done: boolean }
type Filter = 'all' | 'active' | 'completed'

export function TodoFilterProbe(props: { initialTodos?: Todo[] }) {
  const [todos] = createSignal<Todo[]>(props.initialTodos ?? [])
  const [filter] = createSignal<Filter>('active')

  return (
    <ul>
      {todos().filter(t => {
        const f = filter()
        if (f === 'active') return !t.done
        if (f === 'completed') return t.done
        return true
      }).map(todo => (
        <TodoItem key={todo.id} todo={todo} />
      ))}
    </ul>
  )
}
`

  const TODO_ITEM_SOURCE = `
type Todo = { id: number; text: string; done: boolean }
type Props = { todo: Todo }
export function TodoItem(props: Props) {
  return <li>{props.todo.text}</li>
}
`

  test('emits .Todo.Done, not bare .Done, in the loop-gating {{if}}', () => {
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(TODO_FILTER_PROBE_SOURCE, adapter)
    const { template } = adapter.generate(ir)

    // The datum-carrying field is derived from the prop that receives the
    // loop param verbatim (`todo={todo}` → `Todo`, `capitalizeFieldName('todo')`
    // — the SAME derivation `generatePropsStruct` uses for every other
    // prop-to-field mapping), not hardcoded.
    expect(template).toContain('not (bf_truthy .Todo.Done)')
    expect(template).toContain('(bf_truthy .Todo.Done)')
    // The bare (unqualified) form must not survive the fix — this is the
    // literal string `html/template` failed to resolve pre-fix
    // (`can't evaluate field Done in type TodoItemProps`).
    expect(template).not.toContain('bf_truthy .Done)')
    expect(template).not.toContain('(.Done)')
    // Still ranges the wrapper slice (#2130's retarget is untouched).
    expect(template).toContain(':= .TodoItems}}')
  })

  test('real `go run`: default filter "active" renders only the not-done item', async () => {
    let html: string
    try {
      html = await renderGoTemplateComponent({
        source: TODO_FILTER_PROBE_SOURCE.trimStart(),
        adapter: new GoTemplateAdapter(),
        components: { './todo-item': TODO_ITEM_SOURCE.trimStart() },
        props: {
          initialTodos: [
            { id: 1, text: 'Eat breakfast', done: true },
            { id: 2, text: 'Write tests', done: false },
          ],
        },
      })
    } catch (err) {
      if (err instanceof GoNotAvailableError) {
        console.log('Skipping #2228 filter-predicate e2e: go command not found')
        return
      }
      throw err
    }
    // Pre-fix this either 500s at `tmpl.ExecuteTemplate` (`can't evaluate
    // field Done in type TodoItemProps`) or — since `bf_sort_eval`-style
    // evaluators are untouched by this fix, only the html/template dot-path
    // is — renders wrong. Post-fix: only the not-done todo (id 2) survives
    // the 'active' filter. The bf-p hydration payload legitimately carries
    // the full unfiltered `initialTodos` (both quote styles, mirroring
    // `normalizeHTML`), so the assertions target the rendered list only.
    const rendered = html.replace(/\s*bf-p=(?:"[^"]*"|'[^']*')/g, '')
    expect(rendered).not.toContain('Eat breakfast')
    expect(rendered).toContain('Write tests')
    expect(rendered).toContain('data-key="2"')
    expect(rendered).not.toContain('data-key="1"')
  })
})

// #2208: a static-array loop whose body is a single child component with a
// plain-value prop set bakes the per-item props/data-key directly into the
// generated constructor — see `analyzeBakeableStaticChildLoop`
// (`analysis/static-child-loop-bake.ts`). Two-file fixture shape (sibling
// `list-item.tsx`, `siblingTemplatesRegistered: true`) since Go's own BF103
// cross-template-registration check (independent of #2208) would otherwise
// fire first — mirrors `jsx-runner.ts`'s `compileWithDiagnostics`.
describe('GoTemplateAdapter - static array-of-objects loop source baking (#2208)', () => {
  const STATIC_LIST_SOURCE = `
import { ListItem } from './list-item'
export function StaticList() {
  const items = [{ label: 'Alpha' }, { label: 'Beta' }]
  return (
    <ul>
      {items.map(item => (
        <ListItem key={item.label} label={item.label} className="text-sm" />
      ))}
    </ul>
  )
}
`

  function compileStaticList(adapter?: GoTemplateAdapter) {
    return compileJSX(STATIC_LIST_SOURCE, 'test.tsx', {
      adapter: adapter ?? new GoTemplateAdapter(),
      siblingTemplatesRegistered: true,
      outputIR: false,
    })
  }

  test('compiles with no BF101 (no longer refused)', () => {
    const result = compileStaticList()
    expect(result.errors ?? []).toEqual([])
  })

  test('constructor bakes each item\'s props and data-key directly', () => {
    const result = compileStaticList()
    const types = result.files.find(f => f.type === 'types')!.content
    expect(types).toContain('NewListItemProps(ListItemInput{Label: bf.Coerce(ListItemInput{}.Label, "Alpha"), ClassName: bf.Coerce(ListItemInput{}.ClassName, "text-sm")})')
    expect(types).toContain('NewListItemProps(ListItemInput{Label: bf.Coerce(ListItemInput{}.Label, "Beta"), ClassName: bf.Coerce(ListItemInput{}.ClassName, "text-sm")})')
    expect(types).toContain('BfDataKey = bf.RowKey("Alpha")')
    expect(types).toContain('BfDataKey = bf.RowKey("Beta")')
  })

  test('the Input struct carries no ListItems field (nothing for a caller to supply)', () => {
    const result = compileStaticList()
    const types = result.files.find(f => f.type === 'types')!.content
    const inputStruct = types.slice(types.indexOf('StaticListInput struct'), types.indexOf('StaticListProps struct'))
    expect(inputStruct).not.toContain('ListItems')
  })

  test('the template still ranges over .ListItems (unchanged)', () => {
    const result = compileStaticList()
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).toContain(':= .ListItems}}')
  })

  test('a runtime-computed const (#2069) still refuses with BF101', () => {
    const result = compileJSX(
      `
import { ListItem } from './list-item'
export function TagList(props: { tags: string[] }) {
  const entries = props.tags.filter(t => t !== '')
  return (
    <ul>
      {entries.map(label => (
        <ListItem key={label} label={label} />
      ))}
    </ul>
  )
}
`,
      'test.tsx',
      { adapter: new GoTemplateAdapter(), siblingTemplatesRegistered: true },
    )
    expect(result.errors?.some(e => e.code === 'BF101')).toBe(true)
  })

  // Fable review: `bf build` compiles a whole source dir through ONE reused
  // adapter instance (loop marker ids restart at `l0` per component) — the
  // bakeability cache must reset every `generate()` or a stale entry from a
  // PREVIOUS component either silently suppresses this fix, or (worse)
  // leaks that other component's baked literal values into this one.
  const TAG_LIST_SOURCE = `
import { ListItem } from './list-item'
export function TagList(props: { tags: string[] }) {
  const entries = props.tags.filter(t => t !== '')
  return (
    <ul>
      {entries.map(label => (
        <ListItem key={label} label={label} />
      ))}
    </ul>
  )
}
`

  test('a reused adapter does not suppress baking for a later component sharing a marker id', () => {
    const adapter = new GoTemplateAdapter()
    compileJSX(TAG_LIST_SOURCE, 'test.tsx', { adapter, siblingTemplatesRegistered: true })
    const second = compileJSX(STATIC_LIST_SOURCE, 'test.tsx', { adapter, siblingTemplatesRegistered: true })
    expect(second.errors ?? []).toEqual([])
    const types = second.files.find(f => f.type === 'types')!.content
    expect(types).toContain('NewListItemProps(ListItemInput{Label: bf.Coerce(ListItemInput{}.Label, "Alpha")')
  })

  test('a reused adapter does not leak a prior component\'s baked data into a later runtime-computed one', () => {
    const adapter = new GoTemplateAdapter()
    compileJSX(STATIC_LIST_SOURCE, 'test.tsx', { adapter, siblingTemplatesRegistered: true })
    const second = compileJSX(TAG_LIST_SOURCE, 'test.tsx', { adapter, siblingTemplatesRegistered: true })
    expect(second.errors?.some(e => e.code === 'BF101')).toBe(true)
    const types = second.files.find(f => f.type === 'types')!.content
    expect(types).not.toContain('"Alpha"')
  })

  // Fable re-review: `generateTypes()` is ALSO a standalone public entry
  // point (the Go conformance harness in `test-render.ts` calls it
  // directly on an already-`generate()`d adapter for a sibling/child IR),
  // not just an internal step of `generate()` — the bake cache must reset
  // there too, or a marker id collision with a PREVIOUS `generate()` call
  // leaks that other component's baked data through this door instead.
  test('a standalone generateTypes() call does not leak a prior generate() pass\'s baked data', () => {
    const adapter = new GoTemplateAdapter()
    const tagListIR = compileToIR(TAG_LIST_SOURCE, adapter)
    adapter.generate(tagListIR, { siblingTemplatesRegistered: true })
    const staticListIR = compileToIR(STATIC_LIST_SOURCE, adapter)
    adapter.generate(staticListIR, { siblingTemplatesRegistered: true })

    const types = adapter.generateTypes(tagListIR)
    expect(types).not.toContain('"Alpha"')
    expect(types).toContain('ListItems []ListItemInput')
  })

  // Fable review: a static loop-SOURCE identifier must not resolve through
  // an outer const when a DIFFERENT, enclosing loop's own callback param
  // shadows that same name.
  test('a static const shadowed by an enclosing loop param does not get baked', () => {
    const result = compileJSX(
      `
import { ListItem } from './list-item'
export function Nested({ groups }: { groups: { label: string }[][] }) {
  const items = [{ label: 'Alpha' }, { label: 'Beta' }]
  return (
    <div>
      {groups.map((items, i) => (
        <ul key={i}>
          {items.map(item => (
            <ListItem key={item.label} label={item.label} />
          ))}
        </ul>
      ))}
    </div>
  )
}
`,
      'test.tsx',
      { adapter: new GoTemplateAdapter(), siblingTemplatesRegistered: true },
    )
    const types = result.files.find(f => f.type === 'types')?.content ?? ''
    expect(types).not.toContain('"Alpha"')
  })
})

// #2224: the two shapes #2208 deliberately left refused.
//   Shape 1 — a static-array loop whose body is a PLAIN ELEMENT (no child
//   component): unrolled once per item at template-generation time (no Go
//   struct synthesis, no `{{range}}`) — see
//   `analysis/static-element-loop-bake.ts`'s docstring for the exact gate.
//   Shape 2 — an INLINE, unnamed array literal directly in `.map()`, with
//   either body kind — routed into shape 1's unroll (element body) or
//   #2208's existing bake (component body) the same way a named const is.
describe('GoTemplateAdapter - static array-of-objects loop, plain-element body + inline literal (#2224)', () => {
  test('shape 1: named const + plain-element body compiles with no BF101', () => {
    const result = compileJSX(
      `
export function List() {
  const items = [{ label: 'Alpha' }, { label: 'Beta' }]
  return <ul>{items.map(item => <li key={item.label}>{item.label}</li>)}</ul>
}
`,
      'test.tsx',
      { adapter: new GoTemplateAdapter() },
    )
    expect(result.errors ?? []).toEqual([])
  })

  test('shape 1: the template is unrolled once per item, no {{range}}', () => {
    const result = compileJSX(
      `
export function List() {
  const items = [{ label: 'Alpha' }, { label: 'Beta' }]
  return <ul>{items.map(item => <li key={item.label}>{item.label}</li>)}</ul>
}
`,
      'test.tsx',
      { adapter: new GoTemplateAdapter() },
    )
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).not.toContain('{{range')
    // The `<!--bf-loop:id--> ... <!--/bf-loop:id-->` marker pair a dynamic
    // loop emits still wraps the unrolled body, so the CSR-side static
    // `forEach` wiring (a separate, unaffected compiler pass) finds the
    // same DOM range.
    expect(template).toContain('{{bfComment "loop:l0"}}')
    expect(template).toContain('{{bfComment "/loop:l0"}}')
    // Per item: the SAME `data-key` / `bfTextStart`/`bfTextEnd` markers a
    // dynamic `{{range}}` over `.Field` would emit, with the item's value
    // substituted as a literal Go string instead of a `.Field` reference.
    expect(template).toContain('<li data-key="{{"Alpha"}}">{{bfTextStart "s0"}}{{"Alpha"}}{{bfTextEnd}}</li>')
    expect(template).toContain('<li data-key="{{"Beta"}}">{{bfTextStart "s0"}}{{"Beta"}}{{bfTextEnd}}</li>')
  })

  test('shape 1 rendered through real `go run` produces the expected HTML', async () => {
    try {
      const html = await renderGoTemplateComponent({
        source: `
export function List() {
  const items = [{ label: 'Alpha' }, { label: 'Beta' }]
  return <ul>{items.map(item => <li key={item.label}>{item.label}</li>)}</ul>
}
`,
        adapter: new GoTemplateAdapter(),
        props: {},
      })
      expect(html).toContain('<li data-key="Alpha"><!--bf:s0-->Alpha<!--/--></li>')
      expect(html).toContain('<li data-key="Beta"><!--bf:s0-->Beta<!--/--></li>')
    } catch (err) {
      if (err instanceof GoNotAvailableError) {
        console.log('Skipping #2224 shape-1 e2e: go command not found')
        return
      }
      throw err
    }
  })

  test('shape 2, element body: inline unnamed array literal compiles and unrolls the same as a named const', () => {
    const result = compileJSX(
      `
export function List() {
  return <ul>{[{ label: 'Alpha' }, { label: 'Beta' }].map(item => <li key={item.label}>{item.label}</li>)}</ul>
}
`,
      'test.tsx',
      { adapter: new GoTemplateAdapter() },
    )
    expect(result.errors ?? []).toEqual([])
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).not.toContain('{{range')
    expect(template).toContain('{{"Alpha"}}')
    expect(template).toContain('{{"Beta"}}')
  })

  test('shape 2, component body: inline unnamed array literal reaches the #2208 constructor bake (previously BF101 "Expression not supported")', () => {
    const result = compileJSX(
      `
import { ListItem } from './list-item'
export function List() {
  return (
    <ul>
      {[{ label: 'Alpha' }, { label: 'Beta' }].map(item => (
        <ListItem key={item.label} label={item.label} />
      ))}
    </ul>
  )
}
`,
      'test.tsx',
      { adapter: new GoTemplateAdapter(), siblingTemplatesRegistered: true },
    )
    expect(result.errors ?? []).toEqual([])
    const types = result.files.find(f => f.type === 'types')!.content
    expect(types).toContain('NewListItemProps(ListItemInput{Label: bf.Coerce(ListItemInput{}.Label, "Alpha")})')
    expect(types).toContain('NewListItemProps(ListItemInput{Label: bf.Coerce(ListItemInput{}.Label, "Beta")})')
    // The template still ranges over `.ListItems` (#2208's shape — only the
    // constructor's data is baked, not the range itself).
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).toContain(':= .ListItems}}')
  })

  test('gate: a body call with no Go binding keeps the BF101 refusal (#3798: raised by the ordinary lowering)', () => {
    const result = compileJSX(
      `
export function List() {
  const items = [{ label: 'Alpha' }, { label: 'Beta' }]
  return <ul>{items.map(item => <li key={item.label}>{item.label} - {Date.now()}</li>)}</ul>
}
`,
      'test.tsx',
      { adapter: new GoTemplateAdapter() },
    )
    expect(result.errors?.some(e => e.code === 'BF101' && e.message.includes('Date.now()'))).toBe(true)
  })

  test('gate: an index-param reference keeps the BF101 refusal (index is deliberately not folded)', () => {
    const result = compileJSX(
      `
export function List() {
  const items = [{ label: 'Alpha' }, { label: 'Beta' }]
  return <ul>{items.map((item, i) => <li key={item.label}>{i}: {item.label}</li>)}</ul>
}
`,
      'test.tsx',
      { adapter: new GoTemplateAdapter() },
    )
    expect(result.errors?.some(e => e.code === 'BF101')).toBe(true)
  })

  test('#2893: a nested loop inside the body bakes (recurses per outer item)', () => {
    const result = compileJSX(
      `
export function List() {
  const items = [{ label: 'Alpha', tags: ['x', 'y'] }]
  return <ul>{items.map(item => <li key={item.label}>{item.tags.map(t => <span key={t}>{t}</span>)}</li>)}</ul>
}
`,
      'test.tsx',
      { adapter: new GoTemplateAdapter() },
    )
    expect(result.errors ?? []).toEqual([])
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).toContain('{{"x"}}')
    expect(template).toContain('{{"y"}}')
    // No `{{range}}` anywhere — both levels unroll to literal Go template text.
    expect(template).not.toContain('{{range')
  })

  test('#3798: object rows and a nested loop fold the row into a ternary that also reads a prop', () => {
    const result = compileJSX(
      `
export function List(props: { label: string }) {
  const items = [{ id: 'a', on: true, tags: ['t1', 't2'] }, { id: 'b', on: false, tags: ['t3'] }]
  return (
    <ul>
      {items.map(item => (
        <li key={item.id} data-on={item.on ? props.label : 'off'}>
          {item.on ? props.label : item.id}
          {item.tags.map(t => <em key={t} data-t={t === 't1' ? props.label : item.id}>{t}</em>)}
        </li>
      ))}
    </ul>
  )
}
`,
      'test.tsx',
      { adapter: new GoTemplateAdapter() },
    )
    expect(result.errors ?? []).toEqual([])
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).not.toContain('{{range')
    // The row's own values are literals; the prop read stays a field read.
    expect(template).toContain('{{"a"}}')
    expect(template).toContain('.Label')
    expect(template).not.toMatch(/\bitem\b|\$item|\.Item/)
  })

  test('#3798: a row handed whole to a call keeps the BF101 refusal', () => {
    const result = compileJSX(
      `
export function List(props: { label: string }) {
  const items = [{ id: 'a' }]
  return <ul>{items.map(item => <li key={item.id} data-x={String(item) === props.label ? '1' : '0'}>{item.id}</li>)}</ul>
}
`,
      'test.tsx',
      { adapter: new GoTemplateAdapter() },
    )
    expect(result.errors?.some(e => e.code === 'BF101')).toBe(true)
  })

  test('gate: a non-scalar item field (array/object) keeps the BF101 refusal', () => {
    const result = compileJSX(
      `
export function List() {
  const items = [{ label: 'Alpha', tags: ['x'] }]
  return <ul>{items.map(item => <li key={item.label}>{item.tags}</li>)}</ul>
}
`,
      'test.tsx',
      { adapter: new GoTemplateAdapter() },
    )
    expect(result.errors?.some(e => e.code === 'BF101')).toBe(true)
  })

  test('gate: .flatMap() keeps the BF101 refusal (out of scope)', () => {
    const result = compileJSX(
      `
export function List() {
  const items = [{ label: 'Alpha' }, { label: 'Beta' }]
  return <ul>{items.flatMap(item => [<li key={item.label}>{item.label}</li>])}</ul>
}
`,
      'test.tsx',
      { adapter: new GoTemplateAdapter() },
    )
    expect(result.errors?.some(e => e.code === 'BF101')).toBe(true)
  })

  test('a static const shadowed by an enclosing loop param does not get unrolled (element body)', () => {
    const result = compileJSX(
      `
export function Nested({ groups }: { groups: { label: string }[][] }) {
  const items = [{ label: 'Alpha' }, { label: 'Beta' }]
  return (
    <div>
      {groups.map((items, i) => (
        <ul key={i}>
          {items.map(item => (
            <li key={item.label}>{item.label}</li>
          ))}
        </ul>
      ))}
    </div>
  )
}
`,
      'test.tsx',
      { adapter: new GoTemplateAdapter() },
    )
    const template = result.files.find(f => f.type === 'markedTemplate')?.content ?? ''
    expect(template).not.toContain('{{"Alpha"}}')
  })
})

// #2236: two independent loop-param-shadowing gaps, both distinct from the
// #2224 static-array unroll above (this describe exercises the DYNAMIC
// (signal-driven) `{{range}}` path, where a real per-iteration `.` context
// exists — #2224's baked/unrolled loops are a different code path entirely).
//
// Slice A: `convertExpressionToGo`'s bare-identifier fast path (the
// "inline a function-scope literal const" shortcut, e.g. `totalPages`) is a
// STRING-KEYED check over the raw JS source text reached directly by call
// sites like attribute emission (`key={count}` → `data-key`) — it never
// goes through `identifier()` (the `ParsedExprEmitter` method), which
// already carries the loop-shadow guards (`loopParamStack` /
// `isOuterLoopParam`, mirrored from `resolveModuleStringConst` /
// `resolveModuleConstAsGo`). So a `.map((count) => ...)` callback param
// that shadows an outer `const count = 7` got the OUTER literal inlined at
// the `data-key` position even though the text position (which DOES go
// through `identifier()`) correctly resolved to the per-item value.
//
// Slice B: Go's `collectStringValueNames` (prop-classes.ts) was ported from
// Blade BEFORE #2212 added the local-const inclusion + `collectLoopBoundNames`
// exclusion, so an outer string-typed prop/signal whose name is shadowed by a
// `.map()` callback param still poisoned the shadowed occurrence's type
// resolution — `1 + label` inside `values.map((label) => ...)` (with an outer
// `label: string` prop) emitted `bf_concat_str` (string concat) instead of
// `bf_add` (numeric addition). The full #2212 shape is ported: same-file
// local consts join the set (so an outer `{label + suffix}` with
// `suffix = '!'` still classifies as concat via its OTHER operand once
// `label` is subtracted — the exact `loop-param-shadows-outer-name` fixture
// shape) and loop-bound names are excluded.
describe('GoTemplateAdapter - const/type resolution vs loop-param shadowing (#2236)', () => {
  test('slice A: data-key inside a dynamic (signal-driven) loop uses the loop value, not the outer const', () => {
    const { template } = compileAndGenerate(`
'use client'
import { createSignal } from '@barefootjs/client'
export function List() {
  const count = 7
  const [nums] = createSignal<number[]>([2, 5])
  return <ul>{nums().map((count) => <li key={count}>{count * 3}</li>)}</ul>
}
`)
    // The range establishes a real per-iteration dot context — both the
    // `data-key` attribute and the text position must resolve the shadowed
    // `count` through it.
    // A `number[]` row is a number, spelled the JS way through `bf_text`.
    expect(template).toContain('{{range $_, $count := .Nums}}<li data-key="{{bf_text .}}">')
    expect(template).toContain('{{bf_string (bf_mul . 3)}}')
    // Never the outer `const count = 7` literal.
    expect(template).not.toContain('{{7}}')
  })

  test('slice A: a DESTRUCTURED callback binding shadowing an outer const resolves to the binding accessor (#2242 Copilot review)', () => {
    // Destructured callbacks push '' onto loopParamStack and track their
    // binding names only in loopBindingStack — the fast-path guard must
    // scan that stack too, or the outer `const id = 7` inlines at both
    // the key and text positions.
    const { template } = compileAndGenerate(`
'use client'
import { createSignal } from '@barefootjs/client'
export function List() {
  const id = 7
  const [items] = createSignal<{ id: number }[]>([{ id: 2 }, { id: 5 }])
  return <ul>{items().map(({ id }) => <li key={id}>{id}</li>)}</ul>
}
`)
    // The `number` row field prints through `bf_text`.
    expect(template).toContain('data-key="{{bf_text $__bf_item0.ID}}"')
    expect(template).toContain('{{bf_text $__bf_item0.ID}}{{bfTextEnd}}')
    expect(template).not.toContain('{{7}}')
  })

  test('record-member fast path: a module object const shadowed by the callback param resolves per-item (loop-param-shadows-record-const fixture)', () => {
    // resolveStaticRecordLiteralIndex covers IDENT['key'] AND IDENT.key —
    // the record-member sibling of the bare-identifier gap above. Without
    // the isLoopShadowedName guard it baked {{"outer-lit"}} into every
    // iteration.
    const { template } = compileAndGenerate(`
const cfg = { x: 'outer-lit' }
export function List({ rows }: { rows: { id: number; x: string }[] }) {
  return <ul>{rows.map((cfg) => <li key={cfg.id}>{cfg.x}</li>)}</ul>
}
`)
    expect(template).toContain('{{range $_, $cfg := .Rows}}')
    expect(template).toContain('{{.X}}')
    expect(template).not.toContain('outer-lit')
  })

  test('slice B: `1 + label` inside the loop that shadows an outer string prop lowers to bf_add, not bf_concat_str', () => {
    const { template } = compileAndGenerate(`
'use client'
export function Labels({ label, values }: { label: string; values: number[] }) {
  return <ul>{values.map((label) => <li key={label}>{1 + label}</li>)}</ul>
}
`)
    expect(template).toContain('{{bf_string (bf_add 1 .)}}')
    expect(template).not.toContain('bf_concat_str')
  })

  test('regression pin: a const inlined OUTSIDE any loop still inlines (slice A must not over-guard)', () => {
    const { template } = compileAndGenerate(`
export function Foo() {
  const total = 5
  return <div data-key={total}>{total}</div>
}
`)
    expect(template).toContain('data-key="{{5}}"')
    expect(template).toContain('{{5}}</div>')
  })

  test('regression pin: a genuinely string-typed `+` OUTSIDE the loop still lowers to bf_concat_str (slice B must not over-guard)', () => {
    const { template } = compileAndGenerate(`
export function Foo({ label }: { label: string }) {
  const suffix = '!'
  return <p>{label + suffix}</p>
}
`)
    // The literal `const suffix = '!'` inlines as `"!"` (#3312); the operator choice is the pin.
    expect(template).toContain('bf_concat_str .Label "!"')
  })

  test('local-const operand carries the concat classification when the prop operand is coarsely excluded (fixture shape)', () => {
    // The `loop-param-shadows-outer-name` fixture's combined shape: `label`
    // is loop-bound below, so the coarse exclusion strips it from the string
    // set — the OUTER `{label + suffix}` must then classify as concat via
    // its `suffix = '!'` local-const operand (the #2212 local-const
    // inclusion), or it would fall back to `bf_add` and render `0`.
    const { template } = compileAndGenerate(`
'use client'
import { createSignal } from '@barefootjs/client'
export function Both({ label, values }: { label: string; values: number[] }) {
  const suffix = '!'
  const [n, setN] = createSignal(0)
  return (
    <div data-n={n()} onClick={() => setN(n() + 1)}>
      <p>{label + suffix}</p>
      <ul>{values.map((label) => <li key={label}>{1 + label}</li>)}</ul>
    </div>
  )
}
`)
    // Outside the loop: still string concat, carried by the const operand.
    expect(template).toContain('bf_concat_str .Label "!"')
    // Inside the loop: the shadowed occurrence stays numeric.
    expect(template).toContain('{{bf_string (bf_add 1 .)}}')
  })

  // Go's slice-A guard is scope-PRECISE: it consults the live
  // `loopParamStack`, not a flat component-wide name set, so a const whose
  // name is loop-bound ELSEWHERE in the component still inlines at an
  // occurrence that is genuinely outside any loop. This is a real point of
  // divergence from the Twig-family adapters' coarse `collectLoopBoundNames`
  // trade-off — pinned here so a future "fix" doesn't accidentally coarsen
  // Go's precise guard to match them.
  test('slice A guard is scope-precise: a name that is loop-bound elsewhere still inlines outside the loop', () => {
    const { template } = compileAndGenerate(`
export function Foo({ items }: { items: number[] }) {
  const count = 9
  return <div>
    <p data-key={count}>{count}</p>
    <ul>{items.map(count => <li key={count}>{count}</li>)}</ul>
  </div>
}
`)
    // Outside the loop, `count` still resolves to the outer literal `9`.
    expect(template).toContain('data-key="{{9}}"')
    // Inside the loop, the shadowed occurrence still resolves to the loop
    // value, not the outer literal.
    expect(template).toContain('{{range $_, $count := .Items}}<li data-key="{{bf_text .}}">')
  })

  // Slice B (string typing) is scope-precise too since #3762: the shared
  // `BindingScope` resolves `count` at the read, so the non-shadowed outer
  // string prop concatenates while the loop's own `count` stays numeric.
  test('slice B is scope-precise: a string prop shadowed elsewhere keeps bf_concat_str outside the loop', () => {
    const { template } = compileAndGenerate(`
export function Foo({ count, arr }: { count: string; arr: number[] }) {
  return <div>
    <p>{1 + count}</p>
    <ul>{arr.map((count) => <li key={count}>{count + 1}</li>)}</ul>
  </div>
}
`)
    expect(template).toContain('bf_concat_str (bf_to_string 1) .Count')
    expect(template).not.toContain('bf_add 1 .Count')
    expect(template).toContain('bf_add . 1')
  })

  test('end-to-end via real `go run`: shadowed const/type resolution renders correct HTML', async () => {
    try {
      const html = await renderGoTemplateComponent({
        source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function List() {
  const count = 7
  const [nums] = createSignal<number[]>([2, 5])
  return <ul>{nums().map((count) => <li key={count}>{count * 3}</li>)}</ul>
}
`,
        adapter: new GoTemplateAdapter(),
        props: {},
      })
      // The outer `const count = 7` must never leak into the rendered
      // per-item output — each `<li>` carries its OWN loop value (2, 5),
      // not the constant 7.
      expect(html).toContain('<li data-key="2"><!--bf:s0-->6<!--/--></li>')
      expect(html).toContain('<li data-key="5"><!--bf:s0-->15<!--/--></li>')
      expect(html).not.toContain('data-key="7"')
    } catch (err) {
      if (err instanceof GoNotAvailableError) {
        console.log('Skipping #2236 e2e: go command not found')
        return
      }
      throw err
    }
  })
})

// #2254: `??` in CONDITION position (ternaries/`{{if}}` via
// `convertConditionToGo` → `renderConditionExpr`'s `logical` case) still
// emitted Go's truthiness-based `or` even for a nillable-lowered prop, so a
// present-but-empty (`''`) value wrongly fell back to the `??` default —
// diverging from JS, where `??` only falls back on null/undefined. The
// sibling `logical()` emitter (used for non-condition expression positions,
// e.g. plain interpolation) already routed nillable operands through
// `bf_nullish` since #2248/#2252; this brings the condition-position
// emitter in line with it.
describe('GoTemplateAdapter - compound `??` left operand over an alias prop (#3824 step 7)', () => {
  // The runtime test `TestAbsentAsNilCompoundNullishLeft` renders these
  // exact templates and counts the fallback's evaluations.
  const compile = (expr: string): string => {
    const result = compileJSX(`
type Tone = 'warm' | 'cool'
export function C(props: { flag?: boolean; tone?: Tone; config?: { a: number } }) {
  return <div data-v={${expr}}></div>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter() })
    expect(result.errors ?? []).toEqual([])
    return result.files?.find(f => f.path.endsWith('.tmpl'))?.content ?? ''
  }

  // The alias prop holds its JS value (`bf.Undefined` when omitted, U8), so
  // the whole left operand is nil-tested once and no leaf needs reading as
  // nil.
  test('a ternary nil-tests the whole value once, so the fallback stays lazy', () => {
    const template = compile("(props.flag ? 'ok' : props.tone) ?? JSON.stringify(props.config)")
    expect(template).toContain(
      'data-v="{{bf_text (index (or (bf_keep_nonnil (bf_ternary (bf_truthy .Flag) "ok" .Tone)) (bf_arr (bf_json .Config))) 0)}}"',
    )
  })

  test('a `&&` keeps the value it yields', () => {
    const template = compile("`${(props.flag && props.tone) ?? 'fb'}`")
    expect(template).toContain(
      'data-v="{{bf_to_string (index (or (bf_keep_nonnil (index (or (bf_keep_falsy .Flag) (bf_arr .Tone)) 0)) (bf_arr "fb")) 0)}}"',
    )
  })

  test('a leaf alias prop is nil-tested, not truthiness-tested', () => {
    expect(compile("props.tone ?? 'fb'")).toContain('data-v="{{bf_text (index (or (bf_keep_nonnil .Tone) (bf_arr "fb")) 0)}}"')
  })
})

describe('GoTemplateAdapter - #2254 `??` in condition position on a nillable prop', () => {
  test('ternary test comparing `props.label ?? "Default"` tests nil-ness, not truthiness', () => {
    const adapter = new GoTemplateAdapter()
    const result = compileJSX(`
"use client"
type Props = { label?: string }
export function C(props: Props) {
  return <div>{(props.label ?? 'Default') === 'Default' ? <span>fallback</span> : <span>set</span>}</div>
}
`.trimStart(), 'test.tsx', { adapter })
    expect(result.errors ?? []).toEqual([])
    const template = result.files?.find(f => f.path.endsWith('.tmpl'))?.content ?? ''
    expect(template).toContain('index (or (bf_keep_nonnil .Label) (bf_arr "Default")) 0')
    expect(template).not.toContain('or .Label "Default"')
  })

  test('end-to-end via real `go run`: a present-but-empty label does NOT take the ?? default branch', async () => {
    try {
      const html = await renderGoTemplateComponent({
        source: `
'use client'
type Props = { label?: string }
export function C(props: Props) {
  return <div>{(props.label ?? 'Default') === 'Default' ? <span>fallback</span> : <span>set</span>}</div>
}
`,
        adapter: new GoTemplateAdapter(),
        props: { label: '' },
      })
      // JS: '' ?? 'Default' keeps '' (present, not nullish) → '' === 'Default'
      // is false → the "set" branch renders. The pre-fix `or` lowering would
      // truthiness-fallback the empty string to 'Default' and wrongly render
      // "fallback" instead.
      expect(html).toContain('>set</span>')
      expect(html).not.toContain('>fallback</span>')
    } catch (err) {
      if (err instanceof GoNotAvailableError) {
        console.log('Skipping #2254 e2e: go command not found')
        return
      }
      throw err
    }
  })

  test('an omitted label DOES take the ?? default branch', async () => {
    try {
      const html = await renderGoTemplateComponent({
        source: `
'use client'
type Props = { label?: string }
export function C(props: Props) {
  return <div>{(props.label ?? 'Default') === 'Default' ? <span>fallback</span> : <span>set</span>}</div>
}
`,
        adapter: new GoTemplateAdapter(),
        props: {},
      })
      expect(html).toContain('>fallback</span>')
      expect(html).not.toContain('>set</span>')
    } catch (err) {
      if (err instanceof GoNotAvailableError) {
        console.log('Skipping #2254 e2e: go command not found')
        return
      }
      throw err
    }
  })
})

// Review finding on #2271 (the #2254 fix): `renderConditionExpr`'s `logical`
// case wrapped operands via `needsParens` (AST-kind-based — only
// `logical`/`unary`/`conditional`), missing any OTHER multi-token rendering
// (`len .X`, `bf_add a b`, a call). Unwrapped, Go's `and`/`or`/`bf_nullish`
// (all prefix builtins) parse a multi-token operand as extra sibling args
// instead of one operand. Switched to `wrapIfMultiToken` (whitespace-based,
// on the rendered string), matching the main `logical()` emitter.
describe('GoTemplateAdapter - condition-position logical operand wrapping (#2271 review)', () => {
  test('a `.length` (member → "len .X") operand of `&&` inside a ternary TEST is parenthesized', () => {
    // A bare `{cond && <Elem/>}` is recognized as JSX conditional-rendering
    // shorthand and its test is extracted directly, never reaching
    // `renderConditionExpr`'s `logical` case as a literal `&&` node — so the
    // `&&` must be nested inside an explicit ternary test to exercise it.
    const adapter = new GoTemplateAdapter()
    const result = compileJSX(`
"use client"
type Item = { id: number }
export function C({ items, enabled }: { items: Item[]; enabled: boolean }) {
  return <div>{(items.length && enabled) ? <span>on</span> : <span>off</span>}</div>
}
`.trimStart(), 'test.tsx', { adapter })
    expect(result.errors ?? []).toEqual([])
    const template = result.files?.find(f => f.path.endsWith('.tmpl'))?.content ?? ''
    // `and (len .Items) .Enabled` — NOT the broken 3-sibling-arg
    // `and len .Items .Enabled` a bare `needsParens` miss would produce.
    // `.length` is not a proven boolean, so it tests through `bf_truthy`
    // (#3824 step 1); `enabled` is a required boolean prop, tested natively.
    expect(template).toContain('and (bf_truthy (len .Items)) .Enabled')
  })

  test('end-to-end via real `go run`: the multi-token `&&` ternary-test operand compiles and renders correctly', async () => {
    try {
      const html = await renderGoTemplateComponent({
        source: `
'use client'
type Item = { id: number }
export function C({ items, enabled }: { items: Item[]; enabled: boolean }) {
  return <div>{(items.length && enabled) ? <span>on</span> : <span>off</span>}</div>
}
`,
        adapter: new GoTemplateAdapter(),
        props: { items: [{ id: 1 }], enabled: true },
      })
      expect(html).toContain('>on</span>')
      expect(html).not.toContain('>off</span>')
    } catch (err) {
      if (err instanceof GoNotAvailableError) {
        console.log('Skipping #2271 review e2e: go command not found')
        return
      }
      throw err
    }
  })
})

// #3249: `renderConditionExpr`'s `binary` arm gated parens via
// `needsParensInGoTemplate` (AST-kind based: only member.length /
// arithmetic-binary / unary-negation), which never recognized a `??`
// (`logical`) operand — so `(x ?? []).length > 0` spliced its unparenthesised
// `or`/`bf_nullish` rendering into `gt`/`len` as extra sibling args, which
// `html/template` reads as extra sibling ARGS and fails at RENDER time
// ("wrong number of args"), not compile time. The `member` `.length` arm had
// the identical gap for its own operand (`len ${obj.expr}`, unwrapped). Fixed
// by switching both arms to `wrapIfMultiToken` (whitespace-based, on the
// rendered string), matching the `logical`/`unary` arms and the #2271 review
// fix just above.
//
// `props.count` here is a plain optional SCALAR prop, not the issue's nested
// `props.meta?.count` — that nested shape hits an unrelated, pre-existing
// bug tracked as #3275: `renderConditionExpr`'s `member` arm special-cases a
// direct `props.X` read as `rootFieldRef`, but for `member(member(props,
// meta), count)` that special case only matches the INNER member (resolving
// to `.Meta`), so the outer arm appends `.Count` via plain field-name
// capitalization — bypassing the `bf_get` runtime helper the text-position
// renderer uses for the identical optional-chain shape, and landing on the
// wrong value instead of a panic. `props.count` exercises the identical
// `renderConditionExpr` arm without that confound.
describe('GoTemplateAdapter - condition-position `??` operand wrapping (#3249)', () => {
  // Every call site below exercises the same consequent/alternate text
  // ('a'/'za', 'b'/'zb', …), so this is a plain constant rather than a
  // parameterized builder.
  const REPRO_SOURCE = `
'use client'
import { createSignal } from '@barefootjs/client'
type Todo = { id: number }
type Props = { initialTodos?: Todo[]; count?: number }
export function C(props: Props) {
  const [todos] = createSignal<Todo[] | undefined>(props.initialTodos)
  return (
    <div>
      {(todos() ?? []).length > 0 ? <i>a</i> : <i>za</i>}
      {(todos()?.length ?? 0) > 0 ? <u>b</u> : <u>zb</u>}
      {(props.count ?? 0) > 0 ? <b>has</b> : <b>none</b>}
      {(props.count ?? 0) === 2 ? <s>two</s> : <s>not-two</s>}
    </div>
  )
}
`

  test('a `??` operand under `.length`, and as a `>`/`===` comparison operand, is parenthesized', () => {
    const adapter = new GoTemplateAdapter()
    const result = compileJSX(REPRO_SOURCE.trimStart(), 'test.tsx', { adapter })
    expect(result.errors ?? []).toEqual([])
    const template = result.files?.find(f => f.path.endsWith('.tmpl'))?.content ?? ''
    // NOT the broken unparenthesised `gt (len or .Todos bf_arr) 0` /
    // `gt or (len .Todos) 0 0` / `gt or .Count 0 0` / `eq or .Count 0 2`
    // a bare `needsParensInGoTemplate`/unwrapped-`len` miss would produce —
    // `html/template` parses those as `gt`/`len`/`eq` receiving 3/4 sibling
    // args instead of the intended 1/2.
    // A nillable signal's `??` tests nil only, keeping a present `[]` (#3783).
    expect(template).toContain('gt (len (index (or (bf_keep_nonnil .Todos) (bf_arr bf_arr)) 0)) 0')
    // `todos()?.length` takes the nil-safe `bf_length` (#3422).
    expect(template).toContain('gt (index (or (bf_keep_nonnil (bf_length .Todos)) (bf_arr 0)) 0) 0')
    expect(template).toContain('gt (index (or (bf_keep_nonnil .Count) (bf_arr 0)) 0) 0')
    expect(template).toContain('eq (index (or (bf_keep_nonnil .Count) (bf_arr 0)) 0) 2')
  })

  test('end-to-end via real `go run`: truthy `??` condition operands compile and render the correct branch (not a render-time panic)', async () => {
    try {
      const html = await renderGoTemplateComponent({
        source: REPRO_SOURCE,
        adapter: new GoTemplateAdapter(),
        props: { initialTodos: [{ id: 1 }], count: 2 },
      })
      expect(html).toContain('>a<')
      expect(html).not.toContain('>za<')
      expect(html).toContain('>b<')
      expect(html).not.toContain('>zb<')
      expect(html).toContain('>has<')
      expect(html).not.toContain('>none<')
      expect(html).toContain('>two<')
      expect(html).not.toContain('>not-two<')
    } catch (err) {
      if (err instanceof GoNotAvailableError) {
        console.log('Skipping #3249 e2e: go command not found')
        return
      }
      throw err
    }
  })

  test('end-to-end via real `go run`: falsy/absent `??` condition operands also render correctly ("" and 0 are nullish-KEPT)', async () => {
    try {
      const html = await renderGoTemplateComponent({
        source: REPRO_SOURCE,
        adapter: new GoTemplateAdapter(),
        // `count: 0` is PRESENT, not absent — `??` must keep it (not fall
        // back to the `?? 0` default), and `0 > 0`/`0 === 2` are both false,
        // same outcome as `count` being entirely absent.
        props: { initialTodos: [], count: 0 },
      })
      expect(html).toContain('>za<')
      expect(html).toContain('>zb<')
      expect(html).toContain('>none<')
      expect(html).toContain('>not-two<')
    } catch (err) {
      if (err instanceof GoNotAvailableError) {
        console.log('Skipping #3249 e2e: go command not found')
        return
      }
      throw err
    }
  })
})

describe('GoTemplateAdapter - optional object-prop member in a condition (#3275)', () => {
  const REPRO_SOURCE = `
'use client'
type Props = { meta?: { count: number } }
export function C(props: Props) {
  return <div>{(props.meta?.count ?? 0) > 0 ? <b>has</b> : <b>none</b>}</div>
}
`

  test('routes the optional hop through bf_get instead of a map-incompatible dot access', () => {
    const result = compileJSX(REPRO_SOURCE.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter() })
    expect(result.errors ?? []).toEqual([])
    const template = result.files?.find(f => f.path.endsWith('.tmpl'))?.content ?? ''
    // Optional object props are decoded as maps retaining JS-cased keys, so
    // `.Meta.Count` reads the wrong value. This must match the value-position
    // lowering: `bf_get .Meta "count"` handles both map keys and structs.
    expect(template).toContain('gt (index (or (bf_keep_nonnil (bf_get .Meta "count")) (bf_arr 0)) 0) 0')
    expect(template).not.toContain('gt (or .Meta.Count 0) 0')
  })

  test('end-to-end via real `go run`: a present nested count selects the has branch', async () => {
    try {
      const html = await renderGoTemplateComponent({
        source: REPRO_SOURCE,
        adapter: new GoTemplateAdapter(),
        props: { meta: { count: 2 } },
      })
      expect(html).toContain('>has</b>')
      expect(html).not.toContain('>none</b>')
    } catch (err) {
      if (err instanceof GoNotAvailableError) {
        console.log('Skipping #3275 e2e: go command not found')
        return
      }
      throw err
    }
  })
})

// Pullfrog review follow-up on #3249: two more `renderConditionExpr` sites
// spliced an unwrapped multi-token operand the same way `binary`/`.length`
// used to — `unary` `-` (`bf_neg`) and the generic `member` fallback (a
// non-`.length` field access on a `??`/logical result).
describe('GoTemplateAdapter - condition-position `??` operand wrapping, unary/member follow-up (#3249 review)', () => {
  test('a `??` operand under unary `-` is parenthesized, and evaluates correctly via real `go run`', async () => {
    const source = `
'use client'
import { createSignal } from '@barefootjs/client'
type Props = { count?: number }
export function C(props: Props) {
  const [n] = createSignal<number | undefined>(props.count)
  return <div>{-(n() ?? 0) < 0 ? <i>neg</i> : <i>nonneg</i>}</div>
}
`
    const adapter = new GoTemplateAdapter()
    const result = compileJSX(source.trimStart(), 'test.tsx', { adapter })
    expect(result.errors ?? []).toEqual([])
    const template = result.files?.find(f => f.path.endsWith('.tmpl'))?.content ?? ''
    // NOT `lt bf_neg or .N 0 0` — Go would read that as `lt` given `bf_neg`,
    // `or`, `.N`, `0`, `0` as five sibling args.
    // A nillable signal's `??` tests nil only, keeping a present `0` (#3783).
    expect(template).toContain('lt (bf_neg (index (or (bf_keep_nonnil .N) (bf_arr 0)) 0)) 0')

    try {
      const negHtml = await renderGoTemplateComponent({ source, adapter: new GoTemplateAdapter(), props: { count: 2 } })
      expect(negHtml).toContain('>neg<')
      expect(negHtml).not.toContain('>nonneg<')

      const nonnegHtml = await renderGoTemplateComponent({ source, adapter: new GoTemplateAdapter(), props: {} })
      expect(nonnegHtml).toContain('>nonneg<')
      expect(nonnegHtml).not.toContain('>neg<')
    } catch (err) {
      if (err instanceof GoNotAvailableError) {
        console.log('Skipping unary `??` e2e: go command not found')
        return
      }
      throw err
    }
  })

  test('a non-`.length` field access on a `??`-combined object is parenthesized, and reads the wrapped pipeline\'s field via real `go run`', async () => {
    // Both `a` and `b` are REQUIRED struct-typed props (never optional) —
    // an optional struct prop lowers to a generic `map[string]interface{}`
    // via JSON decode with a lowercase key, which a capitalized `.Field`
    // access can't reach (the same case-sensitive-lookup root cause as
    // #3275, independent of this parenthesization fix), so it can't tell a
    // correct wrap from a broken one. With a REQUIRED struct, `a` is a
    // proper Go struct value, always truthy, so `a() ?? b()` always
    // resolves to `a()` at runtime regardless of wrapping — the wrap only
    // changes what `.On` is read FROM. Unwrapped (`or .A .B.On`), the whole
    // `if` tests `.A` itself (a struct value: always truthy in Go
    // templates) and ignores `a.on` entirely, so it renders "on" no matter
    // what `a.on` is. Since #3824 step 7 the plan proves `a()` never nil, so
    // `a() ?? b()` is `a()` itself and the read is `.A.On`.
    const source = `
'use client'
import { createSignal } from '@barefootjs/client'
type Flag = { on: boolean }
type Props = { a: Flag; b: Flag }
export function C(props: Props) {
  const [a] = createSignal<Flag>(props.a)
  const [b] = createSignal<Flag>(props.b)
  return <div>{(a() ?? b()).on ? <i>on</i> : <i>off</i>}</div>
}
`
    const adapter = new GoTemplateAdapter()
    const result = compileJSX(source.trimStart(), 'test.tsx', { adapter })
    expect(result.errors ?? []).toEqual([])
    const template = result.files?.find(f => f.path.endsWith('.tmpl'))?.content ?? ''
    expect(template).toContain('{{if (bf_truthy ((index (or (bf_keep_nonnil .A) (bf_arr .B)) 0).On))}}')

    try {
      const offHtml = await renderGoTemplateComponent({
        source,
        adapter: new GoTemplateAdapter(),
        props: { a: { on: false }, b: { on: true } },
      })
      // A broken, unwrapped splice would render "on" here regardless of
      // `a.on`, since it tests the always-truthy struct `.A` rather than
      // reading `.A.On`.
      expect(offHtml).toContain('>off<')
      expect(offHtml).not.toContain('>on<')

      const onHtml = await renderGoTemplateComponent({
        source,
        adapter: new GoTemplateAdapter(),
        props: { a: { on: true }, b: { on: false } },
      })
      expect(onHtml).toContain('>on<')
      expect(onHtml).not.toContain('>off<')
    } catch (err) {
      if (err instanceof GoNotAvailableError) {
        console.log('Skipping member-after-`??` e2e: go command not found')
        return
      }
      throw err
    }
  })
})

describe('GoTemplateAdapter - scriptAssets (Vite late-binding)', () => {
  const CLIENT_COMPONENT = `
'use client'
import { createSignal } from '@barefootjs/client'
export function Counter() {
  const [count, setCount] = createSignal(0)
  return <button onClick={() => setCount(count() + 1)}>{count()}</button>
}
`

  test('emits one {{.Scripts.Register}} per URL, in order, when scriptAssets is set', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new GoTemplateAdapter().generate(ir, {
      scriptAssets: ['/assets/runtime-abc123.js', '/assets/counter-def456.js'],
    })
    const runtimeIdx = template.indexOf('{{.Scripts.Register "/assets/runtime-abc123.js"}}')
    const compIdx = template.indexOf('{{.Scripts.Register "/assets/counter-def456.js"}}')
    expect(runtimeIdx).toBeGreaterThanOrEqual(0)
    expect(compIdx).toBeGreaterThanOrEqual(0)
    expect(runtimeIdx).toBeLessThan(compIdx)
    expect(template).toContain('{{if .Scripts}}')
    expect(template).not.toContain('/static/client/barefoot.js')
    expect(template).not.toContain('Counter.client.js')
  })

  test('emits a single registration for a single-element scriptAssets array', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new GoTemplateAdapter().generate(ir, {
      scriptAssets: ['/assets/only-one.js'],
    })
    expect(template).toContain('{{.Scripts.Register "/assets/only-one.js"}}')
    expect(template.match(/\.Scripts\.Register/g)?.length).toBe(1)
  })

  test('an empty scriptAssets array emits no script registrations', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new GoTemplateAdapter().generate(ir, { scriptAssets: [] })
    expect(template).not.toContain('.Scripts.Register')
    expect(template).not.toContain('{{if .Scripts}}')
  })

  test('skipScriptRegistration still wins when scriptAssets is also set', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new GoTemplateAdapter().generate(ir, {
      skipScriptRegistration: true,
      scriptAssets: ['/assets/should-not-appear.js'],
    })
    expect(template).not.toContain('.Scripts.Register')
  })

  test('absent scriptAssets falls back to adapter-computed script paths', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const computed = new GoTemplateAdapter().generate(ir).template
    const explicitUndefined = new GoTemplateAdapter().generate(ir, { scriptAssets: undefined }).template
    expect(computed).toContain('{{.Scripts.Register "/static/client/barefoot.js"}}')
    expect(computed).toContain('{{.Scripts.Register "/static/client/Counter.client.js"}}')
    expect(explicitUndefined).toBe(computed)
  })
})

describe('GoTemplateAdapter - preloadAssets', () => {
  const CLIENT_COMPONENT = `
'use client'
import { createSignal } from '@barefootjs/client'
export function Counter() {
  const [count, setCount] = createSignal(0)
  return <button onClick={() => setCount(count() + 1)}>{count()}</button>
}
`

  test('non-empty preloadAssets + non-empty scriptAssets: preload registrations emitted, in order, before script registrations', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new GoTemplateAdapter().generate(ir, {
      scriptAssets: ['/assets/runtime-abc123.js', '/assets/counter-def456.js'],
      preloadAssets: ['/assets/index-pre1.js', '/assets/shared-pre2.js'],
    })
    const pre1Idx = template.indexOf('{{.Scripts.RegisterPreload "/assets/index-pre1.js"}}')
    const pre2Idx = template.indexOf('{{.Scripts.RegisterPreload "/assets/shared-pre2.js"}}')
    const script1Idx = template.indexOf('{{.Scripts.Register "/assets/runtime-abc123.js"}}')
    const script2Idx = template.indexOf('{{.Scripts.Register "/assets/counter-def456.js"}}')
    expect(pre1Idx).toBeGreaterThanOrEqual(0)
    expect(pre2Idx).toBeGreaterThan(pre1Idx)
    expect(script1Idx).toBeGreaterThan(pre2Idx)
    expect(script2Idx).toBeGreaterThan(script1Idx)
  })

  test('preloadAssets: [] emits no preload registration', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new GoTemplateAdapter().generate(ir, {
      scriptAssets: ['/assets/runtime-abc123.js'],
      preloadAssets: [],
    })
    expect(template).not.toContain('RegisterPreload')
    expect(template).toContain('{{.Scripts.Register "/assets/runtime-abc123.js"}}')
  })

  test('preloadAssets: undefined emits no preload registration', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new GoTemplateAdapter().generate(ir, {
      scriptAssets: ['/assets/runtime-abc123.js'],
      preloadAssets: undefined,
    })
    expect(template).not.toContain('RegisterPreload')
    expect(template).toContain('{{.Scripts.Register "/assets/runtime-abc123.js"}}')
  })

  test('preloadAssets non-empty but scriptAssets: [] emits no preload registration (preloads are only meaningful alongside a real script)', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new GoTemplateAdapter().generate(ir, {
      scriptAssets: [],
      preloadAssets: ['/assets/index-pre1.js'],
    })
    expect(template).not.toContain('RegisterPreload')
    expect(template).not.toContain('.Scripts.Register')
  })

  test('skipScriptRegistration: true suppresses both preloads and scripts', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new GoTemplateAdapter().generate(ir, {
      skipScriptRegistration: true,
      scriptAssets: ['/assets/runtime-abc123.js'],
      preloadAssets: ['/assets/index-pre1.js'],
    })
    expect(template).not.toContain('RegisterPreload')
    expect(template).not.toContain('.Scripts.Register')
  })

  // Regression guard: a previous attempt emitted a literal
  // `<link rel="modulepreload">` tag directly into the component template,
  // which injected a rendered DOM node before the component's root and
  // broke hydration across all eight integrations (blade, erb,
  // go-template, jinja, mojolicious, rust, twig, xslate). Preload hints
  // must ONLY ever be emitted as no-output register statements (here,
  // `{{.Scripts.RegisterPreload "..."}}`) that the adapter's runtime later
  // renders itself — never as literal markup baked into the template.
  test('never emits a literal <link tag into the template', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new GoTemplateAdapter().generate(ir, {
      scriptAssets: ['/assets/runtime-abc123.js'],
      preloadAssets: ['/assets/index-pre1.js'],
    })
    expect(template).not.toContain('<link')
  })
})

describe('GoTemplateAdapter - #2674 anonymous object types synthesize named structs', () => {
  // Plan A: a type with no name — an inline array-element type or a nested
  // anonymous property inside a named type — used to lower to
  // `map[string]interface{}` with DELIBERATELY PascalCased keys
  // (`bakeInlineObjectAsGoMap`, #2087/#1487: `html/template`'s dot access on
  // a map does an exact-string `MapIndex`). SSR rendered fine off that
  // convention, but `BfPropsAttr`'s `json.Marshal` ships the SAME map, so
  // the hydration payload leaked Go casing (`{"Name":"Ada"}` instead of
  // `{"name":"Ada"}`). `emitSynthPropStructs` now synthesizes a
  // deterministically-named, json-tagged struct for these types instead, so
  // the SAME value bakes as a typed struct literal and `json.Marshal`
  // produces the correct camelCase payload without changing SSR at all.

  test('inline array-element type synthesizes a named json-tagged struct (case i)', () => {
    // `items: { id: number; tags: string[] }[]` has no backing
    // `TypeDefinition` at all — only `ir.metadata.propsParams`' own
    // `TypeInfo` tree carries its shape.
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
function TaggedList(props: { items: { title: string; tags: string[] }[] }) {
  return <ul>{props.items.map((p) => <li key={p.title}>{p.title}</li>)}</ul>
}
export { TaggedList }
`)
    const types = adapter.generateTypes(ir)!
    expect(types).toContain('type TaggedListItemsItem struct {')
    expect(types).toContain('Title string `json:"title"`')
    expect(types).toContain('Tags []string `json:"tags"`')
    // The Input/Props field is a typed struct slice, not the old
    // `[]map[string]interface{}` fallback. Scoped to the field itself —
    // `BfCallerProps map[string]interface{}` (#2684) legitimately appears
    // elsewhere in every generated Props struct now.
    expect(types).toMatch(/Items \[\]TaggedListItemsItem/)
    expect(types).not.toMatch(/Items \[?\]?map\[string\]interface\{\}/)
  })

  test('nested anonymous property inside a NAMED type synthesizes a named struct (case ii, Row.user)', () => {
    // `Row` is a real `TypeDefinition`; its `user` property has no name of
    // its own — only `ir.metadata.typeDefinitions` carries `Row`'s property
    // list (a `{kind:'interface', raw:'Row'}` prop reference does not).
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

type Row = { id: string; user: { name: string } }
export function NestedNames() {
  const [rows, setRows] = createSignal<Row[]>([
    { id: "r1", user: { name: "Ada" } },
    { id: "r2", user: { name: "Grace" } },
  ])
  return (
    <ul onClick={() => setRows((r) => r)}>
      {rows().map(({ id, user: { name } }) => (
        <li key={id}>{name}</li>
      ))}
    </ul>
  )
}
`)
    const types = adapter.generateTypes(ir)!
    expect(types).toContain('type RowUser struct {')
    expect(types).toContain('Name string `json:"name"`')
    expect(types).toContain('User RowUser `json:"user"`')
    // The signal's inline initial value bakes through the STRUCT literal
    // path, not `bakeInlineObjectAsGoMap`'s capitalized-key map convention.
    expect(types).toContain('Row{ID: "r1", User: RowUser{Name: "Ada"}}')
    // Scoped to the `User` field itself — `BfCallerProps
    // map[string]interface{}` (#2684) legitimately appears elsewhere in
    // every generated Props struct now.
    expect(types).not.toMatch(/User map\[string\]interface\{\}/)
  })

  test('a synthesized-name collision falls back to a source-keyed map', () => {
    // `synthesizeStructFromSignal`'s existing collision precedent
    // (#1680, `keeps nil when the synthesised name collides with a user
    // type`), mirrored for `emitSynthPropStructs`: when the deterministic
    // name (`Row><Prop>`) is already taken by a real user type, synthesis
    // is declined for that type. Its value and member reads use the
    // source-keyed map representation.
    const adapter = new GoTemplateAdapter()
    const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"

type RowUser = { handle: string }
type Row = { id: string; user: { name: string } }
export function NestedNames() {
  const [rows] = createSignal<Row[]>([{ id: "r1", user: { name: "Ada" } }])
  return <ul>{rows().map(({ id, user: { name } }) => <li key={id}>{name}</li>)}</ul>
}
`)
    const { types, template } = adapter.generate(ir)
    // The user's own `RowUser` struct is emitted, untouched...
    expect(types).toContain('type RowUser struct {')
    expect(types).toContain('Handle string `json:"handle"`')
    // ...and `Row.user` — whose synthesized name collides with it — falls
    // back to the map convention rather than being silently mistyped as
    // the unrelated user type.
    expect(types).toMatch(/User map\[string\]interface\{\}/)
    expect(types).toContain('bf.SourceMap{"name": "Ada"}')
    expect(template).toContain('bf_get_exact $__bf_item0.User "name"')
  })

  test('real go-run render: bf-p carries camelCase keys for an inline array-element prop (case i)', async () => {
    // `"use client"`: a component without it serializes no props (#4100).
    const source = `
'use client'
function TaggedList(props: { items: { title: string; tags: string[] }[] }) {
  return <ul>{props.items.map((p) => <li key={p.title}>{p.title}</li>)}</ul>
}
export { TaggedList }
`
    let html: string
    try {
      html = await renderGoTemplateComponent({
        source,
        adapter: new GoTemplateAdapter(),
        props: { items: [{ title: 'Alpha', tags: ['a', 'b'] }] },
      })
    } catch (err) {
      if (err instanceof GoNotAvailableError) return // Go toolchain not installed on this host
      throw err
    }
    const bfPMatch = html.match(/bf-p="([^"]*)"/)
    expect(bfPMatch).not.toBeNull()
    const decoded = bfPMatch![1]
      .replace(/&#34;/g, '"')
      .replace(/&quot;/g, '"')
    const payload = JSON.parse(decoded)
    expect(payload).toEqual({ items: [{ title: 'Alpha', tags: ['a', 'b'] }] })
  })

  test('real go-run render: a signal-backed nested anonymous object is baked into SSR HTML but excluded from bf-p (#2672)', async () => {
    // `rows` here is a SIGNAL, not a prop — `NestedNames` takes no props at
    // all. Its data still resolves the synthesized-struct-type branch of
    // `emitPropsDataFields` (the case ii struct-synthesis this describe
    // block exists to cover), so this doubles as a real-go-run confirmation
    // that branch's json tag is also `-` now, not just the general one.
    // `{{.Field}}` SSR access is unaffected by json tags — the rendered
    // `<li>Ada</li>` still bakes correctly; only `bf-p` (component-internal
    // signal state, not caller input) drops the redundant `rows` key.
    const source = `
"use client"
import { createSignal } from "@barefootjs/client"

type Row = { id: string; user: { name: string } }
export function NestedNames() {
  const [rows] = createSignal<Row[]>([{ id: "r1", user: { name: "Ada" } }])
  return <ul>{rows().map(({ id, user: { name } }) => <li key={id}>{name}</li>)}</ul>
}
`
    let html: string
    try {
      html = await renderGoTemplateComponent({ source, adapter: new GoTemplateAdapter() })
    } catch (err) {
      if (err instanceof GoNotAvailableError) return // Go toolchain not installed on this host
      throw err
    }
    // SSR HTML still bakes the signal's initial data — unaffected by the
    // json tag, since `{{.Field}}` template access doesn't consult it.
    expect(html).toContain('<li')
    expect(html).toContain('Ada')
    // No props at all on this component: there is no payload to serialize, so
    // the root writes no `bf-p`, as the reference does (a component that
    // declares props but was passed none still writes `bf-p="{}"`, #2684).
    expect(html).not.toContain('bf-p=')
  })

  // #2684 end-to-end: an omitted optional prop must not resurrect the
  // author's default, or a `null`, in the wire payload — and an EXPLICIT
  // falsy/zero value the caller DID pass must still come through.
  test('real go-run render: bf-p carries only caller-supplied keys — omitted optional absent, explicit zero present, required always present', async () => {
    const source = `
'use client'
import { createSignal } from '@barefootjs/client'
export function C(props: { x?: number; label?: string; name: string }) {
  const [x] = createSignal(props.x ?? 7)
  return <div data-name={props.name}>{x()}</div>
}
export { C }
`
    let htmlOmitted: string
    let htmlExplicitZero: string
    try {
      htmlOmitted = await renderGoTemplateComponent({
        source,
        adapter: new GoTemplateAdapter(),
        props: { name: 'Ada' },
      })
      htmlExplicitZero = await renderGoTemplateComponent({
        source,
        adapter: new GoTemplateAdapter(),
        props: { name: 'Ada', x: 0 },
      })
    } catch (err) {
      if (err instanceof GoNotAvailableError) return // Go toolchain not installed on this host
      throw err
    }
    const decode = (html: string) => {
      const m = html.match(/bf-p="([^"]*)"/)
      expect(m).not.toBeNull()
      return JSON.parse(m![1].replace(/&#34;/g, '"').replace(/&quot;/g, '"'))
    }
    // `x` omitted: no baked `7`, no `null` — the key is simply absent, as
    // is the omitted `label`.
    expect(decode(htmlOmitted)).toEqual({ name: 'Ada' })
    // `x: 0` explicitly passed: present with the caller's real value, not
    // coalesced away or confused with "absent".
    expect(decode(htmlExplicitZero)).toEqual({ name: 'Ada', x: 0 })
  })
})

describe('GoTemplateAdapter - collectStringValueNames resolves renamed body-destructured prop aliases (#2894)', () => {
  // Sibling gap to #2883 (Mojolicious): a `+` concat against a bare-props-form
  // BODY-destructured, RENAMED prop (`const { fallbackLabel: skipLabel } =
  // props`, the #2788 alias family) previously had no witness in
  // `collectStringValueNames`, so `isStringConcatBinary` fell through to
  // numeric `bf_add` instead of `bf_concat_str` — Go's `bf_add` coerces both
  // operands through `toFloat64`, so a string operand silently becomes `0`.
  test('a `+` concat against a renamed body-destructured prop lowers to bf_concat_str, not bf_add', () => {
    const result = compileAndGenerate(`
'use client'
import { createSignal } from '@barefootjs/client'

type Todo = { id: number; label: string }

export function ConcatRenamedProp(props: { fallbackLabel: string }) {
  const { fallbackLabel: skipLabel } = props
  const [todos] = createSignal<Todo[]>([{ id: 1, label: 'Alpha' }])
  return (
    <ul>
      {todos().map(t => (
        <li key={t.id}>{t.label + skipLabel}</li>
      ))}
    </ul>
  )
}
`)
    expect(result.template).toContain('bf_concat_str .Label $.FallbackLabel')
    expect(result.template).not.toContain('bf_add .Label $.FallbackLabel')
  })
})

// A wrapper-slice loop row (`opts.map(o => <Chip>…</Chip>)`) builds the
// components nested in its forwarded children ONCE in the parent's
// constructor (`child_<Field> := New<Child>Props(...)`), shared by every row.
// That construction used to carry its own literal-only copy of the child-prop
// lowering, so `<Mark on={highlight()}>` silently fell back to Go's zero
// value. It now goes through the same `lowerChildInputFields` as a non-loop
// child; a row-dependent prop is left to per-row delivery, and a
// row-independent prop it can't lower refuses instead of vanishing.
describe('GoTemplateAdapter - loop-row child construction lowers props like a non-loop child', () => {
  const compileRow = (markProps: string) => {
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
function Chip({ children }: { children?: any }) {
  return <span class="chip">{children}</span>
}
function Mark({ on, tone, children }: { on?: boolean; tone?: string; children?: any }) {
  return <em data-hl={on ? '' : undefined} data-tone={tone}>{children}</em>
}
type Opt = { id: string; label: string; tone: string }
const opts: Opt[] = [{ id: 'a', label: 'A', tone: 'warm' }, { id: 'b', label: 'B', tone: 'cool' }]
export function Row() {
  const [highlight] = createSignal(true)
  const [ready] = createSignal(false)
  return (
    <div>
      {opts.map(o => (
        <Chip key={o.id}>
          <Mark ${markProps}>{o.label}</Mark>
        </Chip>
      ))}
    </div>
  )
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    const types = result.files.find(f => f.type === 'types')!.content
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    const start = types.indexOf('child_MarkSlot1 := NewMarkProps(MarkInput{')
    const ctor = start === -1 ? '' : types.slice(start, types.indexOf('\t})', start))
    return { ctor, template, bf101: result.errors.filter(e => e.code === 'BF101') }
  }

  test("a nested component's signal prop is lowered into the shared constructor", () => {
    const { ctor, bf101 } = compileRow('on={highlight()}')
    expect(bf101).toEqual([])
    expect(ctor).toContain('BfMount: "s1",')
    expect(ctor).toContain('On: bf.Coerce(MarkInput{}.On, true),')
  })

  test('a prop reading the row is left out of the constructor and re-applied per row', () => {
    const { ctor, template, bf101 } = compileRow('tone={o.tone}')
    expect(bf101).toEqual([])
    expect(ctor).toContain('BfMount: "s1",')
    expect(ctor).not.toContain('Tone:')
    expect(template).toContain('(bf_with_props .MarkSlot1 "Tone" .Tone)')
  })

  // `padStart` is outside the runtime evaluator's surface (#3437), so no
  // lowering path covers this row-independent value.
  test('a row-independent prop the constructor cannot lower refuses with BF101', () => {
    const { ctor, bf101 } = compileRow("on={String(highlight()).padStart(5) === ' true'}")
    expect(ctor).not.toContain('On:')
    expect(bf101).toHaveLength(1)
    expect(bf101[0].message).toContain("Prop 'on' on <Mark> inside a loop row")
    expect(bf101[0].suggestion?.escape).toEqual([{ kind: 'client-directive' }])
  })

  test('the /* @client */ escape on that prop lifts the refusal', () => {
    const { ctor, bf101 } = compileRow("on={/* @client */ String(highlight()).padStart(5) === ' true'}")
    expect(bf101).toEqual([])
    expect(ctor).not.toContain('On:')
  })

  // The forwarded children render as their own define whose data is the row
  // wrapper, so a `{{range}}` variable of the calling template (`$i`) is not
  // in scope there. The call site hands it over in the wrapper's
  // `BfRowVars`, and the define rebinds it before the re-applied prop reads
  // it.
  test('a prop reading the row index is re-applied through the row wrapper\'s BfRowVars', () => {
    const result = compileJSX(`
'use client'
function Chip({ children }: { children?: any }) {
  return <span class="chip">{children}</span>
}
function Mark({ pos, children }: { pos?: number; children?: any }) {
  return <em data-pos={pos}>{children}</em>
}
type Opt = { id: string; label: string }
const opts: Opt[] = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]
export function Row() {
  return <div>{opts.map((o, i) => (<Chip key={o.id}><Mark pos={i}>{o.label}</Mark></Chip>))}</div>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).toContain('(bf_with_props . "BfRowVars" (bf_map "i" $i))')
    expect(template).toContain('{{$i := index .BfRowVars "i"}}{{template "Mark" (bf_with_children (bf_with_props .MarkSlot1 "Pos" $i) ')
    expect(result.errors.filter(e => e.code === 'BF101')).toEqual([])
  })

  // Inside a nested loop of the forwarded children the dot is the inner
  // row, so the calling row is read through its own range variable (`$o`),
  // which the define binds to its data, the row wrapper (#3596). A read
  // outside a nested loop is the dot itself and binds nothing.
  test('the row value read from a nested filter predicate is rebound to the define\'s dot', () => {
    const compileDefine = (body: string) => {
      const result = compileJSX(`
'use client'
function Chip({ children }: { children?: any }) {
  return <span class="chip">{children}</span>
}
type Row = { id: string; label: string; tags: string[] }
export function Rows(props: { rows: Row[] }) {
  return <div>{props.rows.map((o) => (<Chip key={o.id}>${body}</Chip>))}</div>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
      expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
      const template = result.files.find(f => f.type === 'markedTemplate')!.content
      return template.split('\n').find(l => l.includes('{{define "Rows__loop_children_'))!
    }
    const nested = compileDefine('<ul>{o.tags.filter(t => t !== o.label).map(t => <li key={t}>{t}</li>)}</ul>')
    expect(nested).toContain('{{define "Rows__loop_children_s2"}}{{$o := .}}')
    expect(nested).toContain('{{if bf_ne . $o.Label}}')
    const direct = compileDefine('<a title={o.id}>{o.label}</a>')
    expect(direct).not.toContain('$o')
   }, 30_000)

  // The row wrapper carries no field for the parent's own state, so a prop
  // that reads the index AND an outer signal (the data-table selection
  // demo's `checked={selected()[index]}`) can't be evaluated inside the
  // define; it keeps the shared instance's value, and nothing is handed over.
  test('a prop reading the row index and outer state is not re-applied', () => {
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
function Chip({ children }: { children?: any }) {
  return <span class="chip">{children}</span>
}
function Mark({ on, children }: { on?: boolean; children?: any }) {
  return <em data-on={on}>{children}</em>
}
type Opt = { id: string; label: string }
const opts: Opt[] = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]
export function Row() {
  const [selected] = createSignal([true, false])
  return <div>{opts.map((o, i) => (<Chip key={o.id}><Mark on={selected()[i]}>{o.label}</Mark></Chip>))}</div>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).not.toContain('BfRowVars')
    expect(template).not.toContain('bf_with_props .MarkSlot1')
  })
})

describe('dataPointDivergences', () => {
  for (const [point, { limitation }] of Object.entries(dataPointDivergences)) {
    test(`[${point}] cites an existing limitation`, () => {
      expect(
        findLimitation(limitation),
        `'${point}' cites limitation '${limitation}', which is not in the registry: ` +
          'if it graduated, the data point renders like Hono now, so delete this skip too',
      ).toBeDefined()
    })
  }
})

describe('GoTemplateAdapter - string-literal union aliases from the IR (#3542)', () => {
  test('an exported, multi-line or double-quoted union is a string alias; a mixed union is not', () => {
    const adapter = new GoTemplateAdapter()
    const types = adapter.generateTypes(compileToIR(`
export type Mode =
  | 'light'
  | 'dark'
type Tone = "warm" | "cool"
type Size = 'auto' | number

export function Shapes(props: { mode: Mode; tone: Tone; size: Size }) {
  return <p data-mode={props.mode} data-tone={props.tone}>{props.size}</p>
}
`, adapter))!
    expect(types).toContain('type Mode = string')
    expect(types).toContain('type Tone = string')
    expect(types).not.toContain('type Size = string')
    expect(types).toContain('Size interface{} `json:"size"`')
  })
})

describe('GoTemplateAdapter - union alias signal seeds (#3542 review)', () => {
  test('a parenthesized union is a string alias and a mixed union keeps its scalar seeds', () => {
    const adapter = new GoTemplateAdapter()
    const types = adapter.generateTypes(compileToIR(`
'use client'
import { createSignal } from '@barefootjs/client'
type Mode = 'a' | ('b')
type Size = 'auto' | number

export function Seeds() {
  const [mode] = createSignal<Mode>('a')
  const [size] = createSignal<Size>('auto')
  const [count] = createSignal<Size>(3)
  return <p data-mode={mode()} data-size={size()}>{count()}</p>
}
`, adapter))!
    expect(types).toContain('type Mode = string')
    expect(types).toMatch(/^\s+Mode: "a",$/m)
    expect(types).toMatch(/^\s+Size: "auto",$/m)
    expect(types).toMatch(/^\s+Count: 3,$/m)
  })
})

describe('GoTemplateAdapter - refusals carried as results, not marker text (#3542)', () => {
  test('a find() predicate with no Go lowering reports one BF101 and keeps the template valid', () => {
    const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'

type Item = { id: number; tags: string[] }

export function FindRefused() {
  const [items] = createSignal<Item[]>([])
  return <p>{items().find(i => i.tags.some(t => t === 'a'))?.id}</p>
}
`.trimStart(), 'test.tsx', { adapter: new GoTemplateAdapter() })
    const template = result.files.find(f => f.type === 'markedTemplate')?.content ?? ''
    expect(result.errors.filter(e => e.code === 'BF101')).toHaveLength(1)
    // The refused predicate becomes `false`: the BF101 fails the build, and
    // the template still parses.
    expect(template).toContain('{{range .Items}}{{if false}}{{.ID}}{{break}}{{end}}{{end}}')
    expect(template).not.toContain('UNSUPPORTED')
  })

  test('the emitter backstop reports BF101 and emits a valid value', () => {
    const adapter = new GoTemplateAdapter()
    const state = (adapter as unknown as { state: { errors: { code: string; message: string }[] } }).state
    expect(adapter.unsupported('a.b()', 'no lowering')).toBe('""')
    expect(state.errors.map(e => e.code)).toEqual(['BF101'])
    expect(state.errors[0].message).toContain("'a.b()'")
  })
})

// =============================================================================
// Server components stay on the server (#4100)
// =============================================================================

describe('GoTemplateAdapter - server components (#4100)', () => {
  test('a no-directive component is no root, serializes nothing, and passes children through bf_from_server', () => {
    const { template, types } = compileAndGenerate(`
      import { Avatar } from './avatar'
      export function Profile({ token, name }: { token: string; name: string }) {
        return <section data-sig={token.length}><Avatar name={name} /></section>
      }
    `)
    // `bfServerHostAttrs`: the host link only, and only under a client parent.
    expect(template).toContain('bf-s="{{bfScopeAttr .}}" {{bfServerHostAttrs .}}')
    expect(template).not.toContain('bfHydrationAttrs')
    expect(template).not.toContain('bfPropsAttr')
    expect(template).toContain('{{template "Avatar" (bf_from_server "Avatar" .AvatarSlot0)}}')
    // The marker the runtime reads to tell a server component's Props.
    expect(types).toContain('\tBfNoHost bool `json:"-"`')
  })

  test('a fragment-rooted no-directive component writes its scope id alone', () => {
    const { template } = compileAndGenerate(`
      export function Row({ token, name }: { token: string; name: string }) {
        return <><dt data-sig={token.length}>name</dt><dd>{name}</dd></>
      }
    `)
    expect(template).toContain('{{bfServerScopeComment .}}')
    expect(template).not.toContain('{{bfScopeComment .}}')
  })

  test('a no-directive component registers no client module of its own', () => {
    // The default compile path (no `scriptAssets`): `<Name>.client.js` is
    // not built for a server component, so nothing registers it.
    const { template } = compileAndGenerate(`
      import { Avatar } from './avatar'
      export function Profile({ name }: { name: string }) {
        return <section title={name}><Avatar name={name} /></section>
      }
    `)
    expect(template).not.toContain('.Scripts.Register')
  })

  test('a "use client" component keeps its root attributes and calls children directly', () => {
    const { template, types } = compileAndGenerate(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      import { Avatar } from './avatar'
      export function Panel({ name }: { name: string }) {
        const [open, setOpen] = createSignal(false)
        return <div onClick={() => setOpen(!open())}><Avatar name={name} /></div>
      }
    `)
    expect(template).toContain('{{bfHydrationAttrs .}} {{bfPropsAttr .}}')
    expect(template).toContain('{{template "Avatar" .AvatarSlot0}}')
    expect(template).not.toContain('bf_from_server')
    expect(template).toContain('{{.Scripts.Register "/static/client/Panel.client.js"}}')
    expect(types).not.toContain('BfNoHost')
  })
})

test.each([
  '<section><Child n={props.rows.filter(async row => row.on).length} /></section>',
  '<p>{props.rows.some(async row => row.on) ? "yes" : "no"}</p>',
  '<p>{props.rows.every(function* (row) { return row.on }) ? "yes" : "no"}</p>',
])('non-synchronous predicates report BF101 in %s', (jsx) => {
  const { errors } = compileJSX(`
    'use client'
    function Child(props: { n: number }) { return <p>{props.n}</p> }
    export function Parent(props: { rows: { on: boolean }[] }) { return ${jsx} }
  `, 'test.tsx', { adapter: new GoTemplateAdapter() })
  expect(errors.filter(e => e.severity === 'error').map(e => e.code)).toEqual(['BF101'])
})

// `bf_get` reads fields, not `.length`: routing it there would render the `??`
// fallback for a found string, silently. The template keeps failing to parse.
describe('find().length as an operand', () => {
  test('is not read through bf_get', () => {
    const { template } = compileAndGenerate(`
'use client'
import { createSignal } from '@barefootjs/client'
export function C() {
  const [items] = createSignal(['a', 'bye'])
  return <p>{items().find(t => t.length > 2)?.length ?? 7}</p>
}
`)
    expect(template).not.toContain('bf_get')
    expect(template).toContain('{{.Length}}')
  })
})
