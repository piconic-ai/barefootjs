/**
 * BarefootJS minijinja (Rust) Template Adapter
 *
 * Generates Jinja2-compatible template files (.j2) from BarefootJS IR,
 * rendered at conformance-test / runtime by the `minijinja` Rust crate
 * (`packages/adapter-rust/runtime/`) instead of Python's `jinja2` package.
 *
 * Near-verbatim port of the Jinja2 adapter
 * (packages/adapter-jinja/src/adapter/jinja-adapter.ts), itself a
 * near-mechanical port of the Text::Xslate (Kolon) adapter
 * (packages/adapter-xslate/src/adapter/xslate-adapter.ts). The EMITTED
 * TEMPLATE SYNTAX IS IDENTICAL to adapter-jinja's output — minijinja 2.21 is
 * Jinja2-compatible for everything this adapter emits (verified by an
 * orchestrator spike; see the Environment contract below). Only identity
 * fields differ (`MinijinjaAdapter`, `name = 'minijinja'`, `extension =
 * '.j2'`) plus the render engine that interprets the syntax at request time.
 * The syntax table below is therefore inherited unchanged from the Jinja2
 * adapter's own header, which in turn documents its lineage from Kolon:
 *
 *   Kolon `<: EXPR :>`                → Jinja `{{ EXPR }}`                (HTML-escaped)
 *   Kolon `<: EXPR | mark_raw :>`     → Jinja `{{ EXPR | safe }}`         (raw)
 *   Kolon `$bf.method(args)`          → Jinja `bf.method(args)`
 *   Kolon `$name`                     → Jinja `name`
 *   Kolon `: if (C) { A : } else { B : }` → Jinja `{% if C %}A{% else %}B{% endif %}` (`elsif` → `{% elif %}`)
 *   Kolon `: for $arr -> $item { … : }`   → Jinja `{% for item in arr %}…{% endfor %}`
 *   Kolon `: my $x = e;`              → Jinja `{% set x = e %}`
 *   Kolon `{ k => v }` hashref        → Jinja `{'k': v}` dict literal (ALWAYS quoted key — see `lib/minijinja-naming.ts`)
 *   Kolon `~` concat                  → Jinja `~` concat
 *   Kolon `//` defined-or             → `(bf.keep_nonnil(l) or [r])[0]` (Jinja has no `//`; `keep_nonnil` boxes `l` unless it is none or undefined — a context var that was never seeded, Jinja's `ChainableUndefined`/minijinja's `UndefinedBehavior::Chainable`, reads as JS `undefined` — so each operand is rendered once and a chain grows linearly, #3839 — see `expr/emitters.ts`'s `spellNullish`)
 *   Kolon macro children capture      → Jinja `{% set NAME %}…{% endset %}` set-block (see "Children capture" below)
 *
 * The `minijinja::Environment` this adapter's output assumes (constructed in
 * the Rust runtime's `backend_minijinja.rs`, verified by the orchestrator
 * spike against minijinja 2.21.0 — see that crate's module docs for the
 * full verification notes):
 *
 *   env.set_loader(minijinja::path_loader(templates_dir));       // .j2 files
 *   env.set_undefined_behavior(UndefinedBehavior::Chainable);    // == Jinja2's ChainableUndefined; `missing.deep` renders '' — verified
 *   env.set_trim_blocks(true);
 *   env.set_lstrip_blocks(true);
 *   env.set_auto_escape_callback(|_| AutoEscape::Html);          // REQUIRED: .j2 is not auto-escaped by default in minijinja
 *   env.set_formatter(<custom formatter>);                       // MarkupSafe-compatible &#39; (not minijinja's default &#x27;), JS-shaped number formatting via format_js_number as a fallback, true/false for bools, undefined/none print nothing
 *
 * `trim_blocks`/`lstrip_blocks` are required because this adapter places
 * `{% … %}` control tags on their own source line (mirroring Kolon's
 * line-statement `:` mode, which consumes its own line for free); without
 * them every such line would leak a stray newline/indentation into the
 * rendered HTML. Templates are named `<snake_case_component>.j2` (same
 * convention as adapter-jinja's `.jinja` files and Xslate's `.tx` files).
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
 *      cosmetic. This routing is retained unchanged for the minijinja port —
 *      the Rust runtime's own default `Display` formatting for a `Value`
 *      differs from CPython jinja2's `str()` in its own ways (float
 *      trailing-zero formatting in particular), so `bf.string(...)` stays
 *      the primary, uniform mechanism; the custom formatter's
 *      `format_js_number` (see the Environment contract above) is only a
 *      fallback for values that reach the formatter unrouted.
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
 *      shape as a safe HTML value (Python jinja2's `Markup`; minijinja's
 *      `Value::from_safe_string`, under the Environment's HTML
 *      auto-escape callback) with no macro indirection needed; the captured
 *      name is then referenced bare (`NAME`, not `NAME()`) everywhere the
 *      Kolon port called `NAME()`.
 *   5. **Reserved-word identifier mangling** (`lib/minijinja-naming.ts`). Every
 *      bare Jinja variable reference / `{% set %}` target is passed through
 *      `minijinjaIdent()`; the Rust runtime must apply the IDENTICAL mangling
 *      (`mangle_ident` in `render_named`) when it builds the per-render
 *      context (so a prop literally named e.g. `class` is threaded through
 *      as context key `'class_'` on both sides). Dict-LITERAL keys are a
 *      separate, unconditional concern — see `minijinjaHashKey`'s docstring
 *      for why they are always quoted (unlike Kolon's bareword-key sugar).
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
import type { ParsedExpr, LoopBindingPathSegment, PrimitivePlan, BindingScope } from '@barefootjs/jsx'
import { isOpaqueLocalAccessorName } from '@barefootjs/jsx'
import { BF_SLOT, BF_COND, escapeHtml } from '@barefootjs/shared'

import type { JinjaRenderCtx } from './lib/types.ts'
import { JINJA_PRIMITIVE_EMIT_MAP } from './lib/constants.ts'
import { minijinjaHashKey, minijinjaIdent, escapeMinijinjaSingleQuoted } from './lib/minijinja-naming.ts'
import { renderSortMethod, EVAL_SPELLING } from './expr/array-method.ts'
import { staticValueToMinijinja } from './lib/static-value.ts'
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
import {
  callbackMarkEntry,
  identifiersOf,
  markCallbackProps,
  mayBeUnnamed,
  placementEntries,
  scopeHead,
  unitMj,
  type EnclosingUnit,
} from './scope-placement.ts'

export type { MinijinjaAdapterOptions } from './lib/types.ts'
import type { MinijinjaAdapterOptions } from './lib/types.ts'

/**
 * Build a chained Jinja attribute/subscript accessor from a `.map()`
 * destructure binding's structured `segments` path (#2087 Phase B) — walking
 * `segments` instead of string-parsing `LoopParamBinding.path` (repo rule:
 * never parse JS/TS syntax with regex or string matching). Verified against
 * the real minijinja 2.21 engine (scratch spike): a `field` step with an
 * identifier key reads via native dotted access (`.name`, cheapest / most
 * idiomatic Jinja form); a non-identifier key (`data-priority`) reads via a
 * single-quoted bracket subscript (`['data-priority']`, same quoting
 * convention as `minijinjaHashKey`/`escapeMinijinjaSingleQuoted` — quotes are
 * mandatory here since a bareword subscript would be a variable lookup, not
 * this adapter's concern for a bracket step but kept consistent regardless);
 * an `index` step reads a numeric Array index (`[0]`). Empty `segments` (a
 * rest binding at the loop root) returns `base` unchanged.
 */
function minijinjaAccessorFromSegments(base: string, segments: readonly LoopBindingPathSegment[]): string {
  let accessor = base
  for (const seg of segments) {
    accessor +=
      seg.kind === 'index'
        ? `[${seg.index}]`
        : seg.isIdent
          ? `.${seg.key}`
          : `['${escapeMinijinjaSingleQuoted(seg.key)}']`
  }
  return accessor
}

/** How a lowered loop destructure binding reads off the row item. */
const DESTRUCTURE_SPELLING: DestructureSpelling = {
  accessor: minijinjaAccessorFromSegments,
  length: (parent) => `bf.length(${parent})`,
  slice: (parent, from) => `bf.slice(${parent}, ${from}, bf.undefined)`,
  omit: (parent, keys) => `bf.omit(${parent}, [${keys.map((k) => `'${escapeMinijinjaSingleQuoted(k)}'`).join(', ')}])`,
}

/** The wording of the loop refusals the plan decides (BF104 / BF101). */
const LOOP_REFUSALS: LoopRefusalSpelling = {
  destructureMessage: (param) =>
    `Loop callback uses an array/object destructure pattern (\`${param}\`) that the Jinja adapter cannot lower — the rest binding is used in a way (bare value, or spread onto a component) that has no native Jinja accessor form.`,
  destructureSuggestion:
    `Options:\n` +
    `  1. Read the rest binding as a member access (\`rest.field\`) or spread it onto an intrinsic element (\`<li {...rest}>\`) instead of using it as a bare value.\n` +
    `  2. Mark the loop position as @client-only so the destructure runs in JS on the client.\n` +
    `  3. Move the loop into a primitive that the adapter registers explicitly.`,
  unresolvableConst: 'MiniJinja',
}

/**
 * The `MinijinjaAdapter` template adapter. Pass an instance as the `adapter` option of `@barefootjs/vite`.
 *
 * @since 0.18.0
 * @stability alpha
 */
export class MinijinjaAdapter extends DslTemplateAdapter implements IRNodeEmitter<JinjaRenderCtx> {
  name = 'minijinja'
  extension = '.j2'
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

  private options: Required<MinijinjaAdapterOptions>

  constructor(options: MinijinjaAdapterOptions = {}) {
    super()
    this.options = {
      clientJsBasePath: options.clientJsBasePath ?? '/static/components/',
      barefootJsPath: options.barefootJsPath ?? '/static/components/barefoot.js',
    }
  }

  protected readonly loopChildDiagnosticName = 'Jinja'
  // Two source names that MiniJinja's renaming of reserved names turns into one
  // template variable would read the same value (#3404).
  protected override readonly templateIdentifierSpelling = { ident: minijinjaIdent, label: 'MiniJinja' }

  /**
   * Names (signal getters + props) whose value is a string. Selects `~`
   * for a `+` string concatenation; equality does not consume it — Jinja's
   * `==`/`!=` compare strings and numbers correctly.
   */
  protected stringValueNamesFor(ir: ComponentIR): Set<string> {
    return collectStringValueNames(ir)
  }

  protected override resetAdapterState(ir: ComponentIR): void {
    this.functionNames = new Set([
      ...ir.metadata.localFunctions.map((fn) => fn.name),
      ...ir.metadata.localConstants.filter((c) => c.isFunctionValue || c.parsed?.kind === 'arrow').map((c) => c.name),
      ...ir.metadata.signals.flatMap((signal) => (signal.setter ? [signal.setter] : [])),
    ])
    this.rootVaries = ir.metadata.scopeUnits?.rootVaries === true
    this.enclosingUnits = []
    this.unitLocalCounter = 0
    this.sourceNames = identifiersOf(ir)
  }

  protected contextConsumerSeed(ir: ComponentIR): string {
    return generateContextConsumerSeed(ir)
  }

  /**
   * The memo seeds, then the statement that names the instance (`scopeHead`):
   * after them, so a permanent key computed from a memo reads the value the
   * template computed. The runtime's `bf` is a value, so the statement rebinds
   * it to the instance the rest of the template renders with. The name of the
   * root's unit is fixed when the root element opens one; a component whose
   * root branches disagree names it where the branch renders (`atRootUnit`).
   */
  protected derivedMemoSeed(ir: ComponentIR): string {
    const root = ir.metadata.scopeUnits?.root
    const own = root ? unitMj(root, (value) => this.attrValueMj(value)) : null
    return generateDerivedMemoSeed(this.memoCtx, ir, this.serverValueSettlements) + scopeHead(ir.metadata.componentName, !this.serverOnly, own)
  }

  /** An attribute value as a MiniJinja expression: a permanent key that is computed at render (`unitMj`). */
  private attrValueMj(value: AttrValue): string {
    switch (value.kind) {
      case 'literal':
        return `'${escapeMinijinjaSingleQuoted(String(value.value))}'`
      case 'template':
        return this.convertTemplateLiteralPartsToJinja(value.parts)
      case 'expression':
        return value.parts
          ? this.convertTemplateLiteralPartsToJinja(value.parts)
          : this.convertExpressionToJinja(value.expr, value.parsed)
      default:
        return 'none'
    }
  }

  /**
   * Names the component declares as functions (local functions, function-valued
   * consts, signal setters), which tell a call's functions apart from a handler
   * that may hold `undefined` (`markCallbackProps`).
   */
  private functionNames: Set<string> = new Set()
  /**
   * The units of the elements and calls being rendered that open one below the
   * component's root element, innermost first: where a call written here sits
   * (`placementEntries`).
   */
  private enclosingUnits: EnclosingUnit[] = []
  /** Names the locals that hold the units of elements with a computed key (`renderElement`). */
  private unitLocalCounter = 0
  /** The component's root branches open different units (`IRMetadata.scopeUnits.rootVaries`). */
  private rootVaries = false
  /** The identifiers the component spells, which a generated local avoids (`generatedName`). */
  private sourceNames = new Set<string>()

  /**
   * The name of a local the template generates: `base`, moved off every
   * identifier the component spells, so a binding of the source (a loop
   * parameter named `__bf_unit_0`) is never shadowed or declared twice. A pure
   * function of `base`, so each place that names a local agrees. Every local
   * this adapter introduces for scope ids goes through here.
   */
  private generatedName(base: string): string {
    let name = base
    while (this.sourceNames.has(name)) name += '_'
    return name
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
      // tags it describes, or the hint is useless (see `register_preload`'s
      // docstring in the Rust runtime — `bf.register_preload`/`bf.scripts()`
      // preserve that ordering downstream, so codegen order is what fixes
      // it here).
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
    // keep any tag opener (`{{`, `{%`, `{#`) away from the MiniJinja lexer.
    if (node.rawText) throw rawTextChildError()
    return escapeMinijinjaStaticText(escapeHtml(node.value))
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
    const value = rawTextPartList(parts, text => `'${escapeMinijinjaSingleQuoted(text)}'`, expr => this.renderExpression(expr, true) || "''")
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
        return `'${escapeMinijinjaSingleQuoted(v.value)}'`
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
      const key = minijinjaHashKey(m.name)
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
    // An element that opens a unit below the root is the unit of every call
    // written inside it (`enclosingUnits`). The component's own root element is
    // the host's: its unit is what the instance settles (`derivedMemoSeed`, or
    // `atRootUnit`), and a call inside it finds that through the host.
    // A computed key is read once, where the element opens, into a local: a
    // loop below the element can bind the same name again, and the call reads
    // the unit the element named.
    const opened = element.needsScope ? null : unitOpenedByElement(element)
    if (!opened) return this.atRootUnit(element, renderElementShell(element, this.elementShell))
    const mj = unitMj(opened, (value) => this.attrValueMj(value))
    const local = mayBeUnnamed(opened) ? this.generatedName(`__bf_unit_${this.unitLocalCounter++}`) : null
    this.enclosingUnits.unshift({ unit: opened, mj: local ?? mj })
    try {
      const rendered = this.atRootUnit(element, renderElementShell(element, this.elementShell))
      return local ? `{% set ${local} = ${mj} %}${rendered}` : rendered
    } finally {
      this.enclosingUnits.shift()
    }
  }

  /**
   * A root element that opens a unit, in a component whose roots disagree on the
   * unit they open: the instance is named again in this unit when this branch
   * renders (`root_unit`), so its id, and the ids of what it hosts, are the ones
   * of this root. The id named for the context's unit stays reserved and is not
   * emitted. The statement rebinds `bf` for the element and what is rendered
   * inside it.
   */
  private atRootUnit(element: IRElement, rendered: string): string {
    const unit = this.rootVaries && element.needsScope ? unitOpenedByElement(element) : null
    if (!unit) return rendered
    return `{% set bf = bf.root_unit(${unitMj(unit, (value) => this.attrValueMj(value))}) %}${rendered}`
  }

  /**
   * Route an `ssrPortalOwnerScope`-flagged element's ALREADY-RENDERED
   * markup (the `bf-po` attribute already stamped on its own tag) into
   * `bf.register_portal_element` instead of leaving it at its source
   * position (#3119).
   *
   * Reuses minijinja's native `{% set NAME %}…{% endset %}` set-block —
   * the SAME mechanism `renderComponent` already uses to forward JSX
   * children (see this file's "Children capture" header notes): the
   * element renders inline as normal minijinja (its own `{{ }}`
   * interpolations evaluate exactly as they would anywhere else), the
   * set-block captures the fully-evaluated result into a local, and a
   * SEPARATE `{% set _ = … %}` statement (never `{{ }}`, so nothing prints
   * at the source position) hands that string to the portal collector —
   * mirroring how `register_script` calls are already threaded through
   * `{% set %}` purely for their side effect (`generateHead`/
   * `generateRuntimeScripts` above).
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
    // (undefined at render time).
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

    // Inline, with no newline of our own around the tags (#3321): a newline
    // before `{% if %}` or ending a branch rendered as whitespace between the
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

    // An array/object-destructure loop param (`([emoji, users]) => ...` or
    // `({ name, age }) => ...`) lowers to invalid Jinja in general — Jinja's
    // `for item in list` binds a single loop variable and can't unpack a
    // tuple the way a Python `for` statement can. `isLowerableLoopDestructure`
    // (#2087) instead admits any FIXED-binding shape — single field, nested
    // field, array-index, any depth/mix (`{ user: { name } }`, `([k, v])`,
    // `{ cells: [head] }`) — by walking the binding's structured `segments`
    // path into a chained Jinja accessor (`__bf_item.user.name`,
    // `minijinjaAccessorFromSegments`), plus array-rest (`[first, ...tail]`,
    // native `bf.slice`) and object-rest (`{ id, ...rest }`, native
    // `bf.omit`) whose every use is a member read (`rest.flag`) or a
    // `{...rest}` spread onto an intrinsic element. Bare-value rest uses, a
    // spread onto a component/provider, and `.filter().map(destructure)`
    // still have no Jinja scalar form → BF104.
    const loopPlan = this.loopPlanFor(loop, {
      resolveLiteralConst: (name) => this._resolveLiteralConst(name),
      callbackLowering: CALLBACK_LOWERING,
      spellStatic: staticValueToMinijinja,
    })
    loop = loopPlan.loop
    this.recordLoopPlanRefusals(loop, loopPlan, LOOP_REFUSALS)

    // A `.map()` loop whose array is a bare identifier bound to a local
    // const (module- or function-scope, #2946) with a non-statically-
    // evaluable initializer that reads props/signals/a function call (e.g.
    // `const entries = Object.entries(props.x ?? {}).filter(...)`) can't
    // render correctly. Locals get no per-render stash slot — this
    // adapter's only "elsewhere" is inlining a const's value at its use
    // site (`_resolveLiteralConst`'s numeric/single-quoted-string fast
    // path, or a static-record-literal lookup), never binding one as a
    // `{% set %}` template local. Left unchecked, `{% for item in entries
    // %}` over an unbound name would silently iterate zero times
    // (minijinja's `UndefinedBehavior::Chainable` tolerates it rather than
    // raising, same as Jinja's `ChainableUndefined`) instead of failing
    // loudly. Pre-existing, general limitation, orthogonal to #2087's
    // destructure-binding work — newly reachable in this adapter's test
    // corpus only because the widened destructure gate (#2087 Phase A/B)
    // no longer refuses this fixture's `([emoji, users]) => ...` param
    // first. Mirrors adapter-jinja's identical check.
    // #2208/#2946: a loop source that is a fully-static array literal —
    // either inline (`[{ label: 'Alpha' }, ...].map(...)`) or a bare
    // identifier bound to a local const (module- or function-scope) whose
    // initializer has no prop/signal/function-call dependency — inlines as
    // a native MiniJinja list/dict literal below. A runtime-computed local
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
    // index param) reads MiniJinja's `loop.index0`. Each destructure binding is a
    // local off the item var, spelled from its structured `segments` path
    // (#2087 Phase B, never `b.path`): a native accessor for a fixed binding,
    // the runtime's slice / omit for an array / object rest — a true
    // residual, not an alias of the whole item. An object iteration's key and value
    // bind through the for-header below instead.
    const loopVar = loopPlan.itemVar
    // The index of a `.filter().map()` row is its place among the rows the
    // filter keeps, not in the source: a counter the guard advances, where an
    // unfiltered loop reads MiniJinja's own `loop.index0`.
    const rowIndex = this.rowIndexSource(loop, !!loopPlan.filter)
    const indexSet = loopPlan.indexLocal ? [`{% set ${minijinjaIdent(loopPlan.indexLocal)} = ${rowIndex.expr} %}`] : []
    // A filtered row reads its index inside the guard, before the counter advances.
    const indexLocalLines: string[] = rowIndex.counter ? [] : indexSet
    const rowIndexLines: string[] = rowIndex.counter ? indexSet : []
    for (const { name, value } of spellDestructureLocals(loopPlan, minijinjaIdent(loopVar), DESTRUCTURE_SPELLING)) {
      indexLocalLines.push(`{% set ${minijinjaIdent(name)} = ${value} %}`)
    }

    // The row window (#3473): the row's scope around everything that
    // evaluates per row (the preamble locals' initializers, the children
    // under `inLoop`, the whole-item-conditional key anchor). The filter
    // predicate stays outside it: a filter callback's own param is a
    // separate frame, never folded into the `.map()` row.
    const { row, rootAliases, preamble: preambleLines, body: bodyChildren } = this.renderLoopRow(loop, {
      preamble: (d) => `{% set ${minijinjaIdent(d.name)} = ${this.convertExpressionToJinja(d.raw, d.valueParsed)} %}`,
      keyAnchor: (key) => `{{ bf.comment("loop-i:" ~ bf.escape_comment_key(${this.convertExpressionToJinja(key)})) | safe }}`,
    })

    // A name the filter predicate captures from an enclosing row that this
    // loop's own row binds again would read the row's item inside the loop;
    // keep the enclosing value under a loop-scoped alias (#3402).
    const captureAliases = loopPlan.captureAliases
    const lines: string[] = []
    // Scoped per-call-site marker so sibling `.map()`s under the same parent
    // each get their own reconciliation range.
    for (const { name, alias } of rootAliases) lines.push(`{% set ${minijinjaIdent(alias)} = ${minijinjaIdent(name)} %}`)
    for (const { name, alias } of captureAliases) lines.push(`{% set ${minijinjaIdent(alias)} = ${minijinjaIdent(name)} %}`)
    lines.push(`{{ bf.comment("loop:${loop.markerId}") | safe }}`)
    // `objectIteration` (#2168 object-entries-map): minijinja has no
    // built-in `.items()` OBJECT METHOD (unlike Python's dict) — `|items`
    // is a FILTER, yielding `[key, value]` pairs, which the `for` tag's
    // own tuple-unpack target (`for a, b in ...`, mirroring Jinja2) binds
    // directly. There's no `|keys`/`|values` filter, so `'keys'`/`'values'`
    // reuse the SAME `|items` pairs and bind the unused half to a
    // throwaway name. Order is whatever the underlying `BTreeMap` gives —
    // sorted-by-key, not JS insertion order (a deliberate design choice
    // for a DIFFERENT feature, canonical JSON encoding — see `num.rs`);
    // this happens to satisfy the current fixture, but is a documented
    // known limitation for out-of-alphabetical-order data, same as Go.
    const forHeader = loop.objectIteration === 'entries'
      ? `{% for ${minijinjaIdent(loop.index ?? param)}, ${minijinjaIdent(param)} in ${array}|items %}`
      : loop.objectIteration === 'keys'
        ? `{% for ${minijinjaIdent(param)}, __bf_v in ${array}|items %}`
        : loop.objectIteration === 'values'
          ? `{% for __bf_k, ${minijinjaIdent(param)} in ${array}|items %}`
          : `{% for ${minijinjaIdent(loopVar)} in ${array} %}`
    lines.push(...rowIndex.declare)
    lines.push(forHeader)
    for (const il of indexLocalLines) lines.push(il)

    // The row, inside the filter's guard for a filter().map() loop. The plan
    // renames the predicate's shadowed captures to their aliases (#3402) and
    // refuses a filter without a predicate (#3534).
    const rowPath = this.rowPathLines(loop, row, loopPlan.indexLocal, rowIndex.expr)
    // The counter advances once the row has read its index (the local and the
    // row key), inside the guard, so only kept rows count.
    const advance = rowIndex.advance(rowIndexLines.length > 0 || rowPath.usesIndex)
    const pairLine = loopPlan.pairKey ? [`{% set ${minijinjaIdent(param)} = [${loopPlan.pairKey}, ${minijinjaIdent(param)}] %}`] : []
    const rowLines = [...rowIndexLines, ...pairLine, ...preambleLines, rowPath.push, ...advance, bodyChildren, rowPath.pop]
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
   * Where a loop row reads its index: MiniJinja's own `loop.index0`, or, for a
   * `.filter().map()` row, a counter (`namespace(i=0)`) the guard advances once
   * per kept row, after the row has read its index.
   */
  private rowIndexSource(
    loop: IRLoop,
    filtered: boolean,
  ): { expr: string; counter: string | null; declare: string[]; advance: (needed: boolean) => string[] } {
    if (!filtered) return { expr: 'loop.index0', counter: null, declare: [], advance: () => [] }
    const counter = this.generatedName(`__bf_fi_${loop.markerId.replace(/\W/g, '_')}`)
    return {
      expr: `${counter}.i`,
      counter,
      declare: [`{% set ${counter} = namespace(i=0) %}`],
      advance: (needed) => (needed ? [`{% set ${counter}.i = ${counter}.i + 1 %}`] : []),
    }
  }

  /**
   * The statements that add a row's key to the row path of the components in
   * the row (spec/scope-ids.md "Positions"), as Hono's `rowKeyPlan` decides the
   * key: the row's key expression, else its index. Empty for a row with no
   * component call in it, which has nothing to pass the path to. Emitted as
   * `{% set %}`, so nothing is written.
   */
  private rowPathLines(
    loop: IRLoop,
    row: BindingScope,
    indexLocal: string | null,
    indexExpr: string,
  ): { push: string; pop: string; usesIndex: boolean } {
    if (!loop.children.some(containsComponentCall)) return { push: '', pop: '', usesIndex: false }
    let key: string
    let usesIndex = false
    if (loop.key && loop.key.trim()) {
      // Lowered in the row's own scope, as the child's `key` prop is: a callback
      // argument can shadow the name the key reads (`rows.map(props => <X key={props.id} />)`).
      key = this.renderInScope(row, () => this.convertExpressionToJinja(loop.key!))
    } else {
      // The `keys()` / `Object.keys()` / `Object.values()` shapes bind no index.
      const bindsIndex = !!loop.index && loop.iterationShape !== 'keys' && loop.objectIteration !== 'keys' && loop.objectIteration !== 'values'
      const bound = bindsIndex && (indexLocal === loop.index || loop.objectIteration === 'entries')
      key = bound ? minijinjaIdent(loop.index!) : indexExpr
      usesIndex = !bound
    }
    return {
      push: `{% set ${this.generatedName('__bf_row_in')} = bf.row_push(${key}) %}`,
      pop: `{% set ${this.generatedName('__bf_row_out')} = bf.row_pop() %}`,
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
    emitLiteral: (value, name) => `${minijinjaHashKey(name)}: '${escapeMinijinjaSingleQuoted(value.value)}'`,
    emitExpression: (value, name) => {
      if (value.parts) {
        return `${minijinjaHashKey(name)}: ${this.convertTemplateLiteralPartsToJinja(value.parts)}`
      }
      const init = inlineChildPropConst(value.parsed, this.computedConsts)
      if (init) return `${minijinjaHashKey(name)}: ${this.convertExpressionToJinja('', init, 'value')}`
      // Inline object-literal child prop (carousel's `opts={{ align: 'start' }}`):
      // lower to a Jinja dict so the child can serialize it (`data-opts`),
      // instead of refusing the bare object with BF101. (#1971) Read the
      // IR-carried structured `ParsedExpr` tree (#2018) instead of
      // re-parsing `value.expr`; the lowering returns null for any
      // non-object-literal shape, so the common non-object case falls
      // straight through to the bare-expression path below.
      if (value.parsed) {
        const dict = objectLiteralExprToJinjaDict(this.spreadCtx, value.parsed)
        if (dict !== null) return `${minijinjaHashKey(name)}: ${dict}`
      }
      return `${minijinjaHashKey(name)}: ${this.convertExpressionToJinja(value.expr)}`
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
      `${minijinjaHashKey(name)}: ${this.convertTemplateLiteralPartsToJinja(value.parts)}`,
    emitBooleanAttr: (_value, name) => `${minijinjaHashKey(name)}: true`,
    emitBooleanShorthand: (_value, name) => `${minijinjaHashKey(name)}: true`,
    // JSX children flow through the Jinja set-block capture below; they're
    // not part of the dict entry list.
    emitJsxChildren: () => '',
  }


  /**
   * Fold ordered prop segments into a single Jinja expression via nested
   * `dict(base, **top)` calls — matching the CPython Jinja2 adapter's
   * emitted syntax exactly (though minijinja itself tolerates more than
   * one `**` per call, this adapter emits the SAME single-`**`-per-call
   * nested form so the two engines stay syntax-identical): each
   * successive segment wraps the accumulator as the positional `base`
   * with the new segment `**`-unpacked on top, later argument wins on key
   * conflict — exactly like `{...a, ...b}`. A spread segment's expression
   * is wrapped `(EXPR or {})` before unpacking: minijinja's
   * `UndefinedBehavior::Chainable` lets a missing bag (e.g.
   * `children.props` when `children` was never passed) chain through
   * member access without raising, but `**`-unpacking an undefined/none
   * value still needs a concrete dict, so the `or {}` guard normalises it
   * first (verified against the real minijinja crate v2 `bf-render`
   * binary). Empty `'entries'` segments are dropped so a leading/trailing
   * spread doesn't drag in a needless `dict({}, **...)`. Returns `'{}'`
   * when every segment is empty (no props at all).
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

  /** How a prop that selects a function in some branch spells its tests and its other values. */
  private readonly markedValueSpelling = {
    test: (parsed: ParsedExpr) => this.convertConditionToJinja('', parsed),
    value: (parsed: ParsedExpr) => this.convertExpressionToJinja('', parsed),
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
    // The unit the call opens, read once where the call is written: a computed
    // key lives in a local, since the arguments can contain a loop that binds
    // the same name again.
    let opened: EnclosingUnit | null = null
    const openedUnit = (): EnclosingUnit | null => {
      if (!comp.opens || opened) return opened
      const mj = unitMj(comp.opens, (value) => this.attrValueMj(value))
      const local = mayBeUnnamed(comp.opens) ? this.generatedName(`__bf_unit_${this.unitLocalCounter++}`) : null
      if (local) captures.push(`{% set ${local} = ${mj} %}`)
      opened = { unit: comp.opens, mj: local ?? mj }
      return opened
    }
    const capture = (children: IRNode[], name: () => string) => {
      // The arguments render inside the unit the call opens.
      const unit = openedUnit()
      if (unit) this.enclosingUnits.unshift(unit)
      const body = this.renderChildren(children)
      if (unit) this.enclosingUnits.shift()
      const captured = name()
      captures.push(`{% set ${captured} %}${body}{% endset %}`)
      return captured
    }
    const plan = planComponentProps(markCallbackProps(comp, this.functionNames, (name) => this.scope.isBound(name)), {
      propsObjectName: this.propsObjectName,
      propsParams: this.propsParams,
      callerKeys: true,
    })
    const segments = spellComponentProps(plan, {
      entry: (entry) => {
        switch (entry.kind) {
          case 'value':
            return (
              callbackMarkEntry(entry.name, entry.value, this.functionNames, (name) => this.scope.isBound(name), this.markedValueSpelling) ??
              emitAttrValue(entry.value, this.componentPropEmitter, entry.name)
            )
          case 'named-slot':
            return `${minijinjaHashKey(entry.name)}: ${capture(entry.children, () => `bf_prop_${this.childrenCaptureCounter++}`)}`
          case 'props-param':
            return `${minijinjaHashKey(entry.name)}: ${minijinjaIdent(entry.name)}`
          case 'slot-id':
            // The slot is part of where the call sits (`placementEntries`).
            return ''
          case 'children':
            return `${minijinjaHashKey('children')}: ${capture(entry.children, () => `bf_children_${comp.slotId ?? 'c' + this.childrenCaptureCounter++}`)}`
        }
      },
      spread: (value) => this.convertExpressionToJinja(value.expr),
      // The fallback (no caller keys recorded) is JS `name in props` read
      // off the value: present unless `undefined` (the runtime's undefined,
      // or a never-seeded variable), so an explicit `null` counts as passed.
      presentParam: (name) => {
        const v = minijinjaIdent(name)
        return `({${minijinjaHashKey(name)}: ${v}} if bf.passed(${minijinjaHashKey(name)}, ${v} is defined) else {})`
      },
    })
    // Where the call sits is an argument of its own, next to the props: no
    // prop, spread or not, can override it or be taken for it.
    const placement = placementEntries(comp, { enclosing: this.enclosingUnits, opened: openedUnit() })
    const props = isEmptyComponentProps(segments) ? (placement.length > 0 ? '{}' : '') : this.combineComponentPropSegments(segments)
    const dict = [props, placement.length > 0 ? `{${placement.join(', ')}}` : ''].filter((a) => a !== '').map((a) => `, ${a}`).join('')
    // A server component's child call says so: a "use client" child then
    // renders as a hydration root of its own (#4100).
    const call = this.serverOnly ? 'render_from_server' : 'render_child'
    return `${captures.join('')}{{ bf.${call}('${tplName}'${dict}) | safe }}`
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
    return `{{ ${minijinjaIdent('children')} | safe }}`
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
    emitLiteral: (value, name) => `${name}="${escapeMinijinjaStaticText(escapeHtml(value.value))}"`,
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
          const cond = this.convertConditionToJinja('', m.testParsed)
          const val = this.convertExpressionToJinja('', m.consequentParsed)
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
        const entries = plan.params.map((p) => `${minijinjaHashKey(p)}: ${minijinjaIdent(p)}`)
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
        // Lower the `__html` expression and emit it through MiniJinja's `| safe`
        // filter, which suppresses autoescape for this one value. The runtime
        // evaluates the expression, so no template-metachar guard applies; the
        // element already carries its hydration slot marker. #2319.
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
   * returning a safe string so the custom minijinja formatter doesn't
   * re-escape it (#2261). Returns null when the shape is unsupported or any
   * value can't be lowered (caller falls through to BF101). (#1322)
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
    if (this.serverOnly) return `bf-s="{{ bf.scope_attr() }}" {{ bf.hydration_attrs(false) | safe }}`
    return `bf-s="{{ bf.scope_attr() }}" {{ bf.hydration_attrs() | safe }} {{ bf.props_attr() | safe }}`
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
        parts.push(`'${escapeMinijinjaSingleQuoted(part.value)}'`)
      } else if (part.type === 'expression') {
        parts.push(`bf.string(${this.convertExpressionToJinja(part.expr, this.splitLiteralValue(literalParts, part))})`)
      } else if (part.type === 'ternary') {
        const cond = this.convertConditionToJinja(part.condition)
        parts.push(
          `('${escapeMinijinjaSingleQuoted(part.whenTrue)}' if ${cond} else '${escapeMinijinjaSingleQuoted(part.whenFalse)}')`,
        )
      } else if (part.type === 'lookup') {
        // `${MAP[KEY]}` against a Record<T, string> literal — emit a
        // minijinja dict literal indexed by KEY, piped through the builtin
        // `default` filter for the "empty when no case matches" semantics
        // (mirrors the go-template adapter's fallback contract). This is a
        // minijinja divergence from the Jinja2 port: minijinja maps have no
        // `.get(key, default)` method (`unknown method: map has no method
        // named get`, verified) — Jinja2's dict `.get` doesn't exist here.
        // Instead, a missing-key index on a map returns `undefined` under
        // `UndefinedBehavior::Chainable`, and `| default('')` supplies the
        // fallback inline (verified: `{{ {'a':'x'}[k] | default('DD') }}` →
        // 'DD' on miss, 'x' on hit, incl. nested in call args/concat). See
        // README.md's divergence record.
        const keyExpr = this.convertExpressionToJinja(part.key)
        const entries = Object.entries(part.cases)
          .map(([k, v]) => `${minijinjaHashKey(k)}: '${escapeMinijinjaSingleQuoted(v)}'`)
          .join(', ')
        parts.push(`bf.string(({${entries}}[${keyExpr}] | default('')))`)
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

    // `pos` distinguishes a derived-seed RHS (an assignment, checked via
    // `isSupportedValue`) from every other, genuinely rendered call site —
    // the rendered gate would otherwise re-refuse a tree the seed plan
    // already classified `derived` at value position (#2696 review).
    // Registered call lowerings (#2057) — including the built-in `queryHref`
    // plugin — are consulted by this gate no matter where the call sits in
    // the tree (`JinjaTopLevelEmitter`'s `lowering` seam does the actual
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

  /**
   * Parse `cond ? value : undefined` (or `: null`), returning the
   * condition/consequent source spans, else `null`. Used for the
   * attribute-omission rule (#1897).
   */  /** Position-accurate loop-bound-name check — see `this.scope`'s docstring. */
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
    return `'${escapeMinijinjaSingleQuoted(lit.text)}'`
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
   * ENCLOSING loop binds never inlines, falling back to the bare `cfg.x`
   * member expression (which a minijinja `for` loop binds correctly at the
   * shadowed occurrence); a same-named const elsewhere, outside any loop
   * that shadows it, still inlines.
   */
  private _resolveStaticRecordLiteral(objectName: string, key: string): string | null {
    const hit = lookupStaticRecordLiteral(objectName, key, this.localConstants, name => this.scope.isBound(name))
    if (!hit) return null
    return hit.kind === 'number'
      ? hit.text
      : `'${escapeMinijinjaSingleQuoted(hit.text)}'`
  }

  private _resolveModuleStringConst(name: string): string | null {
    // A loop body may bind a `{% set %}` local that shadows a module const of
    // the same name; never inline inside one (conservative — drop to the
    // bare identifier).
    if (this.inLoop) return null
    const value = this.moduleStringConsts.get(name)
    if (value === undefined) return null
    return `'${escapeMinijinjaSingleQuoted(value)}'`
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

export const minijinjaAdapter = new MinijinjaAdapter()

/**
 * Static template text (an element's text run or a literal attribute value,
 * already HTML-escaped) with every brace that could open a MiniJinja tag
 * (`{{`, `{%`, `{#`, or a trailing `{` before the adapter's next tag)
 * printed through an output tag, so MiniJinja renders it as written.
 */
function escapeMinijinjaStaticText(s: string): string {
  return escapeBraceDelimiters(s, '{%#', "{{ '{' }}")
}
