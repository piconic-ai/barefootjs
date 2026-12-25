/**
 * BarefootJS ERB (Embedded Ruby) Template Adapter
 *
 * Generates ERB template files (.erb) from BarefootJS IR. Ported from the
 * Mojolicious EP adapter (`@barefootjs/mojolicious`) — EP (Embedded Perl)
 * maps 1:1 onto ERB (Embedded Ruby) for control flow and hydration-marker
 * shape; the substantive divergences are:
 *
 *   - **Variable model.** Templates receive exactly two locals: `bf`
 *     (runtime) and `v` (vars Hash, symbol keys). Every prop / signal /
 *     memo / module-constant reference lowers to `v[:name]` — never a bare
 *     Ruby local. Perl's uniform `$name` sigil doesn't need this split
 *     (a lexical `my $name` and a stash `$name` render identically); Ruby's
 *     bare-identifier ambiguity (reserved words, leading-uppercase =
 *     constant) is why props/signals/consts move to a Hash instead.
 *     Loop/block params are the one case that stays a bare Ruby local
 *     (`lib/ruby-naming.ts::rubyLocal`).
 *   - **Escaping.** Mojo's `<%= %>` auto-escapes; stdlib ERB does not — every
 *     text/attribute-value interpolation that was a plain mojo `<%= %>`
 *     becomes ERB `<%= bf.h(...) %>`. Every *raw* mojo `<%== %>` (runtime
 *     helper output, already HTML) becomes a plain ERB `<%= %>` (no `bf.h`
 *     — the plan's blanket EP→ERB mapping rule, applied mechanically
 *     everywhere so there's exactly one place to audit for escaping bugs).
 *   - **Ruby truthiness.** Ruby's falsy set is only `nil`/`false` — JS's is
 *     `false, 0, NaN, "", null/undefined`. Every JS conditional TEST (`if`,
 *     `&&`, `||`, `!`, `?:`) wraps in `bf.truthy?(...)`; ERB conditionals
 *     wrap the same way. See `expr/emitters.ts`'s file docstring for the
 *     `&&`/`||` operand-returning rewrite this forces.
 *   - **Content capture.** Mojo's `begin %>…<% end` block-capture (for
 *     forwarded JSX children / async fallback) has no ERB syntax analog;
 *     ERB captures by slicing the shared output buffer around the nested
 *     render (see `renderComponent` / `renderAsync`).
 *
 * See `expr/emitters.ts`, `expr/operand.ts`, and `lib/ruby-naming.ts` for
 * the rest of the Perl→Ruby emission-contract detail.
 */

import type {
  ComponentIR,
  IRNode,
  IRElement,
  IRText,
  IRExpression,
  IRConditional,
  IRLoop,
  IRComponent,
  IRFragment,
  IRSlot,
  IRIfStatement,
  IRProvider,
  IRAsync,
  IRProp,
  IRTemplatePart,
  AttrValue,
  TypeInfo,
  TemplatePrimitiveRegistry,
} from '@barefootjs/jsx'
import {
  DslTemplateAdapter,
  type IRNodeEmitter,
  type EmitIRNode,
  type AttrValueEmitter,
  parseExpression,
  planTest,
  planTextDisplay,
  planTestOfSource,
  stringifyParsedExpr,
  fallbackChainParts,
  planStyleObject,
  type ExpressionAttr,
  isSupported,
  isSupportedValue,
  providerObjectMembers,
  emitParsedExpr,
  emitIRNode,
  emitAttrValue,
  parseRecordIndexAccess,
  extractArrowBodyExpression,
  collectContextConsumers,
  isLowerableLoopDestructure,
  type ContextConsumer,
  lookupStaticRecordLiteral,
  spellStaticConstMember,
  lookupLiteralConst,
  childTemplateName,
  isEmptyComponentProps,
  isBooleanTypedPropRef,
  planAttrExpression,
  spellDestructureLocals,
  spellFilteredRow,
  spellSortedSource,
  type DestructureSpelling,
  type LoopRefusalSpelling,
  type LoopPlan,
  planSpreadAttr,
  planComponentProps,
  spellComponentProps,
  attrValueMayBeNullish,
  isAriaBooleanAttr,
  isBooleanResultExpr,
  hasClientInteractivity,
  renderElementShell, rawTextPartList, rawTextChildError,
  renderFragmentScope,
  renderDangerousInnerHtml,
  type ElementShellSpelling,
  inlineChildPropConst,
  inlineComputedConstAttr,
  inlineComputedConsts,
  containsComponentCall,
  isServerComponent,
  unitOpenedByElement,
} from '@barefootjs/jsx'
import { isExplicitStringCall } from './boolean-result.ts'
import type { ParsedExpr, LoopBindingPathSegment, EscapeKind, PrimitivePlan, BindingScope } from '@barefootjs/jsx'
import { isOpaqueLocalAccessorName } from '@barefootjs/jsx'
import { BF_SLOT, BF_COND, escapeHtml } from '@barefootjs/shared'

import type { ErbRenderCtx } from './lib/types.ts'
import { ERB_PRIMITIVE_EMIT_MAP } from './lib/constants.ts'
import {
  rubyLocal,
  rubyStringLiteral,
  rubySymbolKey,
  rubySymbolLiteral,
  rubyIdentifierFromMarkerId,
} from './lib/ruby-naming.ts'
import { renderSortMethod, EVAL_SPELLING } from './expr/array-method.ts'
import { staticValueToRuby } from './lib/static-value.ts'
import { ErbFilterEmitter, ErbTopLevelEmitter, CALLBACK_LOWERING, NATIVE_SAFE, truthyTest, numberLiteral } from './expr/emitters.ts'
import type { ErbEmitContext, ErbSpreadContext, ErbMemoContext } from './emit-context.ts'
import {
  conditionalSpreadToRuby,
  objectLiteralExprToRubyHash,
} from './spread/spread-codegen.ts'
import {
  generateContextConsumerSeed,
  generateDerivedMemoSeed,
} from './memo/seed.ts'
import { collectProviderDataNames, collectStringValueNames } from './props/prop-classes.ts'
import { ROW_INDEX_LOCAL, ROW_LOCAL, mayBeUnnamed, placementEntries, scopeHead, unitRuby, type EnclosingUnit } from './scope-placement.ts'

export type { ErbAdapterOptions } from './lib/types.ts'
import type { ErbAdapterOptions } from './lib/types.ts'

/**
 * Build a chained Ruby Hash/Array accessor from a `.map()` destructure
 * binding's structured `segments` path (#2087 Phase B) — walking `segments`
 * instead of string-parsing `LoopParamBinding.path` (repo rule: never parse
 * JS/TS syntax with regex or string matching). Each step reads through the
 * runtime's `bf.get`: a `field` step a symbol key (`:name` /
 * `:"data-priority"`, matching every item Hash's `JSON.parse(...,
 * symbolize_names: true)` construction), an `index` step a numeric Array
 * index (`0`). A miss is JS `undefined` (`UNDEF`), not Ruby's `nil`, which is
 * JS `null` (#3848 U4). Empty `segments` (a rest binding at the loop root)
 * returns `base` unchanged.
 */
function rubyAccessorFromSegments(base: string, segments: readonly LoopBindingPathSegment[]): string {
  let accessor = base
  for (const seg of segments) {
    accessor = `bf.get(${accessor}, ${seg.kind === 'index' ? seg.index : rubySymbolLiteral(seg.key)})`
  }
  return accessor
}

/**
 * How a lowered loop destructure binding reads off the row item. `segments`
 * is a fixed binding's full path from the item, or a rest binding's PARENT
 * prefix (possibly empty, at the loop root).
 */
const DESTRUCTURE_SPELLING: DestructureSpelling = {
  accessor: rubyAccessorFromSegments,
  // Native Ruby range-slice has different past-end nil semantics than JS
  // `Array.prototype.slice` (`arr[4..]` is `nil` where `arr.slice(4)` is
  // `[]`) — route through the runtime's `slice` helper (barefoot_js.rb) so
  // both edge cases (`from` at or past length) return `[]` like JS, matching
  // the Go/Perl ports.
  slice: (parent, from) => `bf.slice(${parent}, ${from}, bf.undefined)`,
  // A TRUE residual Hash (not an alias of the parent) via native
  // `Hash#except` (Ruby >= 3.0; CI pins 3.3) — so a member read (`rest.flag`
  // → `rest[:flag]`, `ErbTopLevelEmitter#member`) and the existing
  // `{...rest}` spread emit (`bf.spread_attrs`) both see only the
  // non-destructured keys, same as the Hono/CSR IIFE. Symbol keys match the
  // vars-Hash convention: every item Hash is built by
  // `JSON.parse(..., symbolize_names: true)`.
  omit: (parent, keys) => `${parent}.except(${keys.map((k) => rubySymbolLiteral(k)).join(', ')})`,
}

/** The wording of the BF104 loop refusal the plan decides; BF101 goes through `_recordExprBF101`. */
const LOOP_REFUSALS: Pick<LoopRefusalSpelling, 'destructureMessage' | 'destructureSuggestion'> = {
  destructureMessage: (param) =>
    `Loop callback uses an array/object destructure pattern (\`${param}\`) that the ERB adapter cannot lower — the rest binding is used in a way (bare value, or spread onto a component) that has no native Ruby accessor form.`,
  destructureSuggestion:
    `Options:\n` +
    `  1. Read the rest binding as a member access (\`rest.field\`) or spread it onto an intrinsic element (\`<li {...rest}>\`) instead of using it as a bare value.\n` +
    `  2. Mark the loop position as @client-only so the destructure runs in JS on the client.\n` +
    `  3. Move the loop into a primitive that the adapter registers explicitly.`,
}

/**
 * The `ErbAdapter` template adapter. Pass an instance as the `adapter` option of `@barefootjs/vite`.
 *
 * @since 0.18.0
 * @stability alpha
 */
export class ErbAdapter extends DslTemplateAdapter implements IRNodeEmitter<ErbRenderCtx> {
  name = 'erb'
  /** A no-directive component is server output only; its client children are their own roots (#4100). */
  override serverComponentsStayOnServer = true

  extension = '.erb'
  templatesPerComponent = true

  /**
   * Identifier-path callees the ERB runtime can render in template scope.
   * The relocate pass consults this map to mark matching calls as
   * template-safe so the surrounding expression stays inlinable; the SSR
   * template emitter substitutes the JS call with the registered Ruby
   * helper invocation.
   */
  templatePrimitives: TemplatePrimitiveRegistry = ERB_PRIMITIVE_EMIT_MAP

  private options: Required<ErbAdapterOptions>
  /**
   * Names that resolve to a real SSR template var (via `v[:name]`) — prop
   * param, signal getter, or memo. A `<Ctx.Provider value>` member
   * referencing a name NOT in this set is a client-only function (a local
   * handler const, or a signal setter) with no SSR value: it would read an
   * un-seeded vars-Hash key, so it's lowered to `nil` instead.
   */
  private providerDataNames: Set<string> = new Set()
  /**
   * Names the component declares as functions (local functions, function-valued
   * consts, signal setters), which tell a call's marked `function` props apart
   * from a handler that may hold `undefined` (`placementEntries`).
   */
  private functionNames: Set<string> = new Set()
  /**
   * The units of the elements being rendered that open one below the component's
   * root element, innermost first: where a call written here sits
   * (`placementEntries`). Pushed while an element's children render.
   */
  private enclosingUnits: EnclosingUnit[] = []
  /** Names the locals that hold the units of elements with a computed key (`renderElement`). */
  private unitLocalCounter = 0
  /** The component's root branches open different units (`IRMetadata.scopeUnits.rootVaries`). */
  private rootVaries = false

  constructor(options: ErbAdapterOptions = {}) {
    super()
    this.options = {
      clientJsBasePath: options.clientJsBasePath ?? '/static/components/',
      barefootJsPath: options.barefootJsPath ?? '/static/components/barefoot.js',
    }
  }

  protected readonly loopChildDiagnosticName = 'ERB'

  /**
   * Names (signal getters + props) whose value is a string. Ruby's `==`
   * doesn't drive equality-operator selection the way Perl's `eq`/`ne`
   * split does (see `props/prop-classes.ts`), but this set still gates
   * index-access Hash-vs-Array lowering (`expr/operand.ts`).
   */
  protected stringValueNamesFor(ir: ComponentIR): Set<string> {
    return collectStringValueNames(ir)
  }

  protected override resetAdapterState(ir: ComponentIR): void {
    this.providerDataNames = collectProviderDataNames(ir)
    this.functionNames = new Set([
      ...ir.metadata.localFunctions.map(fn => fn.name),
      ...ir.metadata.localConstants.filter(c => c.parsed?.kind === 'arrow').map(c => c.name),
      ...ir.metadata.signals.flatMap(signal => (signal.setter ? [signal.setter] : [])),
    ])
    this.rootVaries = ir.metadata.scopeUnits?.rootVaries === true
    this.enclosingUnits = []
    this.unitLocalCounter = 0
  }

  protected contextConsumerSeed(ir: ComponentIR): string {
    return generateContextConsumerSeed(ir)
  }

  /**
   * The memo seeds, then the statement that names the instance
   * (`scopeHead`): after them, so a permanent key computed from a memo reads the
   * value the template computed. The name of the root's unit is fixed when the
   * root element opens one; a component whose root branches disagree names it
   * where the branch renders (`renderElement`).
   */
  protected derivedMemoSeed(ir: ComponentIR): string {
    const root = ir.metadata.scopeUnits?.root
    const own = root ? unitRuby(root, value => this.attrValueRuby(value)) : null
    return generateDerivedMemoSeed(this.memoCtx, ir, this.serverValueSettlements) + scopeHead(ir.metadata.componentName, !isServerComponent(ir), own)
  }

  /** An attribute value as a Ruby expression: a permanent key that is computed at render (`unitRuby`). */
  private attrValueRuby(value: AttrValue): string {
    switch (value.kind) {
      case 'literal': return rubyStringLiteral(String(value.value))
      case 'template': return this.convertTemplateLiteralPartsToRuby(value.parts)
      case 'expression': return value.parts
        ? this.convertTemplateLiteralPartsToRuby(value.parts)
        : this.convertExpressionToRuby(value.expr, value.parsed)
      default: return 'nil'
    }
  }

  /**
   * Whether `expr` is a bare reference to a boolean-TYPED prop
   * (`props.isActive` / destructured `isActive`) — used to route the
   * binding through `bool_str` even though the expression itself is
   * structurally opaque.
   */  /**
   * Whether an attribute-value expression should route through
   * `bf.bool_str` (single source of truth for all three attribute-emission
   * call sites that make this decision). Three witnesses (any one
   * suffices): the JS source structurally evaluates to a boolean
   * (`isBooleanResultExpr`), the attribute name is one of the ARIA
   * true/false(/mixed) names (`isAriaBooleanAttr` — the expression itself
   * may be opaque, e.g. `accepted()`), or the expression is a bare
   * reference to a boolean-TYPED prop (`isBooleanTypedPropRef`).
   *
   * EXCEPT when the expression is already a top-level `String(...)` call
   * (`isExplicitStringCall`): `convertExpressionToRuby` lowers that to
   * `bf.to_string(...)`, which for a real boolean already returns the
   * JS-correct `"true"`/`"false"` text — wrapping that STRING in
   * `bf.bool_str` again is a bug (Ruby has no falsy-string, so
   * `bf.bool_str("false")` always returns `"true"`), not a harmless
   * no-op. See `isExplicitStringCall`'s docstring for the full
   * Perl-vs-Ruby truthiness contrast.
   */
  private shouldWrapBoolStr(expr: string, name: string): boolean {
    if (isExplicitStringCall(expr)) return false
    return isBooleanResultExpr(expr) || isAriaBooleanAttr(name) || isBooleanTypedPropRef(expr, { propsObjectName: this.propsObjectName, booleanTypedProps: this.booleanTypedProps, isBound: (n) => this.scope.isBound(n) })
  }

  /**
   * Parse `cond ? value : undefined` (or `: null`), returning the
   * condition/consequent source spans, else `null`. Used for the
   * attribute-omission rule; mirrors the Mojo/Xslate adapters.
   */  /**
   * Inline a const (any scope) whose initializer is a pure numeric or
   * quoted string literal (`const totalPages = 5`) — function-scope
   * consts never reach the per-render vars Hash, so a bare `v[:totalPages]`
   * would read nil.
   */
  private resolveLiteralConst(name: string): string | null {
    const lit = lookupLiteralConst(name, this.localConstants, n => this.scope.isBound(n))
    if (lit === null) return null
    if (lit.kind === 'number') return numberLiteral(lit.value, null)
    if (lit.kind === 'boolean') return lit.text === 'true' ? 'true' : 'false'
    if (lit.kind === 'null') return 'nil'
    return rubyStringLiteral(lit.text)
  }

  private resolveStaticRecordLiteral(objectName: string, key: string): string | null {
    const hit = lookupStaticRecordLiteral(objectName, key, this.localConstants, name => this.scope.isBound(name))
    if (!hit) return null
    return hit.kind === 'number' ? hit.text : rubyStringLiteral(hit.text)
  }

  private resolveModuleStringConst(name: string): string | null {
    // A loop body introduces block-param bindings that shadow a module
    // const of the same name — never inline inside one.
    if (this.scope.isBound(name)) return null
    const value = this.moduleStringConsts.get(name)
    if (value === undefined) return null
    return rubyStringLiteral(value)
  }

  /** Whether `name` currently names a loop-bound Ruby local. See
   *  `ErbEmitContext.isLoopBoundName`'s docstring. */
  private isLoopBoundName(name: string): boolean {
    return this.scope.isBound(name)
  }

  // ===========================================================================
  // Script Registration
  // ===========================================================================

  protected generateScriptRegistrations(
    ir: ComponentIR,
    scriptBaseName?: string,
    scriptAssets?: string[],
    preloadAssets?: string[],
  ): string {
    // `scriptAssets`, when present (including `[]`), fully supersedes the
    // adapter-computed `barefootJsPath` / `clientJsBasePath` pair — see
    // `AdapterGenerateOptions.scriptAssets`. The caller (e.g. the Vite
    // plugin) has already decided the exact ordered URL list, including
    // whether any script is needed at all.
    if (scriptAssets) {
      if (scriptAssets.length === 0) return ''
      // `preloadAssets` is only meaningful alongside a non-empty
      // `scriptAssets` (see `AdapterGenerateOptions.preloadAssets`), and
      // every preload registration is emitted BEFORE every script
      // registration — a hint that arrives after the script it describes
      // is useless. Same `<%- ... -%>` no-output ERB tag as
      // `register_script`: the `<link rel="modulepreload">` itself is only
      // ever rendered by `Context#scripts` (barefoot_js.rb), never here.
      const lines = (preloadAssets ?? []).map((url) => `<%- bf.register_preload('${url}') -%>`)
      lines.push(...scriptAssets.map((url) => `<%- bf.register_script('${url}') -%>`))
      lines.push('')
      return lines.join('\n')
    }

    const hasInteractivity = hasClientInteractivity(ir)
    if (!hasInteractivity) return ''

    const name = scriptBaseName ?? ir.metadata.componentName
    const runtimePath = this.options.barefootJsPath
    const clientJsPath = `${this.options.clientJsBasePath}${name}.client.js`

    const lines: string[] = []
    lines.push(`<%- bf.register_script('${runtimePath}') -%>`)
    lines.push(`<%- bf.register_script('${clientJsPath}') -%>`)
    lines.push('')
    return lines.join('\n')
  }

  // ===========================================================================
  // Node Rendering
  // ===========================================================================

  /**
   * Public entry point for node rendering. Delegates to the shared
   * `IRNodeEmitter` dispatcher; per-kind logic lives in the
   * `IRNodeEmitter` methods below.
   */
  renderNode(node: IRNode): string {
    return emitIRNode<ErbRenderCtx>(node, this, {} as ErbRenderCtx)
  }

  // ===========================================================================
  // IRNodeEmitter implementation (ERB / Ruby)
  // ===========================================================================

  emitElement(node: IRElement, _ctx: ErbRenderCtx, _emit: EmitIRNode<ErbRenderCtx>): string {
    return this.renderElement(node)
  }

  emitText(node: IRText): string {
    // IRText carries the entity-DECODED value (Phase 1 decodes JSX
    // character references); re-escape for direct HTML emission.
    if (node.rawText) throw rawTextChildError()
    return escapeHtml(node.value)
  }

  /**
   * The whole text of a `<style>` / `<script>` (`IRElement.rawTextContent`,
   * #3934), printed through the runtime's `raw_text` in one call over every
   * part. The HTML parser decodes no character reference there, so the text
   * is not HTML-escaped; `raw_text` joins the parts and rewrites each `<`
   * that could begin markup, which is only sound over the whole text (an
   * end tag can be spelled across parts).
   */
  private renderRawTextContent(tag: NonNullable<IRText['rawText']>, parts: readonly (IRText | IRExpression)[]): string {
    const value = rawTextPartList(parts, rubyStringLiteral, expr => this.renderExpression(expr, true) || rubyStringLiteral(''))
    return `<%= bf.raw_text("${tag}", ${value}) %>`
  }

  emitExpression(node: IRExpression): string {
    return this.renderExpression(node)
  }

  emitConditional(node: IRConditional, _ctx: ErbRenderCtx, _emit: EmitIRNode<ErbRenderCtx>): string {
    return this.renderConditional(node)
  }

  emitLoop(node: IRLoop, _ctx: ErbRenderCtx, _emit: EmitIRNode<ErbRenderCtx>): string {
    return this.renderLoop(node)
  }

  emitComponent(node: IRComponent, _ctx: ErbRenderCtx, _emit: EmitIRNode<ErbRenderCtx>): string {
    const rendered = this.renderComponent(node)
    // #3141: see `wrapComponentRootScopeComment`'s docstring.
    return node.needsScopeComment ? this.wrapComponentRootScopeComment(rendered) : rendered
  }

  emitFragment(node: IRFragment, _ctx: ErbRenderCtx, _emit: EmitIRNode<ErbRenderCtx>): string {
    return renderFragmentScope(node, children => this.renderChildren(children), rendered => this.wrapComponentRootScopeComment(rendered))
  }

  emitSlot(node: IRSlot): string {
    return this.renderSlot(node)
  }

  emitIfStatement(node: IRIfStatement, _ctx: ErbRenderCtx, _emit: EmitIRNode<ErbRenderCtx>): string {
    return this.renderIfStatement(node)
  }

  emitProvider(node: IRProvider, _ctx: ErbRenderCtx, _emit: EmitIRNode<ErbRenderCtx>): string {
    // SSR context propagation: push the provider value onto the shared
    // controller context stack, render the children (descendant
    // `useContext` consumers read it via `bf.use_context`), then pop. The
    // push/pop bracket the children in the same render so the value scopes
    // exactly to the subtree — mirroring the client `provideContext`.
    // Both calls are actions (no output) — trimmed non-outputting tags.
    const value = this.providerValueRuby(node.valueProp, node.callbackKeys)
    const children = this.renderChildren(node.children)
    const name = node.contextName
    return (
      `<%- bf.provide_context('${name}', ${value}) -%>` +
      children +
      `<%- bf.revoke_context('${name}') -%>`
    )
  }

  /** Lower a `<Ctx.Provider value>` value prop to a Ruby expression. */
  private providerValueRuby(valueProp: IRProvider['valueProp'], callbackKeys?: readonly string[]): string {
    const v = valueProp.value
    if (v.kind === 'literal') {
      return typeof v.value === 'string' ? rubyStringLiteral(v.value) : String(v.value)
    }
    if (v.kind === 'expression') {
      const hashRuby = this.providerObjectLiteralRuby(v, callbackKeys)
      if (hashRuby !== null) return hashRuby
      return this.convertExpressionToRuby(v.expr)
    }
    if (v.kind === 'template') return this.convertTemplateLiteralPartsToRuby(v.parts)
    // Out-of-shape value (spread / jsx-children) — render as nil rather
    // than emit invalid Ruby; the consumer falls back to its default.
    return 'nil'
  }

  /**
   * Lower an object-literal provider value (`value={{ open: () => props.open
   * ?? false, onOpenChange: … }}`) to a Ruby Hash. The SSR lowering is a
   * per-member snapshot of what a consumer would READ during the same
   * render:
   *
   * - zero-param expression-body arrows are getters — lower the body (the
   *   value is fixed for the render, so the call-time indirection drops out)
   * - Callback members are client-only
   *   behavior SSR never invokes — lower to `nil`
   * - anything else lowers through the normal expression pipeline (so an
   *   unsupported getter body still refuses loudly with BF101)
   *
   * Keys keep their JS names verbatim (as symbol keys) so a consumer-side
   * `ctx.open` access maps onto the same key. Returns `null` when the
   * expression is not a plain object literal (spread / computed key) — the
   * caller falls back to the whole-expression path, which refuses those
   * shapes with BF101.
   */
  private providerObjectLiteralRuby(value: ExpressionAttr, callbackKeys?: readonly string[]): string | null {
    const members = providerObjectMembers(value, callbackKeys)
    if (members === null) return null
    const entries = members.map(m => {
      const key = rubySymbolKey(m.name)
      if (m.kind === 'function') return `${key} nil`
      const src = m.kind === 'getter' ? m.body : m.expr
      const object = m.parsedValue?.kind === 'object-literal'
        ? objectLiteralExprToRubyHash(this.spreadCtx, m.parsedValue)
        : null
      // A member whose value is a bare identifier that doesn't resolve to
      // a prop/signal/memo is a client-only function reference (a local
      // handler const like `scrollPrev`, or a signal setter like
      // `setCanScrollPrev`) — no SSR value, and emitting `v[:scrollPrev]`
      // would read an un-seeded vars-Hash key. Lower to nil.
      if ((!m.parsedValue || m.parsedValue.kind === 'identifier') && this.isClientOnlyContextIdentifier(src)) return `${key} nil`
      return `${key} ${object ?? this.convertExpressionToRuby(src)}`
    })
    return `{ ${entries.join(', ')} }`
  }

  /**
   * True when `src` is a bare identifier that doesn't resolve to a
   * prop/signal/memo or an SSR-inlinable module string const — i.e. a
   * client-only function reference in a context value (a local handler
   * const like `scrollPrev`, or a signal setter like `setCanScrollPrev`).
   * See `providerDataNames`. Module-scope string consts (`carouselClasses`)
   * ARE SSR-resolvable via `moduleStringConsts`, so they're excluded here.
   */
  private isClientOnlyContextIdentifier(src: string): boolean {
    const t = src.trim()
    if (!/^[A-Za-z_$][\w$]*$/.test(t)) return false
    return !this.providerDataNames.has(t) && !this.moduleStringConsts.has(t)
  }

  emitAsync(node: IRAsync, _ctx: ErbRenderCtx, _emit: EmitIRNode<ErbRenderCtx>): string {
    return this.renderAsync(node)
  }

  // ===========================================================================
  // Element Rendering
  // ===========================================================================

  renderElement(element: IRElement): string {
    // An element that opens a unit below the root is the unit of every call
    // written inside it (`enclosingUnits`).
    // A computed key is read once, where the element opens, into a local: a
    // loop below the element can bind the same name again, and the call reads
    // the unit the element named.
    const opened = element.needsScope ? null : unitOpenedByElement(element)
    if (!opened) return this.atRootUnit(element, renderElementShell(element, this.elementShell))
    const ruby = unitRuby(opened, value => this.attrValueRuby(value))
    const local = mayBeUnnamed(opened) ? `__bf_unit_${this.unitLocalCounter++}` : null
    this.enclosingUnits.unshift({ unit: opened, ruby: local ?? ruby })
    try {
      const rendered = this.atRootUnit(element, renderElementShell(element, this.elementShell))
      return local ? `<%- ${local} = ${ruby} -%>\n${rendered}` : rendered
    } finally {
      this.enclosingUnits.shift()
    }
  }

  /**
   * A root element that opens a unit, in a component whose roots disagree on
   * the unit they open: the instance is named again in this unit when this
   * branch renders (`Context#root_unit`), so its id, and the ids of what it
   * hosts, are the ones of this root. The id named for the context's unit
   * stays reserved and is not emitted.
   */
  private atRootUnit(element: IRElement, rendered: string): string {
    const unit = this.rootVaries && element.needsScope ? unitOpenedByElement(element) : null
    if (!unit) return rendered
    return `<%- bf.root_unit(${unitRuby(unit, value => this.attrValueRuby(value))}) -%>\n<%- ${ROW_LOCAL} = bf._row -%>\n${rendered}`
  }

  /**
   * Route an `ssrPortalOwnerScope`-flagged element's ALREADY-RENDERED markup
   * (the `bf-po` attribute already stamped on its own tag) into
   * `bf.register_portal_element` instead of leaving it in the main output
   * buffer at its source position (#3119).
   *
   * `rendered` is plain ERB source — literal HTML text interleaved with
   * `<%= %>` tags for the element's own dynamic parts (attrs/children) —
   * not yet-evaluated content, so it can't just be handed to
   * `register_portal_element` as a Ruby string literal the way a purely
   * static element could. This reuses the SAME output-buffer-slice
   * mechanism `renderComponent` already uses to capture forwarded JSX
   * children (see this file's header docstring, "Content capture"): mark
   * `_erbout`'s length, let the element render inline as normal ERB (its
   * embedded `<%= %>` tags evaluate and append to `_erbout` exactly as
   * they would anywhere else), then `slice!` the newly-appended span back
   * OUT of the buffer — so it never reaches the page at its source
   * position — into a local, and register that already-fully-evaluated
   * HTML string with the portal collector. Mirrors the Hono reference
   * adapter's `collectSsrPortalElement` (`packages/adapter-hono/src/
   * portals.tsx`) and the Go/Blade adapters' `wrapSsrPortalElement`,
   * adapted to ERB's own capture idiom instead of their
   * re-templating / `ob_start()` tricks.
   *
   * Reuses `childrenCaptureCounter` (shared with `renderComponent`'s named-
   * slot captures) for the local-variable suffix — the two call sites
   * never race (single-pass sequential emission), and a shared counter is
   * simpler than a second one that could theoretically collide with it.
   */
  private wrapSsrPortalElement(rendered: string): string {
    const suffix = `po${this.childrenCaptureCounter++}`
    const lenVar = `__bf_len_${suffix}`
    const rawVar = `__bf_praw_${suffix}`
    return `<% ${lenVar} = _erbout.length %>${rendered}<% ${rawVar} = _erbout.slice!(${lenVar}..); bf.register_portal_element(${rawVar}) %>`
  }

  // ===========================================================================
  // Expression Rendering
  // ===========================================================================

  renderExpression(expr: IRExpression, rawTextPart = false): string {
    // A `<style>` / `<script>` text child prints only as part of the whole
    // text (`renderRawTextContent`), where it is the bare value.
    if (expr.rawText && !rawTextPart) throw rawTextChildError()
    // @client: an ordinary claimed 'text' slot pair (slot unification A3,
    // spec/slot-unification.md §5-A3), empty at SSR since the expression
    // can't be evaluated server-side — the client's claim creates the
    // missing Text node on first write (A2's create-if-absent semantics).
    // Replaces the old unpaired `client:sN` comment, which nothing adopted.
    if (expr.clientOnly) {
      // Slot unification Step B: `client-only-elision.ts` already proved
      // `elidedPath` alone is enough for the claim plan — drop the marker.
      if (expr.markerless) return ''
      if (expr.slotId) {
        return `<%= bf.text_start("${expr.slotId}") %><%= bf.text_end %>`
      }
      return ''
    }

    // Thread the IR-carried `.parsed` tree through (mirrors go-template's
    // `convertExpressionToGo(expr.expr, classify, expr.parsed)`) so a
    // resolved bare-identifier `.map`/`.filter`/… callback
    // (`resolveCallbackMethodFunctionReferences`, #2206) isn't lost to a
    // fresh, unresolved re-parse of the raw string.
    // A `children ?? fallback` / `children || fallback` read prints the
    // children markup or the fallback, each as it prints alone, so the
    // display plan applies to the fallback only (`childrenFallbackOutput`).
    const fallbackRead = rawTextPart ? null : this.childrenFallbackOutput(expr)
    if (fallbackRead) return this.wrapTextSlot(expr, fallbackRead)
    // A boolean text child renders nothing, an array its items one after
    // another (#3824, `planTextDisplay`).
    const { display, parsed } = expr.parsed ? this.textChildPlan(expr.parsed) : { display: 'plain', parsed: undefined }
    const converted = this.convertExpressionToRuby(expr.expr, parsed)
    if (display === 'empty') return expr.slotId ? `<%= bf.text_start("${expr.slotId}") %><%= bf.text_end %>` : ''
    const rubyExpr = display === 'display' ? `bf.display(${converted})` : converted
    if (rawTextPart) return display === 'items' ? `bf.child_text(${converted}, raw: true)` : rubyExpr

    // A read of the `children` prop (`IRExpression.childrenRead`, decided in
    // Phase 1 from the binding, #3539) is pre-rendered HTML — captured via the
    // ERB output-buffer slice in `renderComponent` when THIS component was
    // itself invoked as a child, or materialized by `Context#render_child`
    // before the registered renderer runs. Mojo / Xslate don't need this
    // check: their runtimes bless the captured value itself (Mojo::ByteStream
    // / Kolon's `mark_raw`), so any later `<%= %>`/`<: :>` auto-escape
    // dispatches on the VALUE and skips already-raw content transparently.
    // Stdlib ERB's `<%=` has no such wrapper type (see
    // `BarefootJS::Backend::Erb#mark_raw`'s docstring — "there is nothing to
    // opt out of"), so the ADAPTER must decide raw-vs-escaped at this call
    // site instead: every other raw-HTML position (component forwarding,
    // spread_attrs, hydration markers) already routes around `bf.h`
    // structurally; a component reading its OWN `children` back as a text
    // expression was the one position still falling through the generic
    // escape-everything path. Emitting the same `bf.h(...)` wrap here would
    // double-encode markup the runtime already rendered. A `?? fallback` /
    // `|| fallback` read took `childrenFallbackOutput` above.
    const isChildrenRead = expr.childrenRead === 'bare' || expr.childrenRead === 'nullish-empty'
    const wrapped = display === 'items'
      ? this.itemsOutput(converted, isChildrenRead)
      : isChildrenRead ? rubyExpr : `bf.h(${rubyExpr})`
    return this.wrapTextSlot(expr, wrapped)
  }

  /**
   * The Ruby value an `items` display prints. A `children` prop typed as an
   * array holds an array only when it was passed as one; otherwise it takes
   * the same output as any other read of the children.
   */
  private itemsOutput(ruby: string, isChildrenRead: boolean): string {
    const items = `bf.h(bf.child_text(${ruby}))`
    return isChildrenRead ? `((${ruby}).is_a?(Array) ? ${items} : ${ruby})` : items
  }

  /** `<%= value %>`, between the text slot's markers when the expression has one. */
  private wrapTextSlot(expr: IRExpression, value: string): string {
    if (expr.slotId) {
      return `<%= bf.text_start("${expr.slotId}") %><%= ${value} %><%= bf.text_end %>`
    }
    return `<%= ${value} %>`
  }

  /**
   * The Ruby value a `children ?? fallback` / `children || fallback` read
   * prints (`IRExpression.childrenRead`, #3539, #3554): the children markup
   * as it is when present, else the fallback as it prints alone (escaped
   * text, or nothing for a boolean). A const holding the read (`const label
   * = props.children ?? 'x'`) is split through its initializer, the tree
   * `convertExpressionToRuby` spells for it. `null` for any other
   * expression, and for a const the inliner leaves as a name (limitation
   * `children-fallback-const-shadowed-read`), which prints as before.
   */
  private childrenFallbackOutput(expr: IRExpression): string | null {
    const op = expr.childrenRead === 'nullish-fallback' ? '??' : expr.childrenRead === 'or-fallback' ? '||' : null
    const read = op && expr.parsed ? inlineComputedConsts(expr.parsed, this.computedConsts) : null
    const chain = op && read ? fallbackChainParts(read, op) : null
    if (!chain) return null
    const children = this.convertExpressionToRuby(stringifyParsedExpr(chain.head), chain.head)
    const isItems = planTextDisplay(chain.head, this.operandTypingAt()) === 'items'
    const markup = isItems ? this.itemsOutput(children, true) : children
    const fallback = this.fallbackTextOutput(chain.fallback)
    if (op === '??') return `((${children}).nil? ? ${fallback} : ${markup})`
    return `(${truthyTest(this.testPlan(chain.head), children)} ? ${markup} : ${fallback})`
  }

  /** The Ruby value a fallback prints as a text child on its own: escaped text, or nothing for a boolean (`planTextDisplay`). */
  private fallbackTextOutput(fallback: ParsedExpr): string {
    // Spelled before an empty display is elided, so an unsupported fallback
    // is still refused (BF101), as `renderExpression` does.
    const { display, parsed } = this.textChildPlan(fallback)
    const ruby = this.convertExpressionToRuby(stringifyParsedExpr(parsed), parsed)
    if (display === 'empty') return "''"
    if (display === 'items') return this.itemsOutput(ruby, false)
    return `bf.h(${display === 'display' ? `bf.display(${ruby})` : ruby})`
  }

  // ===========================================================================
  // Conditional Rendering
  // ===========================================================================

  renderConditional(cond: IRConditional): string {
    if (cond.clientOnly && cond.slotId) {
      return `<%= bf.comment("cond-start:${cond.slotId}") %><%= bf.comment("cond-end:${cond.slotId}") %>`
    }

    // #3166: thread `cond.parsedCondition` through — see the attribute
    // emitter's matching comment above for why a fresh re-parse of the raw
    // string would lose a seeded `<action>.isPending()` / `.error()`
    // substitution.
    const condition = this.rubyTest(cond.condition, this.convertExpressionToRuby(cond.condition, cond.parsedCondition), cond.parsedCondition)
    const whenTrue = this.renderNode(cond.whenTrue)
    const whenFalse = this.renderNodeOrNull(cond.whenFalse)

    // When slotId is present, add bf-c marker.
    // Use comment markers for fragments (multiple sibling elements), attribute for single elements.
    const isFragmentBranch = cond.whenTrue.type === 'fragment' || cond.whenFalse.type === 'fragment'
    const useCommentMarkers = cond.slotId && isFragmentBranch

    let markedTrue = whenTrue
    let markedFalse = whenFalse
    if (cond.slotId && !useCommentMarkers) {
      markedTrue = this.addCondMarkerToFirstElement(whenTrue, cond.slotId)
      markedFalse = whenFalse ? this.addCondMarkerToFirstElement(whenFalse, cond.slotId) : whenFalse
    }

    // Inline, with no newline of our own around the tags (#3321): a newline
    // before `<%- if %>` or ending a branch rendered as whitespace between
    // the conditional and adjacent text (`x: off` for `x:{c ? 'on' : 'off'}`).
    let result: string
    if (useCommentMarkers) {
      // Fragment branches: use comment markers
      const inner = whenFalse
        ? `<% if ${condition} %>${whenTrue}<% else %>${whenFalse}<% end %>`
        : `<% if ${condition} %>${whenTrue}<% end %>`
      result = `<%= bf.comment("cond-start:${cond.slotId}") %>${inner}<%= bf.comment("cond-end:${cond.slotId}") %>`
    } else if (markedFalse) {
      result = `<% if ${condition} %>${markedTrue}<% else %>${markedFalse}<% end %>`
    } else if (cond.slotId) {
      // Conditional with no else: wrap with comment markers for client hydration
      result = `<%= bf.comment("cond-start:${cond.slotId}") %><% if ${condition} %>${whenTrue}<% end %><%= bf.comment("cond-end:${cond.slotId}") %>`
    } else {
      result = `<% if ${condition} %>${whenTrue}<% end %>`
    }

    return result
  }

  /**
   * Add bf-c attribute to the first HTML element in a branch. If no element
   * found, wrap with comment markers. Operates on already-emitted ERB
   * template TEXT (not JS/TS source), matching the Mojo/Go adapters'
   * identical marker-injection precedent.
   */
  private addCondMarkerToFirstElement(content: string, condId: string): string {
    const match = content.match(/^(<\w+)([\s>])/)
    if (match) {
      return content.replace(/^(<\w+)([\s>])/, `$1 ${BF_COND}="${condId}"$2`)
    }
    // Fall back to comment markers for non-element content
    return `<%= bf.comment("cond-start:${condId}") %>${content}<%= bf.comment("cond-end:${condId}") %>`
  }

  // ===========================================================================
  // Loop Rendering
  // ===========================================================================

  renderLoop(loop: IRLoop): string {
    // clientOnly loops must not render items at SSR time, but must still
    // emit the `loop:`/`/loop:` boundary marker pair (Hono and Go parity)
    // so the client runtime's mapArray() can locate the insertion anchor
    // when hydrating the array. The marker id disambiguates sibling
    // `.map()` calls under the same parent.
    if (loop.clientOnly) {
      return `<%= bf.comment("loop:${loop.markerId}") %><%= bf.comment("/loop:${loop.markerId}") %>`
    }

    // An array/object-destructure loop param (`([emoji, users]) => ...` or
    // `({ name, age }) => ...`) lowers to invalid Ruby block-param syntax in
    // general — Ruby has no destructuring-assignment analog for an arbitrary
    // nested pattern in a single statement. `isLowerableLoopDestructure`
    // (#2087) instead admits any FIXED-binding shape — single field, nested
    // field, array-index, any depth/mix (`{ user: { name } }`, `([k, v])`,
    // `{ cells: [head] }`) — by walking the binding's structured `segments`
    // path into a chained Ruby accessor (`__bf_item[:user][:name]`), plus
    // array-rest (`[first, ...tail]`, native `bf.slice`) and object-rest
    // (`{ id, ...rest }`, native `Hash#except`) whose every use is a member
    // read (`rest.flag`) or a `{...rest}` spread onto an intrinsic element.
    // Bare-value rest uses, a spread onto a component/provider, and
    // `.filter().map(destructure)` still have no Ruby scalar form → BF104.
    const loopPlan = this.loopPlanFor(loop, {
      resolveLiteralConst: (name) => this.resolveLiteralConst(name),
      callbackLowering: CALLBACK_LOWERING,
      spellStatic: staticValueToRuby,
    })
    this.recordLoopPlanRefusals(loop, loopPlan, {
      ...LOOP_REFUSALS,
      // ERB words BF101 like its expression refusals (`_recordExprBF101`),
      // at the component's location rather than the loop's.
      unresolvableConst: (constant) =>
        this._recordExprBF101(
          `Loop array \`${constant.name}\` is a const (module- or component-scope) computed from a runtime expression the ERB adapter cannot evaluate at SSR render time.`,
          `Options:\n1. Inline the array expression directly in the .map() call instead of a preceding const.\n2. Mark the loop position as @client-only so the array materialises on the client.\n3. Precompute the value server-side and pass it in as a prop.`,
          [{ kind: 'prop-precompute' }, { kind: 'client-directive' }],
        ),
    })

    // Loop array is a bare identifier naming a local const (module- or
    // component-scope, #2946) the adapter has no way to compute at SSR
    // render time. Only a pure-literal const (`resolveLiteralConst`) or a
    // pure-string const (`resolveModuleStringConst`) is ever inlined —
    // anything else (`const entries = Object.entries(props.x).filter(...)`)
    // falls through to the generic `v[:entries]` vars-Hash read, which is
    // never seeded (the ERB test/production vars-seed only covers props,
    // signals, and memos — see `test-render.ts::buildRubyProps`) and raises
    // a Ruby `NoMethodError` on `.length` at render time. This is a
    // pre-existing, orthogonal gap surfaced by #2087 widening the loop
    // destructure gate (`isLowerableLoopDestructure` now admits the
    // array-index destructure `static-array-from-props(-with-component)`
    // use, which used to be hidden behind the old destructure BF104) — it
    // reproduces identically with a non-destructured param, so it is NOT a
    // destructure-lowering limitation. Surface BF101 honestly instead of
    // emitting a loop bound that silently crashes / renders empty.
    // #2208/#2946: a loop source that is a fully-static array literal —
    // either inline (`[{ label: 'Alpha' }, ...].map(...)`) or a bare
    // identifier bound to a local const (module- or function-scope) whose
    // initializer has no prop/signal/function-call dependency — inlines as
    // a native Ruby array/hash literal below. Previously the INLINE shape
    // wasn't gated here at all (this check only ever inspected an
    // `identifier` array source) — it still ended up refusing via
    // `convertExpressionToRuby`'s generic `unsupported` object-literal path
    // (BF101, "Expression not supported"), which is what this loop-specific
    // check now also does deliberately, up front, for both shapes.
    // Canonical, position-accurate predicate (#2482 Stage 2) — the
    // enclosing loop scope's own membership.
    const staticArray = loopPlan.staticSource

    const rawArray = staticArray ?? this.convertExpressionToRuby(loop.array)
    // Apply sort if present: hoist the (possibly sorted) array into a Ruby
    // local BEFORE the index loop, so both the loop bound and the per-item
    // lookup reference the same materialised array — otherwise a sort
    // helper call spliced into both spots would run twice per render.
    let sortedHoist: string | null = null
    let array = rawArray
    if (loop.sortComparator) {
      sortedHoist = `bf_iter_${rubyIdentifierFromMarkerId(loop.markerId)}`
      array = sortedHoist
    }
    const param = loop.param

    // The row window (#3473): the row's scope around the preamble locals'
    // initializers, the children and the whole-item-conditional key anchor.
    // Per-row preamble locals (#2447) are emitted INSIDE the filter guard
    // below, matching JS evaluation order: a `.filter(p).map(cb)` chain never
    // runs `cb`'s body for a filtered-out item. `bf.escape_comment_key`
    // (#2795 follow-up) both stringifies the key and neutralizes `-` so it
    // can't spell `-->` and close the comment early — see its doc in
    // `barefoot_js.rb`.
    // The row's key, evaluated in the row's own scope, for the row path of the
    // components in the row (spec/scope-ids.md "Positions").
    let rowKey: string | null = null
    const { row, preamble: preambleLines, body: rowBody } = this.renderLoopRow(loop, {
      enter: () => {
        rowKey = this.rowKeyRuby(loop)
      },
      preamble: (d) => `<%- ${rubyLocal(d.name)} = ${this.convertExpressionToRuby(d.raw, d.valueParsed)} -%>`,
      keyAnchor: (key) => `<%= bf.comment("loop-i:" + bf.escape_comment_key(${this.convertExpressionToRuby(key)})) %>`,
    })
    const children = rowKey === null
      ? rowBody
      : `<%- bf.row_scope(${ROW_LOCAL}, ${rowKey}) do |${ROW_LOCAL}| -%>\n${rowBody}\n<%- end -%>`

    // A name the filter predicate captures from an enclosing row that this
    // loop's own block binds again would read the block param inside the
    // loop; keep the enclosing value under a loop-scoped local (#3402).
    const captureAliases = loopPlan.captureAliases
    const lines: string[] = []
    // Scoped per-call-site marker so sibling `.map()`s under the same
    // parent each get their own reconciliation range.
    lines.push(`<%= bf.comment("loop:${loop.markerId}") %>`)
    for (const { name, alias } of captureAliases) lines.push(`<%- ${alias} = ${rubyLocal(name)} -%>`)
    if (sortedHoist) {
      // Evaluator-first: serialize the comparator + emit `bf.sort_eval`;
      // fall back to the structured `bf.sort` for a comparator the
      // evaluator can't model (e.g. `localeCompare`).
      //
      // The hoisted sort runs OUTSIDE this loop, after the row window has
      // closed: the comparator's captured free vars resolve against the
      // outer scope, never against a same-named row binding.
      // The plan decides the evaluator, the structured `{keys: …}`
      // descriptor or the refusal, which keeps the source unsorted so the
      // template stays valid (#3473).
      const sorted = spellSortedSource(loopPlan.sort, rawArray, {
        emit: (e) => this.convertExpressionToRuby('', e),
        eval: EVAL_SPELLING,
        structured: renderSortMethod,
        refuse: (message, suggestion) => this._recordExprBF101(message, suggestion),
      })
      lines.push(`<%- ${sortedHoist} = ${sorted} -%>`)
    }
    // After a filter the map body's index counts the rows that pass, as in JS
    // (`rows.filter(f).map((r, i) => …)`), but the iteration counts every item:
    // the rows that pass are counted here and the index is bound to that count
    // where the row starts, so the row path and any key that reads the index
    // agree with the reference.
    const postFilterIndex = this.postFilterIndex(loop, loopPlan)
    if (postFilterIndex) lines.push(`<%- ${postFilterIndex.counter} = -1 -%>`)
    lines.push(...this.rubyLoopOpening(loop, loopPlan, array))

    // The row, inside the filter's guard for a filter().map() loop. The plan
    // renames the predicate's shadowed captures to their aliases (#3402) and
    // refuses a filter without a predicate (#3534). Unlike the other DSL
    // adapters, this one renders the predicate under the row's scope
    // (`row`), as it always has.
    const rebindIndex = postFilterIndex
      ? [`<%- ${postFilterIndex.counter} += 1 -%>`, `<%- ${postFilterIndex.index} = ${postFilterIndex.counter} -%>`]
      : []
    lines.push(...spellFilteredRow(loopPlan.filter, [...rebindIndex, ...preambleLines, children], {
      condition: (filter) => {
        // The filter predicate's identifiers were parsed against the
        // FILTER callback's own param (`filter.param`), which can differ
        // from the loop's rendered Ruby local (`param`, the MAP callback's
        // param) whenever the two are named differently —
        // `todos.filter(t => t.done).map(todo => ...)` (#2245). Ruby's
        // named-block-param model means there's no Mojo-style regex
        // `$filterParam → $loopParam` TEXT rewrite to do, but the
        // DISTINCTION it encoded still matters: match identifiers against
        // the filter's own param, while EMITTING the loop's actual bound
        // local — `ErbFilterEmitter`'s `renderParamAs` carries that split.
        // `filter.param` is only ever a bare identifier in practice
        // (`extractFilterPredicate` in jsx-to-ir.ts refuses a destructured
        // filter param outright, leaving `filterPredicate` unset entirely
        // rather than populating it with pattern text — see its
        // docstring), but guard defensively instead of relying on that
        // invariant: a pattern-text param (leading `[`/`{` — the same
        // prefix check `destructureLoopParam`/#2238 use, NOT an identifier
        // regex, which would misclassify a Unicode param name) falls back
        // to `param`, matching pre-#2245 behavior byte-for-byte.
        const matchParam =
          filter.param && !filter.param.startsWith('[') && !filter.param.startsWith('{') ? filter.param : param
        return this.renderInScope(row.enterAliases(filter.aliases), () =>
          truthyTest(this.testPlan(filter.captured, this.scope.enterCallback([matchParam])), this.renderRubyFilterExpr(filter.captured, matchParam, undefined, rubyLocal(param))),
        )
      },
      refuse: (message, suggestion) => this._recordExprBF101(message, suggestion),
      refused: 'true',
      open: (condition) => `<%- if ${condition} -%>`,
      close: '<%- end -%>',
    }))

    lines.push(`<%- end -%>`)
    lines.push(`<%= bf.comment("/loop:${loop.markerId}") %>`)

    return lines.join('\n')
  }

  /**
   * The row key of `loop` as a Ruby expression, for the row path of the
   * components in a row: the key expression, else the row index (a loop with no
   * key is told apart by position, as the reference does). `null` for a row with
   * no component call in it, which has nothing to pass the path to. A loop over
   * `Object.entries()` binds the entry's key where the others bind an index.
   */
  private rowKeyRuby(loop: IRLoop): string | null {
    if (!loop.children.some(containsComponentCall)) return null
    if (loop.key && loop.key.trim()) return this.convertExpressionToRuby(loop.key)
    if (loop.iterationShape === 'keys') return rubyLocal(loop.param)
    if (loop.objectIteration === 'entries') return rubyLocal(loop.index ?? loop.param)
    if (loop.objectIteration) return ROW_INDEX_LOCAL
    return rubyLocal(loop.index ?? '_i')
  }

  /**
   * The counter and index local of a `filter().map()` loop whose body reads the
   * index (a named index, or a component call whose row path is the index), or
   * null when it needs none.
   */
  private postFilterIndex(loop: IRLoop, loopPlan: LoopPlan<unknown>): { counter: string; index: string } | null {
    if (!loopPlan.filter || loop.objectIteration || loop.iterationShape === 'keys') return null
    if (!loop.index && !loop.children.some(containsComponentCall)) return null
    return { counter: `__bf_n_${loop.markerId.replace(/\W/g, '_')}`, index: rubyLocal(loop.index ?? '_i') }
  }

  /** An unkeyed loop over `Object.keys()` / `Object.values()` whose rows hold a component call: its row path is the row index. */
  private objectRowIndexNeeded(loop: IRLoop): boolean {
    return (loop.objectIteration === 'keys' || loop.objectIteration === 'values') &&
      !(loop.key && loop.key.trim()) && loop.children.some(containsComponentCall)
  }

  /**
   * The opening of the Ruby block that iterates `array` for `loop`: the
   * iteration method and its block header, then, for an array iteration,
   * one local per lowered destructure binding.
   */
  private rubyLoopOpening(loop: IRLoop, loopPlan: LoopPlan<unknown>, array: string): string[] {
    const blockHeader = this.rubyBlockHeader(loop, loopPlan)
    if (loop.objectIteration) {
      // `objectIteration` (#2168 object-entries-map): Ruby's `Hash`
      // preserves the source object's insertion order natively (unlike
      // Go's `map`/Perl's hash), so this bypasses the index-range form
      // below entirely and uses Ruby's own native block-param binding
      // (`each_pair`/`each_key`/`each_value`) — no `array[index]` lookup
      // needed, since the block directly yields the key/value.
      const method = loop.objectIteration === 'entries'
        ? 'each_pair'
        : loop.objectIteration === 'keys' ? 'each_key' : 'each_value'
      // The row path of an unkeyed `keys()` / `values()` loop is the row index,
      // which the iteration does not bind: `with_index` does.
      const indexed = this.objectRowIndexNeeded(loop) ? '.with_index' : ''
      return [`<%- ${array}.${method}${indexed} do ${blockHeader} -%>`]
    }
    if (loop.iterationShape === 'keys') {
      // `.keys().map(k => ...)` — the callback param IS the index; no
      // per-item value binding needed (or possible: there is no `array[i]`
      // item to bind).
      return [`<%- (0...${array}.length).each do ${blockHeader} -%>`]
    }
    // Item + index as REAL Ruby block parameters of `each_with_index`
    // (rather than an index-range `.each` + a separate `item = arr[_i]`
    // assignment) — see `rubyBlockHeader`'s `blockParams`/`blockLocals`
    // setup for why (#2922).
    const lines = [`<%- ${array}.each_with_index do ${blockHeader} -%>`]
    // One local per lowered destructure binding, built off its structured
    // `segments` path (never `b.path` — repo rule: no string-parsing of a
    // JS-shaped accessor). `__bf_item` itself is the loop's own block
    // parameter (`itemParam` in `rubyBlockHeader`).
    for (const { name, value } of spellDestructureLocals(loopPlan, '__bf_item', DESTRUCTURE_SPELLING)) {
      lines.push(`<%- ${rubyLocal(name)} = ${value} -%>`)
    }
    return lines
  }

  /**
   * The `|params; locals|` header of a loop's Ruby block: the params the
   * block binds natively, then the block-local variables it assigns.
   */
  private rubyBlockHeader(loop: IRLoop, loopPlan: LoopPlan<unknown>): string {
    const param = loop.param
    // `.keys().map(k => ...)` — the callback param is the index. Use it as
    // the loop's index local and skip the per-item value assignment.
    const indexVar = loop.iterationShape === 'keys'
      ? rubyLocal(param)
      : rubyLocal(loop.index ?? '_i')

    // Ruby block parameters this loop binds natively (item/value + index /
    // key). A real block parameter always shadows a same-named enclosing
    // local at every nesting depth — unlike a plain `x = ...` assignment
    // inside the block, which MUTATES an already-visible enclosing `x`
    // instead of shadowing it. That distinction is the entire bug in #2922:
    // `items.map(item => item.children.map(item => ...))` reused the same
    // Ruby local `item` via assignment at both nesting depths, so the inner
    // loop's second-plus iteration read the PREVIOUS inner item instead of
    // the stable outer one. Binding the item as a real `each_with_index`
    // block parameter (instead of `(0...arr.length).each` + a separate
    // `item = arr[_i]` assignment) fixes this natively — the receiver
    // (`array`) is evaluated once, in the ENCLOSING scope, before the block
    // opens, so a nested loop's own array expression (e.g. `item.children`)
    // still resolves against the OUTER `item` even when the inner loop binds
    // a same-named fresh one.
    const itemParam = loopPlan.destructure === 'lowerable' ? '__bf_item' : rubyLocal(param)
    const blockParams: string = loop.objectIteration
      ? loop.objectIteration === 'entries'
        ? `${rubyLocal(loop.index ?? param)}, ${rubyLocal(param)}`
        : this.objectRowIndexNeeded(loop) ? `${rubyLocal(param)}, ${ROW_INDEX_LOCAL}` : rubyLocal(param)
      : loop.iterationShape === 'keys'
        ? indexVar
        : `${itemParam}, ${indexVar}`
    // Ruby locals this loop introduces by PLAIN ASSIGNMENT inside the block
    // body (destructure bindings off `__bf_item`, `.map()` preamble locals,
    // #2447) — as opposed to a real block parameter above. Declared as
    // explicit Ruby block-local variables (`do |params; locals| ... end`)
    // so each gets fresh per-block scope unconditionally, the same way a
    // block parameter does — not only when a collision with an enclosing
    // scope is actually detected, since that's a no-op for a name with no
    // outer counterpart. Safe here because none of these assignments' RHS
    // ever reads its own LHS name: a destructure binding's RHS is always an
    // accessor off `__bf_item` (itself a block parameter above), and a JS
    // preamble `const x = ...x...` initializer is a TDZ error, so it can
    // only read an EARLIER preamble local (already block-local by then) or
    // the param/index (also block parameters).
    const blockLocals = new Set<string>()
    if (!loop.objectIteration && loop.iterationShape !== 'keys') {
      for (const { name } of loopPlan.destructureLocals) blockLocals.add(rubyLocal(name))
    }
    for (const d of loop.preamble?.declarations ?? []) blockLocals.add(rubyLocal(d.name))
    // Never list a name that's ALSO a block parameter above — Ruby rejects
    // that as `duplicated argument name` (a JS param/index and a preamble
    // local/destructure binding can never share a name anyway; JS itself
    // refuses the duplicate declaration).
    for (const p of blockParams.split(', ')) blockLocals.delete(p)
    return blockLocals.size > 0
      ? `|${blockParams}; ${[...blockLocals].join(', ')}|`
      : `|${blockParams}|`
  }

  // ===========================================================================
  // Component Rendering
  // ===========================================================================

  /**
   * AttrValue lowering for component invocation props (ERB / Ruby Hash
   * literal form). Routed through the shared dispatcher so a new AttrValue
   * kind becomes a TS compile error here.
   *
   * `jsx-children` returns empty — children are captured via the ERB
   * output-buffer slice below, not threaded through the `render_child`
   * props Hash.
   */
  private readonly componentPropEmitter: AttrValueEmitter = {
    emitLiteral: (value, name) => `${rubySymbolKey(name)} ${rubyStringLiteral(String(value.value))}`,
    emitExpression: (value, name) => {
      // The IR producer collapses component-prop `template` kinds into
      // `expression` for client-runtime reasons but preserves the parsed
      // parts on `v.parts`. Prefer the structured form when available —
      // the bare-expression path can't handle `${MAP[KEY]}` shapes (the JS
      // object literal leaks into the Ruby template).
      if (value.parts) {
        return `${rubySymbolKey(name)} ${this.convertTemplateLiteralPartsToRuby(value.parts)}`
      }
      const init = inlineChildPropConst(value.parsed, this.computedConsts)
      if (init) return `${rubySymbolKey(name)} ${this.convertExpressionToRuby('', init, 'value')}`
      // Inline object-literal child prop (carousel's `opts={{ align: 'start' }}`):
      // lower to a Ruby Hash so the child can serialize it (`data-opts`),
      // instead of refusing the bare object with BF101. Read the
      // IR-carried structured `ParsedExpr` tree instead of re-parsing
      // `value.expr`; the lowering returns null for any non-object-literal
      // shape, so the common non-object case falls straight through to the
      // bare-expression path below.
      if (value.parsed) {
        const hashRuby = objectLiteralExprToRubyHash(this.spreadCtx, value.parsed)
        if (hashRuby !== null) return `${rubySymbolKey(name)} ${hashRuby}`
      }
      return `${rubySymbolKey(name)} ${this.convertExpressionToRuby(value.expr)}`
    },
    emitSpread: (value) => {
      // Ruby's `**hash` double-splat flattens a Hash's entries into a
      // surrounding Hash literal — the direct analog of Perl's `%{$props}`
      // deref, but native syntax rather than a deref workaround.
      const rubyExpr = this.convertExpressionToRuby(value.expr)
      return `**${rubyExpr}`
    },
    emitTemplate: (value, name) =>
      `${rubySymbolKey(name)} ${this.convertTemplateLiteralPartsToRuby(value.parts)}`,
    emitBooleanAttr: (_value, name) => `${rubySymbolKey(name)} true`,
    emitBooleanShorthand: (_value, name) => `${rubySymbolKey(name)} true`,
    // JSX children flow through the ERB buffer-slice capture below; they're
    // not part of the props Hash.
    emitJsxChildren: () => '',
  }

  renderComponent(comp: IRComponent): string {
    // Each named JSX-valued prop (`header={<strong>Title</strong>}`, #2168)
    // and the forwarded children are captured with an ERB output-buffer
    // slice, so dynamic segments inside them (signals, conditionals) are
    // evaluated in the parent's template scope: mark the buffer position,
    // render the children inline (they append straight to `_erbout`, the
    // buffer the surrounding template uses — `ERB.new(src, eoutvar:
    // '_erbout')`), then slice everything appended since the mark back out
    // into a local. No literal text (not even a newline) may sit between
    // the mark/slice tags and the children, or it would leak into (or out
    // of) the capture. Each capture is HTML, so it is wrapped in
    // `bf.backend.mark_raw(...)` (`BarefootJS::SafeString`), which
    // `Context#h` passes through unescaped: a named slot is read through the
    // generic `bf.h(v[:name])` path, and so are the children once the child
    // holds them in state (`createSignal(props.children)`, `{value()}`) or
    // forwards them into a nested component's prop. A direct read of the
    // children prop takes a structural bypass (`IRExpression.childrenRead`)
    // and prints them as they are. A named slot's locals are counter-based:
    // a prop name can contain characters (`data-slot`) that are no valid
    // Ruby local name.
    const tplName = childTemplateName(comp.name, this.importAliases)
    const captures: string[] = []
    const plan = planComponentProps(comp, {
      propsObjectName: this.propsObjectName,
      propsParams: this.propsParams,
      callerKeys: true,
    })
    const segments = spellComponentProps(plan, {
      entry: (entry) => {
        switch (entry.kind) {
          case 'value':
            return emitAttrValue(entry.value, this.componentPropEmitter, entry.name)
          case 'named-slot': {
            const slotBody = this.renderChildren(entry.children)
            const suffix = `${this.childrenCaptureCounter++}`
            const capVar = `__bf_prop_${suffix}`
            captures.push(
              `<% __bf_len_${suffix} = _erbout.length %>${slotBody}<% __bf_praw_${suffix} = _erbout.slice!(__bf_len_${suffix}..); ${capVar} = bf.backend.mark_raw(__bf_praw_${suffix}) %>`,
            )
            return `${rubySymbolKey(entry.name)} ${capVar}`
          }
          case 'props-param':
            return `${rubySymbolKey(entry.name)} v[${rubySymbolLiteral(entry.name)}]`
          case 'slot-id':
            return `${rubySymbolKey('_bf_slot')} '${entry.slotId}'`
          case 'children': {
            const childrenBody = this.renderChildren(entry.children)
            const suffix = comp.slotId ?? `c${this.childrenCaptureCounter++}`
            const capVar = `__bf_children_${suffix}`
            captures.push(`<% __bf_len_${suffix} = _erbout.length %>${childrenBody}<% ${capVar} = bf.backend.mark_raw(_erbout.slice!(__bf_len_${suffix}..)) %>`)
            return `children: ${capVar}`
          }
        }
      },
      // Ruby's `**hash` double-splat folds a spread in place (`emitSpread`).
      spread: (value) => emitAttrValue(value, this.componentPropEmitter, ''),
      // The fallback (no caller keys recorded) is JS `name in props` read
      // off the value: present unless `undefined`, so an explicit `nil`
      // (`null`) counts as passed. Not `.nil?`, which `UNDEF` answers too.
      presentParam: (name) => {
        const v = `v[${rubySymbolLiteral(name)}]`
        return `**(bf.passed?(${rubySymbolLiteral(name)}, !bf.is_undefined(${v})) ? { ${rubySymbolKey(name)} ${v} } : {})`
      },
    })
    // Where the call sits goes after the props, so no spread can override it.
    const placement = placementEntries(comp, {
      enclosing: this.enclosingUnits,
      attr: (value) => this.attrValueRuby(value),
      functionNames: this.functionNames,
      isBound: (name) => this.scope.isBound(name),
    })
    const parts = [...segments.flatMap((s) => (s.kind === 'entries' ? s.parts : s.expr ? [s.expr] : [])), ...placement]
    const propsHash = parts.length > 0 ? `{ ${parts.join(', ')} }` : '{}'
    // A server component's child call says so: a "use client" child then
    // renders as a hydration root of its own (#4100).
    const call = this.serverOnly ? 'render_from_server' : 'render_child'
    return `${captures.join('')}<%= bf.${call}('${tplName}', ${propsHash}) %>`
  }
  // ===========================================================================
  // If-Statement (Conditional Return) Rendering
  // ===========================================================================

  protected renderIfStatement(ifStmt: IRIfStatement): string {
    const condition = this.rubyTest(ifStmt.condition, this.convertExpressionToRuby(ifStmt.condition), ifStmt.parsedCondition)
    const consequent = ifStmt.consequent.type === 'if-statement'
      ? this.renderIfStatement(ifStmt.consequent as IRIfStatement)
      : this.renderNode(ifStmt.consequent)
    let result = `<%- if ${condition} -%>\n${consequent}\n`

    if (ifStmt.alternate) {
      if (ifStmt.alternate.type === 'if-statement') {
        const altResult = this.renderIfStatement(ifStmt.alternate as IRIfStatement)
        // Replace the leading "<%- if" with "<%- elsif" — operating on
        // already-emitted ERB text we constructed above (the exact literal
        // prefix every `renderIfStatement` call emits), not on JS/TS source.
        result += altResult.replace(/^<%- if /, '<%- elsif ')
      } else {
        const alternate = this.renderNode(ifStmt.alternate)
        result += `<%- else -%>\n${alternate}\n`
      }
    }

    result += `<%- end -%>`
    return result
  }

  // ===========================================================================
  // Fragment & Slot Rendering
  // ===========================================================================

  /**
   * Wrap already-rendered output in the comment-based scope marker pair.
   * Shared by a `needsScopeComment` fragment root and a `needsScopeComment`
   * component root (#3141) — both are "this scope has no DOM element of its
   * own to carry bf-s/bf-p", so both lean on the same runtime helper pair.
   */
  private wrapComponentRootScopeComment(rendered: string): string {
    // A server component's comment carries no props, and its host only
    // below a "use client" component (#4100).
    const open = this.serverOnly ? 'bf.scope_comment(false)' : 'bf.scope_comment'
    return `<%= ${open} %>${rendered}<%= bf.scope_comment_end %>`
  }

  private renderSlot(_slot: IRSlot): string {
    // ERB's native layout-content mechanism is `yield` (the partial/layout
    // convention closest to Mojo's implicit `content` helper).
    return `<%= yield %>`
  }

  override renderAsync(node: IRAsync): string {
    const fallback = this.renderNode(node.fallback)
    const children = this.renderChildren(node.children)
    // Use the BarefootJS runtime's streaming helpers for OOS streaming.
    // bf.async_boundary() wraps the fallback in a <div bf-async="aX">
    // placeholder. The resolved content is rendered below for
    // non-streaming fallback; in streaming mode the backend's write_chunk
    // delivers it as a resolve chunk.
    //
    // The fallback is captured via the same output-buffer slice
    // `renderComponent` uses for forwarded children — see that method's
    // docstring for why no literal text may sit between the mark/slice
    // tags and the fallback markup.
    const lenVar = `__bf_alen_${node.id}`
    const fallbackVar = `bf_async_fallback_${node.id}`
    return `<% ${lenVar} = _erbout.length %>${fallback}<% ${fallbackVar} = _erbout.slice!(${lenVar}..) %><%= bf.async_boundary('${node.id}', ${fallbackVar}) %>\n${children}`
  }

  // ===========================================================================
  // Attribute Rendering
  // ===========================================================================

  /**
   * AttrValue lowering for intrinsic-element attributes (ERB template).
   * Routed through the shared dispatcher.
   */
  private readonly elementAttrEmitter: AttrValueEmitter = {
    emitLiteral: (value, name) => `${name}="${escapeHtml(value.value)}"`,
    emitExpression: (source, name) => {
      // A computed const reads as its initializer (#3494).
      const value = inlineComputedConstAttr(source, this.computedConsts)
      // `style={{ … }}` object literal → a CSS string with dynamic values
      // interpolated, instead of refusing the bare object with BF101.
      if (name === 'style') {
        const css = this.tryLowerStyleObject(value)
        if (css !== null) return `style="${css}"`
      }
      const plan = planAttrExpression(value, name, {
        propsObjectName: this.propsObjectName,
        restPropsName: this.restPropsName,
        nullableOptionalProps: this.nullableOptionalProps,
        nullableSignalGetters: this.nullableSignalGetters,
        nullishAttrCtx: this.nullishAttrCtx,
        isLoopBound: (n) => this.isLoopBoundName(n),
        boolStr: (expr, attr) => this.shouldWrapBoolStr(expr, attr),
      })
      const attr = (v: string, boolStr: boolean) =>
        boolStr ? `${name}="<%= bf.h_attr(bf.bool_str(${v})) %>"` : `${name}="<%= bf.h_attr(${v}) %>"`
      // Each kind is documented on `AttrExpressionPlan`.
      switch (plan.kind) {
        case 'omit-nullable': {
          // A bare read here, so it doubles as the guard test and the value.
          const v = this.convertExpressionToRuby(value.expr)
          return `<% if !(${v}).nil? %>${attr(v, plan.boolStr)}<% end %>`
        }
        case 'boolean-attr':
          return `<%= ${this.rubyTest(value.expr, this.convertExpressionToRuby(value.expr, value.parsed), value.parsed)} ? '${name}' : '' %>`
        case 'presence': {
          const v = this.convertExpressionToRuby(value.expr)
          const tmp = `__bf_pu${this.presenceVarCounter++}`
          return `<% ${tmp} = ${v}; if ${this.rubyTest(value.expr, tmp, value.parsed)} %>${attr(tmp, plan.boolStr)}<% end %>`
        }
        case 'undefined-alternate': {
          const m = plan.ternary
          const cond = this.convertExpressionToRuby('', m.testParsed)
          const val = this.convertExpressionToRuby('', m.consequentParsed)
          return `<% if ${truthyTest(this.testPlan(m.testParsed), cond)} %>${name}="<%= bf.h_attr(${val}) %>"<% end %>`
        }
        case 'omit-nil': {
          const v = this.convertExpressionToRuby(value.expr, value.parsed)
          const tmp = `__bf_pu${this.presenceVarCounter++}`
          return `<% ${tmp} = ${v}; if !${tmp}.nil? %>${attr(tmp, plan.boolStr)}<% end %>`
        }
        case 'plain':
          return attr(this.convertExpressionToRuby(value.expr, value.parsed), plan.boolStr)
      }
    },
    emitBooleanAttr: (_value, name) => name,
    emitTemplate: (value, name) =>
      `${name}="<%= bf.h_attr(${this.convertTemplateLiteralPartsToRuby(value.parts)}) %>"`,
    // Spread attributes (`<div {...attrs()} />`) lower through the
    // `bf.spread_attrs` Ruby runtime helper, mirroring the Go adapter's
    // `bf_spread_attrs` and the JS `spreadAttrs` from
    // `@barefootjs/client/runtime`. The bag's source JS expression is
    // translated to a Ruby expression via `convertExpressionToRuby`
    // (e.g. `attrs()` → `v[:attrs]`, `props.bag` → `v[:bag]`); the helper
    // accepts a Hash and emits pre-escaped, sorted `key="value"` pairs.
    //
    // `IRAttribute.slotId` is set by the IR pass but the ERB adapter
    // ignores it — the slot field exists only for the Go adapter's
    // static-typed Props struct.
    emitSpread: (value) => {
      const plan = planSpreadAttr(value, {
        propsObjectName: this.propsObjectName,
        propsParams: this.propsParams,
        localConstants: this.localConstants ?? [],
        isBound: (n) => this.scope.isBound(n),
      })
      // `{...props}`: props arrive as separate template vars, so enumerate them.
      if (plan.kind === 'props-object') {
        const entries = plan.params.map((p) => `${rubySymbolKey(p)} v[${rubySymbolLiteral(p)}]`)
        return `<%= bf.spread_attrs({${entries.join(', ')}}) %>`
      }
      // A conditional inline-object spread (`{...(cond ? {…} : {})}`) lowers to
      // a ternary of hashes; the falsy `{}` omits the key.
      for (const candidate of plan.candidates) {
        const lowered = conditionalSpreadToRuby(this.spreadCtx, candidate)
        if (lowered !== null) return `<%= bf.spread_attrs(${lowered}) %>`
      }
      return `<%= bf.spread_attrs(${this.convertExpressionToRuby(value.expr)}) %>`
    },
    // Neither variant is legal on intrinsic elements.
    emitBooleanShorthand: () => '',
    emitJsxChildren: () => '',
  }

  /** How this adapter spells the parts of an element `renderElementShell` writes. */
  private readonly elementShell: ElementShellSpelling = {
    attrEmitter: this.elementAttrEmitter,
    renderDangerousInnerHtml: element =>
      renderDangerousInnerHtml(element, this.errors, this.name, (expr, parsed) =>
        // Lower the `__html` expression and emit it through ERB's raw sink.
        // Stdlib ERB's `<%= %>` does not auto-escape (every escaped text
        // position wraps the value in `bf.h(...)` — see `renderExpression`),
        // so dropping that wrap renders the value verbatim. The runtime
        // evaluates the expression, so no template-metachar guard applies. The
        // element already carries its own hydration slot marker (`element.slotId`,
        // stamped in `renderElement`) for the client's `el.innerHTML = …`. #2319.
        `<%= ${this.convertExpressionToRuby(expr, parsed)} %>`,
      ),
    renderChildren: children => this.renderChildren(children),
    renderRawTextContent: (tag, parts) => this.renderRawTextContent(tag, parts),
    renderScopeMarker: instanceIdExpr => this.renderScopeMarker(instanceIdExpr),
    renderSlotMarker: slotId => this.renderSlotMarker(slotId),
    dataKeyRelay: `<%= bf.data_key_attr %>`,
    scopeIdValue: `<%= bf.scope_attr %>`,
    wrapSsrPortalElement: rendered => this.wrapSsrPortalElement(rendered),
  }

  /**
   * Uniquifies the `presenceOrUndefined` temp binding (`__bf_puN`) so two
   *  presence-folded attrs in one template don't collide.
   */
  private presenceVarCounter = 0

  /**
   * Lower a `style={{ … }}` object literal to a CSS string with dynamic
   * values interpolated as ERB tags, e.g. `{ backgroundColor: color,
   * padding: '8px' }` → `background-color:<%= bf.h(v[:color]) %>;padding:8px`.
   * Returns null when the shape is unsupported or any value can't be
   * lowered (caller then falls through to the BF101 refusal).
   */
  private tryLowerStyleObject(value: ExpressionAttr): string | null {
    const entries = planStyleObject(value)
    if (!entries) return null
    // Routed through the single `bf.style_object` runtime call (#2261)
    // rather than per-pair `key:value` template interpolation — a dynamic
    // value that fails the ported `has_unsafe_style_value?` CSS-injection
    // scan must DROP its entire pair to match Hono's oracle behavior,
    // which isn't expressible as a per-pair inline substitution (a dropped
    // MIDDLE pair would otherwise leave a dangling `key:` / stray `;;` in
    // a `.map().join(';')` splice). `style_object` returns a `SafeString`
    // (already HTML-escaped internally), so `bf.h(...)` here is a no-op
    // pass-through for it, consistent with every other dynamic-value call
    // site in this file.
    const args = entries
      .map(e =>
        e.kind === 'literal'
          ? `${JSON.stringify(e.cssKey)}, ${rubyStringLiteral(e.value)}`
          : `${JSON.stringify(e.cssKey)}, (${this.convertExpressionToRuby(e.expr, e.parsed)})`,
      )
      .join(', ')
    return `<%= bf.h(bf.style_object(${args})) %>`
  }

  /** HTML-attribute escape for static text inlined into a `"..."` attribute. */
  private escapeAttrText(s: string): string {
    return s
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
  }

  // ===========================================================================
  // Hydration Markers
  // ===========================================================================

  renderScopeMarker(_instanceIdExpr: string): string {
    // bf-s is the addressable scope id. hydration_attrs adds bf-h / bf-m /
    // bf-r conditionally; props_attr adds bf-p when props are present.
    // These are all runtime-generated markup (raw helper output, not user
    // text), so no `bf.h` wrap — mirrors mojo's `<%==` raw-output tags.
    // A server component is no hydration root and its props stay on the
    // server; it names its host only below a "use client" component,
    // which the runtime decides (#4100).
    if (this.serverOnly) return `bf-s="<%= bf.scope_attr %>" <%= bf.hydration_attrs(false) %>`
    return `bf-s="<%= bf.scope_attr %>" <%= bf.hydration_attrs %> <%= bf.props_attr %>`
  }

  renderSlotMarker(slotId: string): string {
    return `${BF_SLOT}="${slotId}"`
  }

  renderCondMarker(condId: string): string {
    return `${BF_COND}="${condId}"`
  }

  // ===========================================================================
  // Filter Predicate Rendering (ParsedExpr → Ruby)
  // ===========================================================================

  /**
   * Convert a ParsedExpr AST to Ruby expression string for filter
   * predicates. Wraps the shared ParsedExpr dispatcher with an
   * `ErbFilterEmitter` carrying the predicate's loop param and any
   * block-body local var aliases.
   */
  private renderRubyFilterExpr(
    expr: ParsedExpr,
    param: string,
    localVarMap: Map<string, string> = new Map(),
    // See `ErbFilterEmitter`'s constructor docstring (#2245): the Ruby
    // local to EMIT for a reference to `param`, when it differs from
    // `param` itself (the loop-gating call site passes the filter
    // callback's own param as `param` — the name to MATCH — and this as
    // the loop's actual bound local). Every other caller omits it, so
    // `ErbFilterEmitter`'s own default (`rubyLocal(param)`) applies and
    // match/render stay the same value, unchanged from before #2245.
    renderParamAs?: string,
  ): string {
    return emitParsedExpr(
      expr,
      new ErbFilterEmitter(
        param,
        localVarMap,
        n => this.isLoopBoundName(n),
        // The predicate's own param shadows an outer string-typed name.
        {
          scope: this.scope.enterCallback([param]),
          isStringValueName: n => this.stringValueNames.has(n),
          namedFields: this.declaredTypes?.namedFields,
        },
        (message, reason) => this._recordExprBF101(message, reason),
        renderParamAs,
      ).typedBy(this.operandTyping, this.scope.enterCallback([param])),
    )
  }

  // ===========================================================================
  // Expression Conversion: JS → Ruby
  // ===========================================================================

  private convertTemplateLiteralPartsToRuby(literalParts: IRTemplatePart[]): string {
    const parts: string[] = []
    for (const part of literalParts) {
      if (part.type === 'string') {
        parts.push(rubyStringLiteral(part.value))
      } else if (part.type === 'expression') {
        parts.push(`bf.string(${this.convertExpressionToRuby(part.expr, part.parsed)})`)
      } else if (part.type === 'ternary') {
        const cond = this.convertExpressionToRuby(part.condition)
        parts.push(`(${this.rubyTest(part.condition, cond)} ? ${rubyStringLiteral(part.whenTrue)} : ${rubyStringLiteral(part.whenFalse)})`)
      } else if (part.type === 'lookup') {
        // `${MAP[KEY]}` against a Record<T, string> literal — emit a Ruby
        // Hash literal with an immediate symbol-key lookup, `|| ''`
        // guarded so a miss turns into an empty string, matching the
        // go-template adapter's "empty when no case matches" semantics.
        // Pass `key` through `convertExpressionToRuby` so its
        // top-level-identifier tail (`variant` → `v[:variant]`) and
        // existing `props.x` rule apply uniformly.
        const keyExpr = this.convertExpressionToRuby(part.key)
        const entries = Object.entries(part.cases)
          .map(([k, v]) => `${rubySymbolKey(k)} ${rubyStringLiteral(v)}`)
          .join(', ')
        parts.push(`({ ${entries} }[(${keyExpr}).to_sym] || '')`)
      }
    }
    // Join with Ruby string concatenation
    return parts.length === 1 ? parts[0] : `(${parts.join(' + ')})`
  }

  /**
   * Build the EmitContext seam the top-level `ParsedExpr` emitter depends on.
   * Built as a private object (the adapter does NOT `implements ErbEmitContext`)
   * so the wrapped bookkeeping — `_searchParamsLocals`, the const/record
   * resolvers, the loop-bound-name predicate, BF101 recording, the
   * filter-predicate entry — stays private and off the exported adapter's
   * public type, matching the Mojo/Go adapters' `emitCtx`.
   */
  private get emitCtx(): ErbEmitContext {
    return {
      _searchParamsLocals: this._searchParamsLocals,
      _propsObjectName: this.propsObjectName,
      _isGlobalName: (name: string) => this.computedConsts?.isGlobal(name) ?? false,
      _loweringMatchers: this._loweringMatchers,
      resolveModuleStringConst: (name) => this.resolveModuleStringConst(name),
      resolveLiteralConst: (name) => this.resolveLiteralConst(name),
      resolveStaticRecordLiteral: (o, k) => this.resolveStaticRecordLiteral(o, k),
      staticConstMember: (o, k) => spellStaticConstMember(o, k, this.localConstants, n => this.scope.isBound(n), this.errorSink()),
      isLoopBoundName: (name) => this.isLoopBoundName(name),
      _isStringValueName: (name, property, path) => this._isStringValueName(name, property, path),
      _operandTyping: () => this.operandTypingAt(),
      _isOpaqueLocalAccessorCall: (name) => isOpaqueLocalAccessorName(name, this.localConstants),
      _arithmeticCoercion: (op, operand, other) => this.arithmeticCoercion(op, operand, other, n => this.isLoopBoundName(n)),
      _recordExprBF101: (message, reason) => this._recordExprBF101(message, reason),
      _renderRubyFilterTestPublic: (e, p) => this._renderRubyFilterTestPublic(e, p),
    }
  }

  /**
   * Build the narrow context the extracted spread lowering depends on.
   * Passing a purpose-built object (rather than `this`) keeps the
   * adapter's bookkeeping members private.
   */
  private get spreadCtx(): ErbSpreadContext {
    return {
      componentName: this.componentName,
      errors: this.errors,
      localConstants: this.localConstants,
      propsParams: this.propsParams,
      convertExpressionToRuby: (e, preParsed) => this.convertExpressionToRuby(e, preParsed),
    }
  }

  /** Build the narrow context the extracted memo seeding depends on. */
  private get memoCtx(): ErbMemoContext {
    return {
      errors: this.errors,
      convertExpressionToRuby: (e, preParsed, pos) => this.convertExpressionToRuby(e, preParsed, pos),
    }
  }

  private convertExpressionToRuby(
    expr: string,
    preParsed?: ParsedExpr,
    pos: 'rendered' | 'value' = 'rendered',
  ): string {
    // Parse-first lowering — parity with the Go adapter's
    // `convertExpressionToGo`. Parse the JS expression once, gate it on
    // the shared `isSupported`, and render every supported shape through
    // the AST emitter (`renderParsedExprToRuby`). The parser's
    // `UNSUPPORTED_METHODS` is the single source of truth for what's
    // refused — there are no per-method routing regexes and no regex
    // string-rewriting pipeline. Unsupported shapes (un-lowered methods,
    // unparseable hand-written JS, etc.) surface as BF101 with the
    // `/* @client */` escape hatch instead of being silently mangled.
    //
    // `preParsed` is the IR-carried `ParsedExpr` tree (cf. go-template's
    // `convertExpressionToGo(jsExpr, out?, preParsed?)`); when present it is
    // used directly instead of re-parsing `expr`, so spread condition/value
    // lowering threads the carried tree through without a stringify→re-parse
    // round-trip. The diagnostic text is then derived from the tree
    // (`stringifyParsedExpr`) so callers can pass `''` for `expr`.
    let parsed: ParsedExpr
    if (preParsed) {
      parsed = preParsed
    } else {
      const trimmed = expr.trim()
      if (trimmed === '') return "''"
      parsed = parseExpression(trimmed)
    }
    parsed = inlineComputedConsts(parsed, this.computedConsts)

    // `pos` distinguishes a derived-seed RHS (an assignment, checked via
    // `isSupportedValue`) from every other, genuinely rendered call site —
    // the rendered gate would otherwise re-refuse a tree the seed plan
    // already classified `derived` at value position (#2696 review).
    // Registered call lowerings (#2057) — including the built-in `queryHref`
    // plugin — are consulted by this gate no matter where the call sits in
    // the tree (`ErbTopLevelEmitter`'s `lowering` seam does the actual
    // rendering below, via `emitParsedExpr`'s shared `call` case).
    const supportOpts = { loweringMatchers: this._loweringMatchers }
    const support = pos === 'value' ? isSupportedValue(parsed, supportOpts) : isSupported(parsed, supportOpts)
    if (!support.supported) {
      this.errors.push({
        code: 'BF101',
        severity: 'error',
        message: `Expression not supported: ${preParsed ? stringifyParsedExpr(parsed) : expr.trim()}`,
        loc: { file: this.componentName + '.tsx', start: { line: 1, column: 0 }, end: { line: 1, column: 0 } },
        suggestion: {
          message: support.reason
            ? `${support.reason}\n\nOptions:\n1. Use /* @client */ for client-side evaluation\n2. Pre-compute the value in Ruby`
            : 'Options:\n1. Use /* @client */ for client-side evaluation\n2. Pre-compute the value in Ruby',
        },
      })
      // Safe Ruby empty-string literal — valid in every context the
      // result might land in (`<%= '' %>`, `if bf.truthy?('')`, attribute
      // interpolation, template-literal substitution).
      return "''"
    }

    return this.renderParsedExprToRuby(parsed)
  }

  /**
   * Render a full ParsedExpr tree to Ruby for top-level (non-filter)
   * expressions where identifiers are signals / vars-Hash entries.
   * Delegates to the shared ParsedExpr dispatcher with `ErbTopLevelEmitter`.
   */
  private renderParsedExprToRuby(expr: ParsedExpr): string {
    return emitParsedExpr(expr, new ErbTopLevelEmitter(this.emitCtx))
  }

  /** Whether `name` (a signal getter or prop) holds a string value at the
   *  current binding scope — gates index-access Hash-vs-Array lowering (see
   *  `expr/operand.ts`) and `+` string concatenation. A loop row or callback
   *  binding of the same name shadows the outer typing. */
  private _isStringValueName(name: string, componentProperty = false, path: readonly string[] = [], scope = this.scope): boolean {
    return this.isStringValueNameAt(name, componentProperty, path, scope)
  }

  /**
   * `escape` is the structured claim (#2613) — populate it only with kinds
   * a conformance twin actually demonstrates for this shape, since
   * `escape-coverage.test.ts` checks claims against the twins. The prose
   * in `reason` may legitimately offer more than the structured field
   * (ERB's numbered list opens with an inline-rewrite option that no twin
   * proves); prose stays authoritative for humans, this field for
   * machines.
   */
  private _recordExprBF101(message: string, reason?: string, escape?: ReadonlyArray<{ kind: EscapeKind }>): void {
    this.errors.push({
      code: 'BF101',
      severity: 'error',
      message,
      loc: { file: this.componentName + '.tsx', start: { line: 1, column: 0 }, end: { line: 1, column: 0 } },
      suggestion: {
        message: reason
          ? `${reason}\n\nOptions:\n1. Use /* @client */ for client-side evaluation\n2. Pre-compute the value in Ruby`
          : 'Options:\n1. Use /* @client */ for client-side evaluation\n2. Pre-compute the value in Ruby',
        ...(escape ? { escape } : {}),
      },
    })
  }

  /** Internal hook for higher-order: predicate body re-uses the filter emitter. */
  private _renderRubyFilterTestPublic(expr: ParsedExpr, param: string): string {
    return truthyTest(this.testPlan(expr, this.scope.enterCallback([param])), this.renderRubyFilterExpr(expr, param))
  }

  /** The ToBoolean plan of a test position the dispatcher does not plan, typed at `scope` (#3824). */
  private testPlan(expr: ParsedExpr | null | undefined, scope: BindingScope = this.scope): PrimitivePlan | null {
    return expr ? planTest(expr, this.operandTypingAt(scope), NATIVE_SAFE) : null
  }

  /** A condition's rendered Ruby test, spelled from its ToBoolean plan (#3824). */
  private rubyTest(source: string, rendered: string, parsed?: ParsedExpr | null): string {
    const plan = parsed ? this.testPlan(parsed) : planTestOfSource(source, this.operandTypingAt(), NATIVE_SAFE)
    return truthyTest(plan, rendered)
  }
}

export const erbAdapter = new ErbAdapter()
