/**
 * BarefootJS Jinja2 Template Adapter
 *
 * Generates Jinja2 template files (.jinja) from BarefootJS IR.
 *
 * Near-mechanical port of the Text::Xslate (Kolon) adapter
 * (packages/adapter-xslate/src/adapter/xslate-adapter.ts), itself a
 * near-mechanical port of the Mojolicious EP adapter, from Kolon syntax to
 * Jinja2 syntax. The expression-lowering PIPELINE (JS → scalar values /
 * `bf.helper(...)` calls) is shared in spirit with the Xslate adapter; the
 * surrounding template syntax differs:
 *
 *   Kolon `<: EXPR :>`                → Jinja `{{ EXPR }}`                (HTML-escaped)
 *   Kolon `<: EXPR | mark_raw :>`     → Jinja `{{ EXPR | safe }}`         (raw)
 *   Kolon `$bf.method(args)`          → Jinja `bf.method(args)`
 *   Kolon `$name`                     → Jinja `name`
 *   Kolon `: if (C) { A : } else { B : }` → Jinja `{% if C %}A{% else %}B{% endif %}` (`elsif` → `{% elif %}`)
 *   Kolon `: for $arr -> $item { … : }`   → Jinja `{% for item in arr %}…{% endfor %}`
 *   Kolon `: my $x = e;`              → Jinja `{% set x = e %}`
 *   Kolon `{ k => v }` hashref        → Jinja `{'k': v}` dict literal (ALWAYS quoted key — see `lib/jinja-naming.ts`)
 *   Kolon `~` concat                  → Jinja `~` concat
 *   Kolon `//` defined-or             → `(bf.keep_nonnil(l) or [r])[0]` (Jinja has no `//`; `keep_nonnil` boxes `l` unless it is none or undefined — a context var that was never seeded, Jinja's `ChainableUndefined`, reads as JS `undefined` — so each operand is rendered once and a chain grows linearly, #3839 — see `expr/emitters.ts`'s `spellNullish`)
 *   Kolon macro children capture      → Jinja `{% set NAME %}…{% endset %}` set-block (see "Children capture" below)
 *
 * The render `jinja2.Environment` this adapter's output assumes:
 * `autoescape=True`, `undefined=JsUndefined` (`barefootjs.backend_jinja`'s
 * `ChainableUndefined` subclass, JS `undefined`), `FileSystemLoader`,
 * PLUS **`trim_blocks=True, lstrip_blocks=True`** — required because this
 * adapter places `{% … %}` control tags on their own source line (mirroring
 * Kolon's line-statement `:` mode, which consumes its own line for free);
 * without `trim_blocks`/`lstrip_blocks` every such line would leak a stray
 * newline/indentation into the rendered HTML. Templates are named
 * `<snake_case_component>.jinja` (same convention as Xslate's `.tx` files).
 *
 * Divergences beyond the syntax table above (all uniform, not per-fixture —
 * see the individual definition sites for the full rationale):
 *
 *   1. **JS truthiness** (`@barefootjs/jsx`'s `adapters/boolean-result.ts`, `expr/emitters.ts`'s
 *      `truthyTest`, this file's `convertConditionToJinja`). Python's `[]` /
 *      `{}` are falsy; JS's are truthy. Perl doesn't have this problem (a
 *      Perl reference is always true), so Kolon needed no truthy-routing
 *      layer. Every condition-TEST position (an `{% if %}` / `{% elif %}`
 *      test, a ternary test, the left operand of `&&`/`||`) routes through
 *      `bf.truthy(...)` unless it is structurally already boolean-shaped.
 *   2. **Stringification** (`bf.string`, applied at every text/attribute
 *      interpolation position). Perl's default scalar stringification is
 *      close enough to JS's `String(x)` that Kolon only special-cases
 *      explicit `String()` calls and boolean-typed values (routed to
 *      `bf.bool_str`). Python's default `str()` diverges further —
 *      `str(True)` == `"True"`, `str(1.0)` == `"1.0"`, `str(None)` ==
 *      `"None"`, and Jinja's `~` concatenation operator calls `str()` on
 *      each operand internally — so this port explicitly routes EVERY
 *      text/attribute-position value (not already boolean-routed) through
 *      `bf.string(...)` before it reaches Jinja's own escaping/concat
 *      machinery. Verified empirically (`'a' ~ true ~ none` → `"aTrueNone"`
 *      under plain Jinja) — the reason this wrapping is mandatory, not
 *      cosmetic.
 *   3. **No Jinja lambda** (`expr/emitters.ts` header, divergence 2). Kolon's
 *      `-> $x { … }` lambda — the Xslate top-level emitter's fallback when a
 *      predicate callback can't be serialized to the runtime evaluator's
 *      JSON form — has no Jinja equivalent. This adapter uses ONE mechanism
 *      for every higher-order callback (the evaluator-JSON `*_eval`
 *      payload); an unserializable predicate surfaces `BF101` instead of a
 *      lambda fallback. `.sort`'s non-lambda STRUCTURED fallback
 *      (`bf.sort` with a `{keys: […]}` descriptor) is unaffected and ports
 *      unchanged.
 *   4. **Children/fallback capture via `{% set %}...{% endset %}`, never a
 *      macro.** Every Kolon macro-capture site in the ported adapter
 *      (`renderComponent`'s children forward, `renderAsync`'s fallback) is
 *      invoked immediately, in place, with zero arguments — never reused
 *      elsewhere or invoked lazily with different arguments. Jinja's
 *      set-block (`{% set NAME %}…{% endset %}`) captures exactly that
 *      shape as a `Markup` string (under `autoescape=True`) with no macro
 *      indirection needed; the captured name is then referenced bare
 *      (`NAME`, not `NAME()`) everywhere the Kolon port called `NAME()`.
 *   5. **Reserved-word identifier mangling** (`lib/jinja-naming.ts`). Every
 *      bare Jinja variable reference / `{% set %}` target is passed through
 *      `jinjaIdent()`; the Python runtime must apply the IDENTICAL mangling
 *      when it builds the per-render context dict (so a prop literally
 *      named e.g. `class` is threaded through as context key `'class_'` on
 *      both sides). Dict-LITERAL keys are a separate, unconditional
 *      concern — see `jinjaHashKey`'s docstring for why they are always
 *      quoted (unlike Kolon's bareword-key sugar).
 *   6. **In-template signal/memo self-reference seeding is NOT skipped**
 *      (`memo/seed.ts`'s file header) — Jinja's `{% set x = x + 1 %}` safely
 *      resolves the right-hand `x` from the enclosing scope (verified
 *      empirically), unlike Kolon's `my`-shadowing hazard, so a same-name
 *      prop-derived signal/memo IS seeded in-template here (Xslate skips
 *      it). Strictly more correct, not merely a port artifact.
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
  IRScopeUnit,
  AttrValue,
  IRTemplatePart,
  TypeInfo,
  TemplatePrimitiveRegistry,
  AdapterOutput,
  AdapterGenerateOptions,
} from '@barefootjs/jsx'
import {
  bareAttrMarkup,
  DslTemplateAdapter,
  type IRNodeEmitter,
  type EmitIRNode,
  type AttrValueEmitter,
  parseExpression,
  stringifyParsedExpr,
  exprToString,
  lowerProviderMember,
  providerObjectMembers,
  planStyleObject,
  type ExpressionAttr,
  isSupported,
  isSupportedValue,
  emitParsedExpr,
  emitIRNode,
  emitAttrValue,
  parseRecordIndexAccess,
  extractArrowBodyExpression,
  collectContextConsumers,
  isLowerableLoopDestructure,
  unitOpenedByElement,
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
  planSpreadAttr,
  planComponentProps,
  spellComponentProps,
  rootPropReadName,
  isRootPropsObject,
  attrValueMayBeNullish,
  isAriaBooleanAttr,
  isBooleanResultExpr,
  planTest,
  planTestOfSource,
  isExplicitStringCall,
  hasClientInteractivity,
  containsComponentCall,
  renderElementShell, rawTextPartList, rawTextChildError,
  renderFragmentScope,
  renderDangerousInnerHtml,
  type ElementShellSpelling,
  inlineChildPropConst,
  inlineComputedConstAttr,
  inlineComputedConsts,
  escapeBraceDelimiters,
} from '@barefootjs/jsx'
import type { ParsedExpr, PrimitivePlan } from '@barefootjs/jsx'
import { isOpaqueLocalAccessorName } from '@barefootjs/jsx'
import { BF_SLOT, BF_COND, escapeHtml } from '@barefootjs/shared'

import type { JinjaRenderCtx } from './lib/types.ts'
import { JINJA_PRIMITIVE_EMIT_MAP } from './lib/constants.ts'
import {
  jinjaHashKey,
  jinjaIdent,
  escapeJinjaSingleQuoted,
  jinjaAccessorFromSegments,
} from './lib/jinja-naming.ts'
import { renderSortMethod, EVAL_SPELLING } from './expr/array-method.ts'
import { staticValueToJinja } from './lib/static-value.ts'
import { JinjaFilterEmitter, JinjaTopLevelEmitter, truthyTest, CALLBACK_LOWERING, NATIVE_SAFE, numberLiteral } from './expr/emitters.ts'
import type { JinjaEmitContext, JinjaSpreadContext, JinjaMemoContext } from './emit-context.ts'
import {
  conditionalSpreadToJinja,
  objectLiteralExprToJinjaDict,
} from './spread/spread-codegen.ts'
import {
  generateContextConsumerSeed,
  generateDerivedMemoSeed,
} from './memo/seed.ts'
import { collectStringValueNames } from './props/prop-classes.ts'

export type { JinjaAdapterOptions } from './lib/types.ts'
import type { JinjaAdapterOptions } from './lib/types.ts'

/** How a lowered loop destructure binding reads off the row item. */
const DESTRUCTURE_SPELLING: DestructureSpelling = {
  accessor: jinjaAccessorFromSegments,
  length: (parent) => `bf.length(${parent})`,
  slice: (parent, from) => `bf.slice(${parent}, ${from}, bf.undefined)`,
  omit: (parent, keys) => `bf.omit(${parent}, [${keys.map((k) => jinjaHashKey(k)).join(', ')}])`,
}

/** The wording of the loop refusals the plan decides (BF104 / BF101). */
const LOOP_REFUSALS: LoopRefusalSpelling = {
  destructureMessage: (param) =>
    `Loop callback uses a destructure pattern (\`${param}\`) that the Jinja adapter cannot lower to a native accessor — Jinja \`for item in list\` binds a single loop variable and this shape needs the actual residual value materialized (e.g. a bare object-rest use, or a rest spread onto a component).`,
  destructureSuggestion:
    `Options:\n` +
    `  1. Rename the parameter to a single name and access tuple/object elements directly in the body (e.g. \`entry => entry[0]\` instead of \`([k, v]) => ...\`).\n` +
    `  2. If using object rest, only read individual fields off it (\`rest.flag\`) or spread it onto an intrinsic element (\`{...rest}\`) — not as a bare value.\n` +
    `  3. Mark the loop position as @client-only so the destructure runs in JS on the client.\n` +
    `  4. Move the loop into a primitive that the adapter registers explicitly.`,
  unresolvableConst: 'Jinja',
}

/**
 * The `JinjaAdapter` template adapter. Pass an instance as the `adapter` option of `@barefootjs/vite`.
 *
 * @since 0.18.0
 * @stability alpha
 */
export class JinjaAdapter extends DslTemplateAdapter implements IRNodeEmitter<JinjaRenderCtx> {
  name = 'jinja'
  extension = '.jinja'
  templatesPerComponent = true
  /** A no-directive component is server output only; its client children are their own roots (#4100). */
  override serverComponentsStayOnServer = true

  /**
   * Identifier-path callees the Jinja runtime can render in template scope.
   * The relocate pass consults this map to mark matching calls as
   * template-safe; the SSR template emitter substitutes the JS call with the
   * registered `bf.NAME(...)` helper invocation.
   */
  templatePrimitives: TemplatePrimitiveRegistry = JINJA_PRIMITIVE_EMIT_MAP

  private options: Required<JinjaAdapterOptions>

  constructor(options: JinjaAdapterOptions = {}) {
    super()
    this.options = {
      clientJsBasePath: options.clientJsBasePath ?? '/static/components/',
      barefootJsPath: options.barefootJsPath ?? '/static/components/barefoot.js',
    }
  }

  protected readonly loopChildDiagnosticName = 'Jinja'
  // Two source names that Jinja's renaming of reserved names turns into one
  // template variable would read the same value (#3404).
  protected override readonly templateIdentifierSpelling = { ident: jinjaIdent, label: 'Jinja' }

  /**
   * Names (signal getters + props) whose value is a string. Selects `~`
   * for a `+` string concatenation; equality does not consume it — Jinja's
   * `==`/`!=` compare strings and numbers correctly.
   */
  protected stringValueNamesFor(ir: ComponentIR): Set<string> {
    return collectStringValueNames(ir)
  }

  protected contextConsumerSeed(ir: ComponentIR): string {
    return generateContextConsumerSeed(ir)
  }

  /** The units the elements and calls around the node being rendered open, outermost first (`renderElement`, `renderComponent`). */
  private unitChain: IRScopeUnit[] = []
  /** Whether the component's rendered roots differ in the unit they open (`IRScopeUnits.rootVaries`): each root element then names its own. */
  private rootVaries = false
  private scopeUnitName = ''

  override generate(ir: ComponentIR, options?: AdapterGenerateOptions): AdapterOutput {
    this.unitChain = []
    this.rootVaries = ir.metadata.scopeUnits?.rootVaries === true
    this.scopeUnitName = ir.metadata.componentName
    return super.generate(ir, options)
  }

  protected derivedMemoSeed(ir: ComponentIR): string {
    // The scope entry follows the seeds, so the key of a root that opens a
    // permanent unit (`data-bf-permanent={key()}`) reads a seeded value.
    return `${generateDerivedMemoSeed(this.memoCtx, ir, this.serverValueSettlements)}${this.rootVaries ? '' : this.scopeEntry(ir.metadata.scopeUnits?.root)}`
  }

  /**
   * The expression a template starts its body with: it settles the
   * instance's scope id from where it renders (`client_root` / `server_root`
   * in the Python runtime; spec/scope-ids.md). An expression, not a
   * `{% set %}`: a binding would shadow a prop of the same name. Both return
   * '', so nothing is written. `own` is the unit the root element opens
   * (`IRMetadata.scopeUnits.root`). A component whose roots disagree
   * (`rootVaries`) has no such unit up front: each root element names its own
   * where it is written (`renderScopeMarker`), so the branch that renders
   * decides.
   */
  private scopeEntry(own: IRScopeUnit | undefined): string {
    const unit = own ? `, ${this.unitExpr(own)}` : ''
    const method = this.serverOnly ? 'server_root' : 'client_root'
    return `{{ bf.${method}('${escapeJinjaSingleQuoted(this.scopeUnitName)}'${unit}) }}`
  }

  /**
   * The runtime value of a unit a node opens (`region_unit` /
   * `permanent_unit`). A key computed at render is evaluated here, where the
   * node is written, and falls back to the node's `id` the way the router
   * reads it; the runtime returns no unit when both come out empty.
   */
  private unitExpr(unit: IRScopeUnit): string {
    if (unit.kind === 'region') return `bf.region_unit('${escapeJinjaSingleQuoted(unit.id)}')`
    const { key } = unit
    if (key.kind === 'literal') return `bf.permanent_unit('${escapeJinjaSingleQuoted(key.value)}')`
    const fallback = key.fallback ? `, ${this.unitKeyExpr(key.fallback)}` : ''
    return `bf.permanent_unit(${this.unitKeyExpr(key.value)}${fallback})`
  }

  /** An attribute value as a bare Jinja expression (the value half of a props-dict entry). */
  private unitKeyExpr(value: AttrValue): string {
    const entry = emitAttrValue(value, this.componentPropEmitter, '_')
    return entry.slice(`${jinjaHashKey('_')}: `.length)
  }

  // ===========================================================================
  // Script Registration
  // ===========================================================================

  protected generateScriptRegistrations(ir: ComponentIR, scriptBaseName?: string, scriptAssets?: string[], preloadAssets?: string[]): string {
    // `scriptAssets`, when present (including `[]`), fully supersedes the
    // adapter-computed `barefootJsPath` / `clientJsBasePath` pair — see
    // `AdapterGenerateOptions.scriptAssets`. The caller (e.g. the Vite
    // plugin) has already decided the exact ordered URL list, including
    // whether any script is needed at all.
    if (scriptAssets) {
      if (scriptAssets.length === 0) return ''
      const lines: string[] = []
      // `preloadAssets` is only meaningful alongside a non-empty
      // `scriptAssets` (see `AdapterGenerateOptions.preloadAssets`) — this
      // branch is only reached when that already holds. Emitted BEFORE the
      // script registrations: every preload hint must precede the script
      // tags it describes, or the hint is useless.
      if (preloadAssets && preloadAssets.length > 0) {
        preloadAssets.forEach((url, i) => {
          lines.push(`{% set _bf_pre${i} = bf.register_preload('${url}') %}`)
        })
      }
      scriptAssets.forEach((url, i) => {
        lines.push(`{% set _bf_reg${i} = bf.register_script('${url}') %}`)
      })
      lines.push('')
      return lines.join('\n')
    }

    const hasInteractivity = hasClientInteractivity(ir)
    if (!hasInteractivity) return ''

    const name = scriptBaseName ?? ir.metadata.componentName
    const runtimePath = this.options.barefootJsPath
    const clientJsPath = `${this.options.clientJsBasePath}${name}.client.js`

    // Unlike Kolon's `:` line marker (which PRINTS a bare statement's value,
    // forcing a throwaway `my` bind so `register_script`'s return value
    // doesn't leak into the HTML), Jinja's `{% set %}` statement tag never
    // prints anything regardless — no throwaway-bind trick is needed here.
    // Distinct names are kept anyway for direct traceability with the Kolon
    // port (Jinja has no restriction on re-`{% set %}`ing the same name).
    const lines: string[] = []
    lines.push(`{% set _bf_reg0 = bf.register_script('${runtimePath}') %}`)
    lines.push(`{% set _bf_reg1 = bf.register_script('${clientJsPath}') %}`)
    lines.push('')
    return lines.join('\n')
  }

  // ===========================================================================
  // Node Rendering
  // ===========================================================================

  /**
   * Public entry point for node rendering. Delegates to the shared
   * `IRNodeEmitter` dispatcher; per-kind logic lives in the `IRNodeEmitter`
   * methods below.
   */
  renderNode(node: IRNode): string {
    return emitIRNode<JinjaRenderCtx>(node, this, {} as JinjaRenderCtx)
  }

  // ===========================================================================
  // IRNodeEmitter implementation (Jinja2)
  // ===========================================================================

  emitElement(node: IRElement, _ctx: JinjaRenderCtx, _emit: EmitIRNode<JinjaRenderCtx>): string {
    return this.renderElement(node)
  }

  emitText(node: IRText): string {
    // IRText carries the entity-DECODED value (Phase 1 decodes JSX
    // character references); re-escape for direct HTML emission, then
    // keep any tag opener (`{{`, `{%`, `{#`) away from the Jinja lexer.
    if (node.rawText) throw rawTextChildError()
    return escapeJinjaStaticText(escapeHtml(node.value))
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
    const value = rawTextPartList(parts, text => `'${escapeJinjaSingleQuoted(text)}'`, expr => this.renderExpression(expr, true) || "''")
    return `{{ bf.raw_text("${tag}", ${value}) | safe }}`
  }

  emitExpression(node: IRExpression): string {
    return this.renderExpression(node)
  }

  emitConditional(node: IRConditional, _ctx: JinjaRenderCtx, _emit: EmitIRNode<JinjaRenderCtx>): string {
    return this.renderConditional(node)
  }

  emitLoop(node: IRLoop, _ctx: JinjaRenderCtx, _emit: EmitIRNode<JinjaRenderCtx>): string {
    return this.renderLoop(node)
  }

  emitComponent(node: IRComponent, _ctx: JinjaRenderCtx, _emit: EmitIRNode<JinjaRenderCtx>): string {
    const rendered = this.renderComponent(node)
    // #3141: see `wrapComponentRootScopeComment`'s docstring.
    return node.needsScopeComment ? this.wrapComponentRootScopeComment(rendered) : rendered
  }

  emitFragment(node: IRFragment, _ctx: JinjaRenderCtx, _emit: EmitIRNode<JinjaRenderCtx>): string {
    return renderFragmentScope(node, children => this.renderChildren(children), rendered => this.wrapComponentRootScopeComment(rendered))
  }

  emitSlot(node: IRSlot): string {
    return this.renderSlot(node)
  }

  emitIfStatement(node: IRIfStatement, _ctx: JinjaRenderCtx, _emit: EmitIRNode<JinjaRenderCtx>): string {
    return this.renderIfStatement(node)
  }

  emitProvider(node: IRProvider, _ctx: JinjaRenderCtx, _emit: EmitIRNode<JinjaRenderCtx>): string {
    // SSR context propagation (#1297): bracket the children with a
    // provide/revoke pair on the shared controller-stash context stack so a
    // descendant `useContext` consumer reads the value during the same
    // render. Both helpers return '' (empty), so the inline `{{ … }}`
    // expression form discards their output cleanly — no extra whitespace,
    // no line-statement needed inside the element body.
    const value = this.providerValueJinja(node.valueProp, node.callbackKeys)
    const children = this.renderChildren(node.children)
    const name = node.contextName
    return (
      `{{ bf.provide_context('${name}', ${value}) }}` +
      children +
      `{{ bf.revoke_context('${name}') }}`
    )
  }

  /** Lower a `<Ctx.Provider value>` value prop to a Jinja expression. */
  private providerValueJinja(valueProp: IRProvider['valueProp'], callbackKeys?: readonly string[]): string {
    const v = valueProp.value
    if (v.kind === 'literal') {
      if (typeof v.value === 'string') {
        return `'${escapeJinjaSingleQuoted(v.value)}'`
      }
      if (typeof v.value === 'boolean') return v.value ? 'true' : 'false'
      return String(v.value)
    }
    if (v.kind === 'expression') {
      const dict = this.providerObjectLiteralJinja(v, callbackKeys)
      if (dict !== null) return dict
      return this.convertExpressionToJinja(v.expr)
    }
    if (v.kind === 'template') return this.convertTemplateLiteralPartsToJinja(v.parts)
    // Out-of-shape value (spread / jsx-children) — none; consumer defaults.
    return 'none'
  }

  /**
   * Lower an object-literal provider value (`value={{ open: () => props.open
   * ?? false, onOpenChange: … }}`) to a Jinja dict literal (#1897). The
   * SSR lowering is a per-member snapshot of what a consumer would READ
   * during the same render:
   *
   * - zero-param expression-body arrows are getters — lower the body (the
   *   value is fixed for the render, so the call-time indirection drops out)
   * - Callback members are client-only
   *   behavior SSR never invokes — lower to `none`
   * - anything else lowers through the normal expression pipeline (so an
   *   unsupported getter body still refuses loudly with BF101)
   *
   * Keys keep their JS names verbatim so a consumer-side `ctx.open` access
   * maps onto the same dict key. Returns `null` when the expression is not a
   * plain object literal (spread / computed key) — the caller falls back to
   * the whole-expression path, which refuses those shapes with BF101.
   */
  private providerObjectLiteralJinja(value: ExpressionAttr, callbackKeys?: readonly string[]): string | null {
    const members = providerObjectMembers(value, callbackKeys)
    if (members === null) return null
    const entries = members.map(m => lowerProviderMember(m.kind, () => {
      const key = jinjaHashKey(m.name)
      if (m.kind === 'function') return `${key}: none`
      const src = m.kind === 'getter' ? m.body : m.expr
      const object = m.parsedValue?.kind === 'object-literal'
        ? objectLiteralExprToJinjaDict(this.spreadCtx, m.parsedValue)
        : null
      return `${key}: ${object ?? this.convertExpressionToJinja(src)}`
    }))
    return `{${entries.join(', ')}}`
  }

  emitAsync(node: IRAsync, _ctx: JinjaRenderCtx, _emit: EmitIRNode<JinjaRenderCtx>): string {
    return this.renderAsync(node)
  }

  // ===========================================================================
  // Element Rendering
  // ===========================================================================

  renderElement(element: IRElement): string {
    // The root element of a component is the host's own: its unit is what the
    // instance settles (`scopeEntry`), and a call inside it finds that through
    // the host (`_bf_unit` falls back to the caller's unit), so it is not part
    // of the chain the calls evaluate: its key would be read again in a scope
    // a loop below may have rebound.
    const unit = element.needsScope ? undefined : unitOpenedByElement(element)
    // The root element of a component whose roots differ names its own unit in
    // its scope marker (`renderScopeMarker`). The shell writes the children
    // before it asks for the marker, so the pending entry is restored by
    // whatever element is rendered inside this one.
    const pending = this.rootElementUnit
    if (this.rootVaries && element.needsScope) this.rootElementUnit = { unit: unitOpenedByElement(element) }
    if (unit) this.unitChain.push(unit)
    try {
      return renderElementShell(element, this.elementShell)
    } finally {
      this.rootElementUnit = pending
      if (unit) this.unitChain.pop()
    }
  }

  /** Set by `renderElement` for the root element whose marker is being written, taken by `renderScopeMarker`. */
  private rootElementUnit: { unit: IRScopeUnit | undefined } | null = null

  /**
   * Route an `ssrPortalOwnerScope`-flagged element's ALREADY-RENDERED
   * markup (the `bf-po` attribute already stamped on its own tag) into
   * `bf.register_portal_element` instead of leaving it at its source
   * position (#3119).
   *
   * Jinja's native `{% set NAME %}…{% endset %}` set-block already
   * captures a nested render into a variable — the same mechanism
   * `renderComponent` uses for forwarded JSX children (see this file's
   * "Children capture" header section) — so no ERB/Go-style output-buffer
   * slicing or re-templating trick is needed: the element renders inline
   * as normal Jinja (its own `{{ }}` interpolations evaluate exactly as
   * they would anywhere else), the set-block captures the fully-evaluated
   * result into a local, and a SEPARATE `{% set _ = … %}` statement (never
   * `{{ }}`, so nothing prints at the source position) hands that string to
   * the portal collector — mirroring how `register_script` calls are
   * already threaded through `{% set %}` purely for their side effect
   * (`generateHead`/`generateRuntimeScripts` above).
   */
  private wrapSsrPortalElement(rendered: string): string {
    const captureName = `bf_po_${this.childrenCaptureCounter++}`
    const sinkName = `bf_po_sink_${this.childrenCaptureCounter++}`
    return `{% set ${captureName} %}${rendered}{% endset %}{% set ${sinkName} = bf.register_portal_element(${captureName}) %}`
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
        return `{{ bf.text_start("${expr.slotId}") | safe }}{{ bf.text_end() | safe }}`
      }
      return ''
    }

    // Text-position interpolation of a possibly-non-string value — see the
    // file header, divergence 2. Thread the IR-carried `.parsed` tree
    // through (mirrors go-template's `convertExpressionToGo(expr.expr,
    // classify, expr.parsed)`) so a resolved bare-identifier
    // `.map`/`.filter`/… callback (`resolveCallbackMethodFunctionReferences`,
    // #2206) isn't lost to a fresh, unresolved re-parse of the raw string.
    // A boolean text child renders nothing, an array its items one after
    // another (#3824, `planTextDisplay`).
    const { display, parsed } = expr.parsed ? this.textChildPlan(expr.parsed) : { display: 'plain', parsed: undefined }
    const converted = this.convertExpressionToJinja(expr.expr, parsed)
    if (display === 'empty') return expr.slotId ? `{{ bf.text_start("${expr.slotId}") | safe }}{{ bf.text_end() | safe }}` : ''
    const jinjaExpr = display === 'items'
      ? `bf.child_text(${converted}${rawTextPart ? ', true' : ''})`
      : `bf.string(${display === 'display' ? `bf.display(${converted})` : converted})`
    if (rawTextPart) return jinjaExpr

    if (expr.slotId) {
      return `{{ bf.text_start("${expr.slotId}") | safe }}{{ ${jinjaExpr} }}{{ bf.text_end() | safe }}`
    }

    return `{{ ${jinjaExpr} }}`
  }

  // ===========================================================================
  // Conditional Rendering
  // ===========================================================================

  renderConditional(cond: IRConditional): string {
    if (cond.clientOnly && cond.slotId) {
      return `{{ bf.comment("cond-start:${cond.slotId}") | safe }}{{ bf.comment("cond-end:${cond.slotId}") | safe }}`
    }

    // #3166: thread `cond.parsedCondition` through — a recognised
    // `<action>.isPending()` / `.error()` read has already been substituted
    // with its seed literal there; re-parsing `cond.condition` fresh here
    // would lose that and fall into the generic member-access lowering
    // (`fetchPosts['error']`, undefined in the Jinja context at render time).
    const condition = this.convertConditionToJinja(cond.condition, cond.parsedCondition)
    const whenTrue = this.renderNode(cond.whenTrue)
    const whenFalse = this.renderNodeOrNull(cond.whenFalse)

    // When slotId is present, add bf-c marker.
    // Use comment markers for fragments (multiple sibling elements), attribute
    // for single elements.
    const isFragmentBranch = cond.whenTrue.type === 'fragment' || cond.whenFalse.type === 'fragment'
    const useCommentMarkers = cond.slotId && isFragmentBranch

    let markedTrue = whenTrue
    let markedFalse = whenFalse
    if (cond.slotId && !useCommentMarkers) {
      markedTrue = this.addCondMarkerToFirstElement(whenTrue, cond.slotId)
      markedFalse = whenFalse ? this.addCondMarkerToFirstElement(whenFalse, cond.slotId) : whenFalse
    }

    // Inline, with no newline of our own around the tags (#3321): under
    // `trim_blocks` the newline AFTER a block tag is dropped, but one before
    // `{% if %}` or ending a branch rendered as whitespace between the
    // conditional and adjacent text (`x: off` for `x:{c ? 'on' : 'off'}`).
    let result: string
    if (useCommentMarkers) {
      // Fragment branches: use comment markers
      const inner = whenFalse
        ? `{% if ${condition} %}${whenTrue}{% else %}${whenFalse}{% endif %}`
        : `{% if ${condition} %}${whenTrue}{% endif %}`
      result = `{{ bf.comment("cond-start:${cond.slotId}") | safe }}${inner}{{ bf.comment("cond-end:${cond.slotId}") | safe }}`
    } else if (markedFalse) {
      result = `{% if ${condition} %}${markedTrue}{% else %}${markedFalse}{% endif %}`
    } else if (cond.slotId) {
      // Conditional with no else: wrap with comment markers for client hydration
      result = `{{ bf.comment("cond-start:${cond.slotId}") | safe }}{% if ${condition} %}${whenTrue}{% endif %}{{ bf.comment("cond-end:${cond.slotId}") | safe }}`
    } else {
      result = `{% if ${condition} %}${whenTrue}{% endif %}`
    }

    return result
  }

  /**
   * Add bf-c attribute to the first HTML element in a branch.
   * If no element found, wrap with comment markers.
   */
  private addCondMarkerToFirstElement(content: string, condId: string): string {
    // Match first HTML open tag
    const match = content.match(/^(<\w+)([\s>])/)
    if (match) {
      return content.replace(/^(<\w+)([\s>])/, `$1 ${BF_COND}="${condId}"$2`)
    }
    // Fall back to comment markers for non-element content
    return `{{ bf.comment("cond-start:${condId}") | safe }}${content}{{ bf.comment("cond-end:${condId}") | safe }}`
  }

  // ===========================================================================
  // Loop Rendering
  // ===========================================================================

  renderLoop(loop: IRLoop): string {
    // clientOnly loops must not render items at SSR time, but must still emit
    // the `loop:`/`/loop:` boundary marker pair (Hono and Go parity) so the
    // client runtime's mapArray() can locate the insertion anchor when
    // hydrating the array. Without the markers, mapArray() resolves
    // anchor = null and appends after sibling markers (#872). The marker id
    // disambiguates sibling `.map()` calls under the same parent (#1087).
    if (loop.clientOnly) {
      return `{{ bf.comment("loop:${loop.markerId}") | safe }}{{ bf.comment("/loop:${loop.markerId}") | safe }}`
    }

    // Jinja's `{% for item in list %}` binds a single loop variable — it
    // can't natively unpack a tuple the way a Python `for` statement can, so
    // a `.map()` destructure param never lowers to a bare Jinja for-target.
    // Instead, `isLowerableLoopDestructure` (#2087) admits any shape whose
    // bindings resolve to a per-adapter accessor without needing the JS/CSR
    // runtime: fixed bindings at any field/index depth (`{ id }`, `[k, v]`,
    // `{ user: { name } }`), array-rest (`[first, ...tail]`), and
    // object-rest whose every use is a member read (`rest.flag`) or a
    // `{...rest}` spread onto an intrinsic element. Each admitted binding
    // becomes a `{% set %}` local off the per-item var (a native accessor
    // for fixed bindings, `bf.slice`/`bf.omit` for rest), so the body's
    // `id` / `v` / `name` / `rest.flag` all resolve. Still refused (BF104):
    // a bare-value rest use (`String(rest)`, `{rest}` as text, `{...fn(rest)}`),
    // a rest spread onto a component/provider, `.filter().map(destructure)`,
    // and `__bf_`-prefixed binding names (would collide with the synthetic
    // per-item var).
    const loopPlan = this.loopPlanFor(loop, {
      resolveLiteralConst: (name) => this._resolveLiteralConst(name),
      callbackLowering: CALLBACK_LOWERING,
      spellStatic: staticValueToJinja,
    })
    loop = loopPlan.loop
    this.recordLoopPlanRefusals(loop, loopPlan, LOOP_REFUSALS)

    // A `.map()` loop whose array is a bare identifier bound to a local
    // const (module- or function-scope, #2946) with a non-statically-
    // evaluable initializer that reads props/signals/a function call (e.g.
    // `const entries = Object.entries(props.x ?? {}).filter(...)`) can't
    // render correctly. Left unchecked, `{% for item in entries %}` over an
    // unbound name would silently iterate zero times (Jinja's
    // `ChainableUndefined` tolerates it rather than raising) instead of
    // failing loudly. Pre-existing, general limitation, orthogonal to
    // #2087's destructure-binding work — newly reachable in this adapter's
    // test corpus only because the widened destructure gate (#2087 Phase
    // A/B) no longer refuses this fixture's `([emoji, users]) => ...`
    // param first.
    // #2208/#2946: a loop source that is a fully-static array literal —
    // either inline (`[{ label: 'Alpha' }, ...].map(...)`) or a bare
    // identifier bound to a local const (module- or function-scope) whose
    // initializer has no prop/signal/function-call dependency — inlines as
    // a native Jinja list/dict literal below. A runtime-computed local
    // (#2069, e.g. `Object.entries(props.tags).filter(...)`) still refuses
    // below, whichever scope it's declared in. `isNameShadowed` guards a
    // DIFFERENT, enclosing loop's own callback param shadowing this
    // identifier (fable review) — never resolve the static const in that
    // case. `rawArray` then falls through to the bare identifier expression
    // below, same as before #2208 — which still trips the pre-existing
    // BF101 gate for an unresolvable local const reference (a loud,
    // conservative refusal, not a silent wrong value). Canonical,
    // position-accurate predicate (#2482 Stage 2) — the enclosing loop
    // scope's own membership, not a coarse whole-component union.
    const staticArray = loopPlan.staticSource

    const rawArray = staticArray ?? this.convertExpressionToJinja(loop.array)
    // The source sorted by the loop's comparator, when it has one: the
    // plan decides the evaluator, the structured `{keys: …}` descriptor or
    // the refusal, which keeps the source unsorted so the template stays
    // valid (#3473).
    const array = spellSortedSource(loopPlan.sort, rawArray, {
      emit: (e) => this.convertExpressionToJinja('', e),
      eval: EVAL_SPELLING,
      structured: renderSortMethod,
      refuse: (message, suggestion) => this._recordExprBF101(message, suggestion),
    })
    const param = loop.param
    // Jinja's `{% for item in array %}` binds the item directly. The index,
    // when needed (`.keys().map(k => ...)` or an explicit `index` param),
    // comes from Jinja's own loop object (`loop.index0`, 0-based) — no
    // Kolon-style `$~loopvar.index` indirection needed.

    // A `.keys()` iteration's param is the index and a lowered destructure's
    // bindings read off the item, so either iterates a throwaway item var
    // (`loopPlan.itemVar`). The index local (a `.keys()` param or an explicit
    // index param) reads Jinja's `loop.index0`. Each destructure binding is a
    // local off the item var, spelled from its structured `segments` path
    // (#2087 Phase B, never `b.path`): a native accessor for a fixed binding,
    // the runtime's slice / omit for an array / object rest — a true
    // residual, not an alias of the whole item. An object iteration's key and value
    // bind through the for-header below instead.
    const loopVar = loopPlan.itemVar
    const indexLocalLines: string[] = []
    // The index of a `.filter().map()` row is its place among the rows the
    // filter keeps, not in the source: a counter the guard advances, where an
    // unfiltered loop reads Jinja's own `loop.index0`.
    const filterCounter = loopPlan.filter ? `bf_fi_${loop.markerId.replace(/\W/g, '_')}` : null
    const indexExpr = filterCounter ? `${filterCounter}.i` : 'loop.index0'
    const rowIndexLines: string[] = []
    if (loopPlan.indexLocal) {
      const set = `{% set ${jinjaIdent(loopPlan.indexLocal)} = ${indexExpr} %}`
      if (filterCounter) rowIndexLines.push(set)
      else indexLocalLines.push(set)
    }
    for (const { name, value } of spellDestructureLocals(loopPlan, jinjaIdent(loopVar), DESTRUCTURE_SPELLING)) {
      indexLocalLines.push(`{% set ${jinjaIdent(name)} = ${value} %}`)
    }

    // The row window (#3473): the row's scope around everything that
    // evaluates per row (the preamble locals' initializers, the children
    // under `inLoop`, the whole-item-conditional key anchor). The filter
    // predicate stays outside it: a filter callback's own param is a
    // separate frame, never folded into the `.map()` row.
    const { rootAliases, preamble: preambleLines, body: bodyChildren } = this.renderLoopRow(loop, {
      preamble: (d) => `{% set ${jinjaIdent(d.name)} = ${this.convertExpressionToJinja(d.raw, d.valueParsed)} %}`,
      keyAnchor: (key) => `{{ bf.comment("loop-i:" ~ bf.escape_comment_key(${this.convertExpressionToJinja(key)})) | safe }}`,
    })

    // A name the filter predicate captures from an enclosing row that this
    // loop's own row binds again would read the row's item inside the loop;
    // keep the enclosing value under a loop-scoped alias (#3402).
    const captureAliases = loopPlan.captureAliases
    const lines: string[] = []
    for (const { name, alias } of rootAliases) lines.push(`{% set ${jinjaIdent(alias)} = ${jinjaIdent(name)} %}`)
    for (const { name, alias } of captureAliases) lines.push(`{% set ${jinjaIdent(alias)} = ${jinjaIdent(name)} %}`)
    // Scoped per-call-site marker so sibling `.map()`s under the same parent
    // each get their own reconciliation range.
    lines.push(`{{ bf.comment("loop:${loop.markerId}") | safe }}`)
    // `objectIteration` (#2168 object-entries-map): Python `dict` preserves
    // JS `Object.entries()`'s insertion-order semantics natively, so this
    // lowers straight to Jinja's own dict-iteration forms — no runtime
    // helper needed. `.items()` binds `index` (the KEY) alongside `param`;
    // `.keys()`/`.values()` bind `param` alone.
    const forHeader = loop.objectIteration === 'entries'
      ? `{% for ${jinjaIdent(loop.index ?? param)}, ${jinjaIdent(param)} in ${array}.items() %}`
      : loop.objectIteration === 'keys'
        ? `{% for ${jinjaIdent(param)} in ${array}.keys() %}`
        : loop.objectIteration === 'values'
          ? `{% for ${jinjaIdent(param)} in ${array}.values() %}`
          : `{% for ${jinjaIdent(loopVar)} in ${array} %}`
    if (filterCounter) lines.push(`{% set ${filterCounter} = namespace(i=0) %}`)
    lines.push(forHeader)
    for (const il of indexLocalLines) lines.push(il)

    // The row, inside the filter's guard for a filter().map() loop. The plan
    // renames the predicate's shadowed captures to their aliases (#3402) and
    // refuses a filter without a predicate (#3534).
    const rowPath = this.rowPathLines(loop, loopPlan.indexLocal, indexExpr)
    // The counter advances once the row has read its index (the local and the
    // row key), inside the guard, so only kept rows count.
    const advance = filterCounter && (rowIndexLines.length > 0 || rowPath.usesIndex) ? `{% set ${filterCounter}.i = ${filterCounter}.i + 1 %}` : ''
    const pairLine = loopPlan.pairKey ? [`{% set ${jinjaIdent(param)} = [${loopPlan.pairKey}, ${jinjaIdent(param)}] %}`] : []
    const rowLines = [...rowIndexLines, ...pairLine, ...preambleLines, rowPath.push, advance, bodyChildren, rowPath.pop]
    lines.push(...spellFilteredRow(loopPlan.filter, rowLines.filter((l) => l !== ''), {
      // See the file header, divergence 1: the loop-hoist filter test is a
      // condition position too.
      condition: (filter) =>
        truthyTest(
          this.filterTestPlan(filter),
          this.renderInScope(this.scope.enterAliases(filter.aliases), () => this.renderJinjaFilterExpr(filter.onRow, param)),
        ),
      refuse: (message, suggestion) => this._recordExprBF101(message, suggestion),
      refused: 'true',
      open: (condition) => `{% if ${condition} %}`,
      close: '{% endif %}',
    }))

    lines.push(`{% endfor %}`)
    lines.push(`{{ bf.comment("/loop:${loop.markerId}") | safe }}`)

    return lines.join('\n')
  }

  /**
   * The statements that add a row's key to the row path of the components in
   * the row (spec/scope-ids.md "Positions"), as Hono's `rowKeyPlan` decides
   * the key: the row's key expression, else its index. Empty for a row with
   * no component call in it, which has nothing to pass the path to. Emitted
   * as `{% set %}`, so nothing is written.
   */
  private rowPathLines(loop: IRLoop, indexLocal: string | null, indexExpr: string): { push: string; pop: string; usesIndex: boolean } {
    if (!loop.children.some(containsComponentCall)) return { push: '', pop: '', usesIndex: false }
    let key: string
    let usesIndex = false
    if (loop.key && loop.key.trim()) {
      key = this.convertExpressionToJinja(loop.key)
    } else {
      // The `keys()` / `Object.keys()` / `Object.values()` shapes bind no index.
      const bindsIndex = !!loop.index && loop.iterationShape !== 'keys' && loop.objectIteration !== 'keys' && loop.objectIteration !== 'values'
      const bound = bindsIndex && (indexLocal === loop.index || loop.objectIteration === 'entries')
      key = bound ? jinjaIdent(loop.index!) : indexExpr
      usesIndex = !bound
    }
    return {
      push: `{% set _bf_row_in = bf.row_push(${key}) %}`,
      pop: `{% set _bf_row_out = bf.row_pop() %}`,
      usesIndex,
    }
  }

  // ===========================================================================
  // Component Rendering
  // ===========================================================================

  /**
   * AttrValue lowering for component invocation props (Jinja dict-entry
   * form). Jinja CANNOT splat a dict into positional args, so every prop is
   * emitted as a `'key': value` entry that the caller collects into ONE dict
   * literal passed to `bf.render_child(name, { ... })`.
   *
   * `jsx-children` returns empty — children are captured via a Jinja
   * set-block below, not threaded through the dict entry list.
   */
  private readonly componentPropEmitter: AttrValueEmitter = {
    emitLiteral: (value, name) => `${jinjaHashKey(name)}: '${escapeJinjaSingleQuoted(value.value)}'`,
    emitExpression: (value, name) => {
      if (value.parts) {
        return `${jinjaHashKey(name)}: ${this.convertTemplateLiteralPartsToJinja(value.parts)}`
      }
      const init = inlineChildPropConst(value.parsed, this.computedConsts)
      if (init) return `${jinjaHashKey(name)}: ${this.convertExpressionToJinja('', init, 'value')}`
      // Inline object-literal child prop (carousel's `opts={{ align: 'start' }}`):
      // lower to a Jinja dict so the child can serialize it (`data-opts`),
      // instead of refusing the bare object with BF101. (#1971) Read the
      // IR-carried structured `ParsedExpr` tree (#2018) instead of
      // re-parsing `value.expr`; the lowering returns null for any
      // non-object-literal shape, so the common non-object case falls
      // straight through to the bare-expression path below.
      if (value.parsed) {
        const dict = objectLiteralExprToJinjaDict(this.spreadCtx, value.parsed)
        if (dict !== null) return `${jinjaHashKey(name)}: ${dict}`
      }
      return `${jinjaHashKey(name)}: ${this.convertExpressionToJinja(value.expr)}`
    },
    emitSpread: (value) => {
      // Jinja dicts can't be splatted into the entry list the way `**`
      // flattens Python kwargs into a call literal. `renderComponent`
      // handles EVERY spread shape itself (both the enumerated propsObject
      // case and the general nested `dict(base, **spread)` fold — see its
      // own docstring), so this callback is never reached for `kind:
      // 'spread'` props; it only exists to satisfy the `AttrValueEmitter`
      // interface.
      return this.convertExpressionToJinja(value.expr)
    },
    emitTemplate: (value, name) =>
      `${jinjaHashKey(name)}: ${this.convertTemplateLiteralPartsToJinja(value.parts)}`,
    emitBooleanAttr: (_value, name) => `${jinjaHashKey(name)}: true`,
    emitBooleanShorthand: (_value, name) => `${jinjaHashKey(name)}: true`,
    // JSX children flow through the Jinja set-block capture below; they're
    // not part of the dict entry list.
    emitJsxChildren: () => '',
  }


  /**
   * Fold ordered prop segments into a single Jinja expression via nested
   * `dict(base, **top)` calls — CPython's `dict()` builtin raises
   * `TemplateSyntaxError` on MORE THAN ONE `**` per call, so a flat
   * `dict(**a, **b, **c)` is not an option; each successive segment wraps
   * the accumulator as the positional `base` with the new segment
   * `**`-unpacked on top, later argument wins on key conflict — exactly
   * like `{...a, ...b}`. A spread segment's expression is wrapped
   * `(EXPR or {})` before unpacking: Jinja's `ChainableUndefined` lets a
   * missing bag (e.g. `children.props` when `children` was never passed)
   * chain through member access without raising, but `**`-unpacking an
   * `Undefined`/`None` value still fails, so the `or {}` guard normalises
   * it to an empty dict first (verified against real jinja2 3.1.6).
   * Empty `'entries'` segments are dropped so a leading/trailing spread
   * doesn't drag in a needless `dict({}, **...)`. Returns `'{}'` when
   * every segment is empty (no props at all).
   */
  private combineComponentPropSegments(
    segments: ReadonlyArray<{ kind: 'entries'; parts: string[] } | { kind: 'spread'; expr: string }>,
  ): string {
    let acc: string | null = null
    for (const seg of segments) {
      if (seg.kind === 'entries') {
        if (seg.parts.length === 0) continue
        const text = `{${seg.parts.join(', ')}}`
        acc = acc === null ? text : `dict(${acc}, **${text})`
      } else {
        const text = `(${seg.expr} or {})`
        acc = acc === null ? text : `dict(${acc}, **${text})`
      }
    }
    return acc ?? '{}'
  }

  renderComponent(comp: IRComponent): string {
    // Each named JSX-valued prop (`header={<strong>Title</strong>}`, #2168)
    // and the forwarded children are captured with a set-block, evaluated in
    // the parent's template scope (signals, conditionals), and passed by
    // name; `render_child` materializes the children through the backend
    // before handing them to the child. See the file header, divergence 4,
    // for why a set-block (not a macro) is the uniform mechanism. A named
    // slot's capture name is counter-based: a prop name can contain
    // characters (`data-slot`) that are no valid `{% set %}` target.
    const tplName = childTemplateName(comp.name, this.importAliases)
    const captures: string[] = []
    const capture = (children: IRNode[], name: () => string) => {
      // The arguments render inside the unit the call opens.
      if (comp.opens) this.unitChain.push(comp.opens)
      const body = this.renderChildren(children)
      if (comp.opens) this.unitChain.pop()
      const captured = name()
      captures.push(`{% set ${captured} %}${body}{% endset %}`)
      return captured
    }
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
          case 'named-slot':
            return `${jinjaHashKey(entry.name)}: ${capture(entry.children, () => `bf_prop_${this.childrenCaptureCounter++}`)}`
          case 'props-param':
            return `${jinjaHashKey(entry.name)}: ${jinjaIdent(entry.name)}`
          case 'slot-id':
            return `${jinjaHashKey('_bf_slot')}: '${entry.slotId}'`
          case 'children':
            return `${jinjaHashKey('children')}: ${capture(entry.children, () => `bf_children_${comp.slotId ?? 'c' + this.childrenCaptureCounter++}`)}`
        }
      },
      spread: (value) => this.convertExpressionToJinja(value.expr),
      // The fallback (no caller keys recorded) is JS `name in props` read
      // off the value: present unless `undefined` (`UNDEF`, or a
      // never-seeded variable), so an explicit `null` counts as passed.
      presentParam: (name) => {
        const v = jinjaIdent(name)
        return `({${jinjaHashKey(name)}: ${v}} if bf.passed(${jinjaHashKey(name)}, ${v} is defined) else {})`
      },
    })
    const placement = this.scopePlacementEntries(comp)
    if (placement.length > 0) segments.push({ kind: 'entries', parts: placement })
    const dict = isEmptyComponentProps(segments) ? '' : `, ${this.combineComponentPropSegments(segments)}`
    // A server component's child call says so: a "use client" child then
    // renders as a hydration root of its own (#4100).
    const call = this.serverOnly ? 'render_from_server' : 'render_child'
    return `${captures.join('')}{{ bf.${call}('${tplName}'${dict}) | safe }}`
  }

  /**
   * What the call tells the callee about where it sits, as reserved props the
   * runtime takes off before the callee sees them (`BarefootJS.child_of`;
   * spec/scope-ids.md "Positions"):
   *
   *   - `_bf_slot` of a row root too: the slot is the row root's link (`bf-h`
   *     / `bf-m`) even though its id is its own; `_bf_own` says the id is
   *     minted, not derived from the slot;
   *   - `_bf_unit`: the units the call is written in, when the call or a
   *     `<Region>` / `data-bf-permanent` node around it (in this component,
   *     around a layout the call is an argument of included) opens one: the
   *     nearest that is a unit at render wins. A call in no unit takes its
   *     host's;
   *   - `_bf_unsendable`: the props the compiler found cannot be serialized
   *     (signals, memos, reads of them), refused if the call crosses a unit.
   *     A prop marked `function` is a handler the template never passes, so
   *     it is left out; a function a host passes is found by the runtime.
   *
   * Where the layout itself places its children (a `<Region>` inside the
   * layout's own template) is the layout's to say, and that template is a
   * different file: the children captured here render in the units written
   * around them in this file.
   */
  private scopePlacementEntries(comp: IRComponent): string[] {
    const parts: string[] = []
    if (comp.loopItemRoot) {
      if (comp.slotId != null) parts.push(`${jinjaHashKey('_bf_slot')}: '${comp.slotId}'`)
      parts.push(`${jinjaHashKey('_bf_own')}: true`)
    }
    // The units around the call, innermost first: the first that is a unit at
    // render (a computed key may come out empty) is the one the call sits in,
    // and the caller's own unit is the last resort.
    const units = [comp.opens, ...[...this.unitChain].reverse()].filter((u): u is IRScopeUnit => u !== undefined)
    if (units.length > 0) parts.push(`${jinjaHashKey('_bf_unit')}: (${units.map((u) => this.unitExpr(u)).join(' or ')})`)
    const unsendable = (comp.unsendableProps ?? []).filter((p) => p.why !== 'function')
    if (unsendable.length > 0) {
      const entries = unsendable.map((p) => `${jinjaHashKey(p.name)}: '${p.why}'`)
      parts.push(`${jinjaHashKey('_bf_unsendable')}: {${entries.join(', ')}}`)
    }
    return parts
  }

  /** Uniquifies the `presenceOrUndefined` temp binding (`bf_puN`) so two
   *  presence-folded attrs in one template don't collide. */
  private presenceVarCounter = 0
  // ===========================================================================
  // If-Statement (Conditional Return) Rendering
  // ===========================================================================

  protected renderIfStatement(ifStmt: IRIfStatement): string {
    const condition = this.convertConditionToJinja(ifStmt.condition, ifStmt.parsedCondition)
    const consequent = ifStmt.consequent.type === 'if-statement'
      ? this.renderIfStatement(ifStmt.consequent as IRIfStatement)
      : this.renderNode(ifStmt.consequent)
    let result = `{% if ${condition} %}\n${consequent}\n`

    if (ifStmt.alternate) {
      if (ifStmt.alternate.type === 'if-statement') {
        const altResult = this.renderIfStatement(ifStmt.alternate as IRIfStatement)
        // Replace leading "{% if" with "{% elif"
        result += altResult.replace(/^\{% if/, '{% elif')
        // The nested statement already closed the chain.
        return result
      } else {
        const alternate = this.renderNode(ifStmt.alternate)
        result += `{% else %}\n${alternate}\n`
      }
    } else {
      // No alternate: the component renders nothing, as an empty scope pair
      // (spec/compiler.md "Empty scopes").
      result += `{% else %}\n${this.wrapComponentRootScopeComment('<!--bf-empty-->')}\n`
    }

    result += `{% endif %}`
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
    const open = this.serverOnly ? 'bf.scope_comment(false)' : 'bf.scope_comment()'
    return `{{ ${open} | safe }}${rendered}{{ bf.scope_comment_end() | safe }}`
  }

  private renderSlot(_slot: IRSlot): string {
    // Captured children arrive under the `children` context key (see
    // renderComponent's set-block capture + render_child call), so the var
    // is `children`. The content is already-rendered markup, so emit it
    // as-is via `| safe` — otherwise Jinja's autoescape would entity-escape
    // the child tags. (The IR producer doesn't currently emit `slot`
    // nodes — `{children}` lowers to an expression whose captured value is
    // already raw — so this is defensive correctness for if/when a slot
    // node is produced.)
    return `{{ ${jinjaIdent('children')} | safe }}`
  }

  override renderAsync(node: IRAsync): string {
    const fallback = this.renderNode(node.fallback)
    const children = this.renderChildren(node.children)
    // Capture the fallback into a Jinja set-block and pass its rendered HTML
    // to `bf.async_boundary`, which wraps it in a `<div bf-async="aX">`
    // placeholder. Same shape as `renderComponent`'s children capture.
    const captureName = `bf_async_fallback_${node.id}`
    return `{% set ${captureName} %}${fallback}{% endset %}{{ bf.async_boundary('${node.id}', ${captureName}) | safe }}\n${children}`
  }

  // ===========================================================================
  // Attribute Rendering
  // ===========================================================================

  /**
   * AttrValue lowering for intrinsic-element attributes (Jinja).
   */
  private readonly elementAttrEmitter: AttrValueEmitter = {
    emitLiteral: (value, name) => `${name}="${escapeJinjaStaticText(escapeHtml(value.value))}"`,
    emitExpression: (source, name) => {
      // A computed const reads as its initializer (#3494).
      const value = inlineComputedConstAttr(source, this.computedConsts)
      // `style={{ … }}` object literal → a CSS string with dynamic values
      // interpolated, instead of refusing the bare object with BF101 (#1322).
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
        boolStr: (expr, attr) => this.shouldBoolStr(expr, attr),
      })
      // A dynamic value is printed through `bf.attr_value`, which escapes
      // markup the component received.
      const attrValue = (printed: string) => `${name}="{{ bf.attr_value(${printed}) }}"`
      const attr = (v: string, boolStr: boolean) =>
        boolStr ? `${name}="{{ bf.bool_str(${v}) }}"` : attrValue(`bf.string(${v})`)
      // Each kind is documented on `AttrExpressionPlan`.
      // The nil test is `is defined and is not none`: a var missing from the
      // context reads as Undefined, not `none` (see `providerValueJinja`).
      switch (plan.kind) {
        case 'omit-nullable': {
          // A bare read here, so it doubles as the guard test and the value.
          const v = this.convertExpressionToJinja(value.expr)
          return `\n{% if ${v} is defined and ${v} is not none %}\n${attr(v, plan.boolStr)}\n{% endif %}\n`
        }
        case 'boolean-attr': {
          const v = this.convertExpressionToJinja(value.expr, value.parsed)
          return `{{ ('${name}' if ${this.wrapConditionExpr(value.expr, v, value.parsed)} else '') }}`
        }
        case 'presence': {
          const v = this.convertExpressionToJinja(value.expr)
          const tmp = `bf_pu${this.presenceVarCounter++}`
          return `\n{% set ${tmp} = ${v} %}\n{% if ${this.wrapConditionExpr(value.expr, tmp, value.parsed)} %}\n${attr(tmp, plan.boolStr)}\n{% endif %}\n`
        }
        case 'undefined-alternate': {
          // Reuse the parsed branches so lowering can inspect them directly.
          const m = plan.ternary
          const cond = this.convertConditionToJinja(m.condition, m.testParsed)
          const val = this.convertExpressionToJinja(m.consequent, m.consequentParsed)
          return `\n{% if ${cond} %}\n${attrValue(`bf.string(${val})`)}\n{% endif %}\n`
        }
        case 'omit-nil': {
          const v = this.convertExpressionToJinja(value.expr, value.parsed)
          const tmp = `bf_pu${this.presenceVarCounter++}`
          return `\n{% set ${tmp} = ${v} %}\n{% if ${tmp} is defined and ${tmp} is not none %}\n${attr(tmp, plan.boolStr)}\n{% endif %}\n`
        }
        case 'plain':
          return attr(this.convertExpressionToJinja(value.expr, value.parsed), plan.boolStr)
      }
    },
    emitBooleanAttr: (_value, name) => bareAttrMarkup(name),
    emitTemplate: (value, name) =>
      `${name}="{{ bf.attr_value(${this.convertTemplateLiteralPartsToJinja(value.parts)}) }}"`,
    // Spread attributes (`<div {...attrs()} />`) lower through the
    // `bf.spread_attrs` runtime helper, mirroring the Xslate adapter.
    emitSpread: (value) => {
      const plan = planSpreadAttr(value, {
        propsObjectName: this.propsObjectName,
        propsParams: this.propsParams,
        localConstants: this.localConstants ?? [],
        isBound: (n) => this.scope.isBound(n),
      })
      // `{...props}`: props arrive as separate template vars, so enumerate them.
      if (plan.kind === 'props-object') {
        const entries = plan.params.map((p) => `${jinjaHashKey(p)}: ${jinjaIdent(p)}`)
        return `{{ bf.spread_attrs({${entries.join(', ')}}) | safe }}`
      }
      // A conditional inline-object spread (`{...(cond ? {…} : {})}`) lowers to
      // a ternary of hashes; the falsy `{}` omits the key.
      for (const candidate of plan.candidates) {
        const lowered = conditionalSpreadToJinja(this.spreadCtx, candidate)
        if (lowered !== null) return `{{ bf.spread_attrs(${lowered}) | safe }}`
      }
      return `{{ bf.spread_attrs(${this.convertExpressionToJinja(value.expr)}) | safe }}`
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
        // Lower the `__html` expression and emit it through Jinja's `| safe`
        // filter, which suppresses the environment's autoescape for this one
        // value. The runtime evaluates the expression, so no template-metachar
        // guard applies; the element already carries its hydration slot marker. #2319.
        `{{ ${this.convertExpressionToJinja(expr, parsed)} | safe }}`,
      ),
    renderChildren: children => this.renderChildren(children),
    renderRawTextContent: (tag, parts) => this.renderRawTextContent(tag, parts),
    renderScopeMarker: instanceIdExpr => this.renderScopeMarker(instanceIdExpr),
    renderSlotMarker: slotId => this.renderSlotMarker(slotId),
    dataKeyRelay: `{{ bf.data_key_attr() | safe }}`,
    scopeIdValue: `{{ bf.scope_attr() }}`,
    wrapSsrPortalElement: rendered => this.wrapSsrPortalElement(rendered),
  }

  /**
   * Lower a `style={{ … }}` object literal to a `bf.style_object(...)` call,
   * e.g. `{ backgroundColor: color }` → `{{ bf.style_object("background-color",
   * color) }}`. `style_object` is the single oracle-matching sanitizer (ported
   * from Hono's `hasUnsafeStyleValue`): it drops any key:value pair whose
   * value could break out of a CSS declaration and HTML-escapes the rest,
   * returning a `Markup` so Jinja's autoescape doesn't double-escape it (#2261).
   * Returns null when the shape is unsupported or any value can't be lowered
   * (caller falls through to BF101). (#1322)
   */
  private tryLowerStyleObject(value: ExpressionAttr): string | null {
    const entries = planStyleObject(value)
    if (!entries) return null
    const args = entries.flatMap(e => [
      JSON.stringify(e.cssKey),
      e.kind === 'literal' ? JSON.stringify(e.value) : this.convertExpressionToJinja(e.expr, e.parsed),
    ])
    return `{{ bf.style_object(${args.join(', ')}) }}`
  }

  // ===========================================================================
  // Hydration Markers
  // ===========================================================================

  renderScopeMarker(_instanceIdExpr: string): string {
    // bf-s is the addressable scope id. hydration_attrs adds bf-h / bf-m /
    // bf-r conditionally; props_attr adds bf-p when props are present.
    // A server component is no hydration root and its props stay on the
    // server; it names its host only below a "use client" component, at
    // any depth, which the runtime decides (#4100).
    // The entry of a root that varies sits inside the attribute value, where
    // it writes nothing, so the markers that follow read the settled id.
    const entry = this.rootElementUnit ? this.scopeEntry(this.rootElementUnit.unit) : ''
    this.rootElementUnit = null
    if (this.serverOnly) return `bf-s="${entry}{{ bf.scope_attr() }}" {{ bf.hydration_attrs(false) | safe }}`
    return `bf-s="${entry}{{ bf.scope_attr() }}" {{ bf.hydration_attrs() | safe }} {{ bf.props_attr() | safe }}`
  }

  renderSlotMarker(slotId: string): string {
    return `${BF_SLOT}="${slotId}"`
  }

  renderCondMarker(condId: string): string {
    return `${BF_COND}="${condId}"`
  }

  // ===========================================================================
  // Filter Predicate Rendering (ParsedExpr → Jinja)
  // ===========================================================================

  /**
   * Convert a ParsedExpr AST to a Jinja expression string for filter
   * predicates. Wraps the shared ParsedExpr dispatcher with a
   * `JinjaFilterEmitter` carrying the predicate's loop param and any
   * block-body local var aliases.
   */
  private renderJinjaFilterExpr(
    expr: ParsedExpr,
    param: string,
    localVarMap: Map<string, string> = new Map(),
  ): string {
    // The predicate's own param shadows an outer string-typed name.
    const predicateScope = this.scope.enterCallback([param])
    return emitParsedExpr(
      expr,
      new JinjaFilterEmitter(
        param,
        localVarMap,
        (n, property, path) => this._isStringValueName(n, property, path, predicateScope),
        // A nested callback method inside the predicate has no Jinja scalar
        // form — surface BF101 (#2038) instead of silently degrading it to
        // its receiver.
        (message, reason) => this._recordExprBF101(message, reason),
        n => this.scope.isBound(n),
        this.scope.propsObject,
      ).typedBy(this.operandTyping, predicateScope),
    )
  }

  // ===========================================================================
  // Expression Conversion: JS → Jinja
  // ===========================================================================

  private convertTemplateLiteralPartsToJinja(literalParts: IRTemplatePart[]): string {
    const parts: string[] = []
    for (const part of literalParts) {
      if (part.type === 'string') {
        parts.push(`'${escapeJinjaSingleQuoted(part.value)}'`)
      } else if (part.type === 'expression') {
        parts.push(`bf.string(${this.convertExpressionToJinja(part.expr, this.splitLiteralValue(literalParts, part))})`)
      } else if (part.type === 'ternary') {
        const cond = this.convertConditionToJinja(part.condition)
        parts.push(
          `('${escapeJinjaSingleQuoted(part.whenTrue)}' if ${cond} else '${escapeJinjaSingleQuoted(part.whenFalse)}')`,
        )
      } else if (part.type === 'lookup') {
        // `${MAP[KEY]}` against a Record<T, string> literal — emit a Jinja
        // dict literal with an immediate `.get(key, '')` lookup. `.get`'s
        // explicit default mirrors the go-template adapter's "empty when no
        // case matches" semantics directly (Jinja's bare `{…}[missing]`
        // already stringifies to '' too, verified empirically, but `.get`
        // is the more direct/idiomatic expression of the same contract).
        const keyExpr = this.convertExpressionToJinja(part.key)
        const entries = Object.entries(part.cases)
          .map(([k, v]) => `${jinjaHashKey(k)}: '${escapeJinjaSingleQuoted(v)}'`)
          .join(', ')
        parts.push(`bf.string({${entries}}.get(${keyExpr}, ''))`)
      }
    }
    // Join with Jinja string concatenation (`~`). Every term is already a
    // string (literal or `bf.string(...)`-wrapped), so `~`'s own `str()`
    // coercion is a no-op here.
    return parts.length === 1 ? parts[0] : parts.join(' ~ ')
  }

  /**
   * Build the EmitContext seam the top-level `ParsedExpr` emitter depends on.
   * Built as a private object (the adapter does NOT `implements JinjaEmitContext`)
   * so the wrapped bookkeeping — `_searchParamsLocals`, the const/record
   * resolvers, BF101 recording, the filter-predicate entry — stays private and
   * off the exported adapter's public type, matching the Go adapter's
   * `emitCtx` and the `spreadCtx` / `memoCtx` seams below.
   */
  private get emitCtx(): JinjaEmitContext {
    return {
      _searchParamsLocals: this._searchParamsLocals,
      _propsObjectName: this.propsObjectName,
      _isGlobalName: (name: string) => this.computedConsts?.isGlobal(name) ?? false,
      _loweringMatchers: this._loweringMatchers,
      _resolveModuleStringConst: (name) => this._resolveModuleStringConst(name),
      _resolveLiteralConst: (name) => this._resolveLiteralConst(name),
      _rootPropReadName: (name) => rootPropReadName(name, this.scope, this.rootPropAliases),
      _isRootPropsObject: (expr) => isRootPropsObject(expr, n => this.scope.isBound(n), this.scope.propsObject),
      _resolveStaticRecordLiteral: (o, k) => this._resolveStaticRecordLiteral(o, k),
      _staticConstMember: (o, k) => spellStaticConstMember(o, k, this.localConstants, n => this.scope.isBound(n), this.errorSink()),
      _isOpaqueLocalAccessorCall: (name) => isOpaqueLocalAccessorName(name, this.localConstants),
      _arithmeticCoercion: (op, operand, other) => this.arithmeticCoercion(op, operand, other, n => this.isLoopBoundName(n)),
      _isStringValueName: (name, property, path) => this._isStringValueName(name, property, path),
      _operandTyping: () => this.operandTypingAt(),
      _recordExprBF101: (message, reason) => this._recordExprBF101(message, reason),
      _renderJinjaFilterExprPublic: (e, p) => this._renderJinjaFilterExprPublic(e, p),
    }
  }

  /**
   * Build the narrow context the extracted spread lowering depends on. Passing
   * a purpose-built object (rather than `this`) keeps the adapter's bookkeeping
   * members private — they stay internal implementation detail, not part of the
   * exported class's public surface.
   */
  private get spreadCtx(): JinjaSpreadContext {
    return {
      componentName: this.componentName,
      errors: this.errors,
      localConstants: this.localConstants,
      propsParams: this.propsParams,
      convertExpressionToJinja: (e, preParsed) => this.convertExpressionToJinja(e, preParsed),
      convertConditionToJinja: (e, preParsed) => this.convertConditionToJinja(e, preParsed),
    }
  }

  /** Build the narrow context the extracted memo seeding depends on. */
  private get memoCtx(): JinjaMemoContext {
    return {
      convertExpressionToJinja: (e, preParsed, pos) => this.convertExpressionToJinja(e, preParsed, pos),
      errors: this.errors,
    }
  }

  private convertExpressionToJinja(
    expr: string,
    preParsed?: ParsedExpr,
    pos: 'rendered' | 'value' = 'rendered',
  ): string {
    // Parse-first lowering — parity with the Xslate adapter's
    // `convertExpressionToKolon`. Parse the JS expression once, gate it on the
    // shared `isSupported`, and render every supported shape through the AST
    // emitter. Unsupported shapes surface as BF101.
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

    // #2843: a registered lowering plugin's call (the built-in `queryHref`,
    // or any userland plugin) is recognised no matter where it sits in the
    // tree — a ternary branch, a template-literal interpolation, … — not
    // only when `parsed.kind === 'call'` directly. That recognition now
    // lives in `JinjaTopLevelEmitter`'s `lowering` seam, consulted by
    // `emitParsedExpr`'s shared `call` dispatch; the support gate below is
    // passed `this._loweringMatchers` so a matched call's params (e.g.
    // `queryHref`'s object literal, otherwise `unsupported` at `rendered`
    // position) are admitted wherever the call is nested.
    //
    // `pos` distinguishes a derived-seed RHS (an assignment, checked via
    // `isSupportedValue`) from every other, genuinely rendered call site —
    // the rendered gate would otherwise re-refuse a tree the seed plan
    // already classified `derived` at value position (#2696 review).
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
            ? `${support.reason}\n\nOptions:\n1. Use /* @client */ for client-side evaluation\n2. Pre-compute the value in the backend`
            : 'Options:\n1. Use /* @client */ for client-side evaluation\n2. Pre-compute the value in the backend',
        },
      })
      // Safe Jinja empty-string literal — valid in every context the result
      // might land in.
      return "''"
    }

    return this.renderParsedExprToJinja(parsed)
  }

  /**
   * Convert a JS condition (an `if` / ternary / loop-filter test) to a Jinja
   * boolean expression, routing through `bf.truthy(...)` unless the
   * expression is structurally already boolean-shaped. See the file header,
   * divergence 1.
   */
  private convertConditionToJinja(expr: string, preParsed?: ParsedExpr): string {
    const jinja = this.convertExpressionToJinja(expr, preParsed)
    return this.wrapConditionExpr(expr, jinja, preParsed)
  }

  /**
   * Shared helper: given the ORIGINAL JS expression (or its already-parsed
   * tree) and its ALREADY-RENDERED Jinja text, wrap the rendered text with
   * `bf.truthy(...)` unless the expression is structurally boolean-shaped.
   * Split from `convertConditionToJinja` so a caller that already lowered the
   * expression for another purpose (e.g. the `presenceOrUndefined` temp bind)
   * doesn't lower it twice.
   */
  private wrapConditionExpr(expr: string, jinja: string, preParsed?: ParsedExpr): string {
    return truthyTest(preParsed ? planTest(preParsed, this.operandTypingAt(), NATIVE_SAFE) : planTestOfSource(expr, this.operandTypingAt(), NATIVE_SAFE), jinja)
  }

  /** The ToBoolean plan of a loop filter's predicate, typed in the predicate's own scope (#3824). */
  private filterTestPlan(filter: { readonly predicate: ParsedExpr; readonly param: string }): PrimitivePlan {
    return planTest(filter.predicate, this.operandTypingAt(this.scope.enterCallback([filter.param])), NATIVE_SAFE)
  }

  /**
   * Render a full ParsedExpr tree to Jinja for top-level (non-filter)
   * expressions where identifiers are signals / template vars.
   */
  private renderParsedExprToJinja(expr: ParsedExpr): string {
    return emitParsedExpr(expr, new JinjaTopLevelEmitter(this.emitCtx))
  }

  /** Whether `name` (a signal getter or prop) holds a string value at
   *  `scope`, which picks `~` for a `+` string concatenation (Jinja's `==`/
   *  `!=` compare strings and numbers correctly, so equality does not
   *  consume it). A loop row or callback binding of the same name shadows
   *  the outer typing. */
  private _isStringValueName(name: string, componentProperty = false, path: readonly string[] = [], scope = this.scope): boolean {
    return this.isStringValueNameAt(name, componentProperty, path, scope)
  }

  /** Position-accurate loop-bound-name check — see `this.scope`'s docstring. */
  private isLoopBoundName(name: string): boolean {
    return this.scope.isBound(name)
  }

  /**
   * Whether an attribute-value expression should route through
   * `bf.bool_str` (vs. plain `bf.string`) at its interpolation site.
   * `isExplicitStringCall` is checked FIRST and short-circuits the other
   * three: an explicit `String(x)` call already lowers to `bf.string(x)`,
   * which — unlike Kolon's Perl port — correctly stringifies a real
   * boolean on its own (see `runtime.js_string`'s bool branch), so
   * layering `bf.bool_str` on top would run Python truthiness over the
   * ALREADY-STRINGIFIED text instead of the original boolean. See
   * `isExplicitStringCall`'s docstring in `@barefootjs/jsx`'s `adapters/boolean-result.ts` for the full
   * double-wrap failure mode this guards against.
   */
  private shouldBoolStr(expr: string, name: string): boolean {
    if (isExplicitStringCall(expr)) return false
    return isBooleanResultExpr(expr) || isAriaBooleanAttr(name) || isBooleanTypedPropRef(expr, { propsObjectName: this.propsObjectName, booleanTypedProps: this.booleanTypedProps, isBound: (n) => this.scope.isBound(n) })
  }

  /**
   * Inline a const (any scope) whose initializer is a pure numeric or
   * single-quoted string literal (`const totalPages = 5`, #1897
   * pagination) — function-scope consts never reach the per-render
   * context, so a bare reference would resolve to Undefined.
   *
   * The lookup is a flat name match with no notion of AST scope, so a
   * name bound by the CURRENTLY ENCLOSING loop's item/index/destructure/
   * preamble param never inlines (#2221) — the occurrence may be the
   * loop's own (shadowing) binding, and substituting the outer const's
   * value there renders every iteration with the same hard-coded literal.
   * Position-accurate via the threaded `this.scope` (#2482 Stage 2) — a
   * same-named const elsewhere in the component, outside any loop that
   * shadows it, still inlines.
   */
  private _resolveLiteralConst(name: string): string | null {
    const lit = lookupLiteralConst(name, this.localConstants, n => this.scope.isBound(n))
    if (lit === null) return null
    if (lit.kind === 'number') return numberLiteral(lit.value, null)
    if (lit.kind === 'boolean') return lit.text === 'true' ? 'true' : 'false'
    if (lit.kind === 'null') return 'none'
    return `'${escapeJinjaSingleQuoted(lit.text)}'`
  }

  /**
   * Resolve `IDENT.key` where `IDENT` is a module-scope object-literal const
   * (`variantClasses.ghost`, #1896/#1897) to the looked-up scalar.
   *
   * The lookup is a flat name match on `objectName` with no notion of AST
   * scope, so an enclosing loop callback's own param of the same name
   * (`.map((cfg) => <li>{cfg.x}</li>)` shadowing a module `const cfg = {…}`)
   * still resolved to the OUTER const's member value at every iteration
   * (#2237) — the sibling hazard to #2221's `_resolveLiteralConst`.
   * Position-accurate via the threaded `this.scope` (#2482 Stage 2), passed
   * as `lookupStaticRecordLiteral`'s required guard: a name the CURRENTLY
   * ENCLOSING loop binds never inlines, falling back to the bare
   * `cfg['x']` member expression (which a Jinja for-loop binds correctly
   * at the shadowed occurrence); a same-named const elsewhere, outside any
   * loop that shadows it, still inlines.
   */
  private _resolveStaticRecordLiteral(objectName: string, key: string): string | null {
    const hit = lookupStaticRecordLiteral(objectName, key, this.localConstants, name => this.scope.isBound(name))
    if (!hit) return null
    return hit.kind === 'number'
      ? hit.text
      : `'${escapeJinjaSingleQuoted(hit.text)}'`
  }

  private _resolveModuleStringConst(name: string): string | null {
    // A loop body may bind a `{% set %}` local that shadows a module const of
    // the same name; never inline inside one (conservative — drop to the
    // bare identifier).
    if (this.inLoop) return null
    const value = this.moduleStringConsts.get(name)
    if (value === undefined) return null
    return `'${escapeJinjaSingleQuoted(value)}'`
  }

  private _recordExprBF101(message: string, reason?: string): void {
    this.errors.push({
      code: 'BF101',
      severity: 'error',
      message,
      loc: { file: this.componentName + '.tsx', start: { line: 1, column: 0 }, end: { line: 1, column: 0 } },
      suggestion: {
        message: reason
          ? `${reason}\n\nOptions:\n1. Use /* @client */ for client-side evaluation\n2. Pre-compute the value in the backend`
          : 'Options:\n1. Use /* @client */ for client-side evaluation\n2. Pre-compute the value in the backend',
      },
    })
  }

  /** Internal hook for higher-order: predicate body re-uses the filter emitter. */
  private _renderJinjaFilterExprPublic(expr: ParsedExpr, param: string): string {
    return this.renderJinjaFilterExpr(expr, param)
  }
}

export const jinjaAdapter = new JinjaAdapter()

/**
 * Static template text (an element's text run or a literal attribute value,
 * already HTML-escaped) with every brace that could open a Jinja tag
 * (`{{`, `{%`, `{#`, or a trailing `{` before the adapter's next tag)
 * printed through an output tag, so Jinja renders it as written. A carriage
 * return is printed through an output tag too: Jinja's lexer rewrites a
 * `\r\n` or a lone `\r` in template text to `\n`. A brace right before a
 * CR is printed through its tag as well, so it cannot join the CR's tag into
 * a longer opener.
 */
function escapeJinjaStaticText(s: string): string {
  return escapeBraceDelimiters(s, '{%#\r', "{{ '{' }}").replaceAll('\r', "{{ '\\r' }}")
}
