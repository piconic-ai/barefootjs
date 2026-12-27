/**
 * BarefootJS Mojolicious EP Template Adapter
 *
 * Generates Mojolicious EP template files (.html.ep) from BarefootJS IR.
 */

import ts from 'typescript'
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
  LoopBindingPathSegment,
  IRScopeUnit,
  AdapterOutput,
  AdapterGenerateOptions,
} from '@barefootjs/jsx'
import {
  collectBooleanValueNames,
  withProvenStoredTypes,
  DslTemplateAdapter,
  type IRNodeEmitter,
  type EmitIRNode,
  type AttrValueEmitter,
  parseExpression,
  planTest,
  planTestOfSource,
  stringifyParsedExpr,
  planStyleObject,
  type ExpressionAttr,
  isSupported,
  isSupportedValue,
  providerObjectMembers,
  emitParsedExpr,
  emitParsedValue,
  emitIRNode,
  emitAttrValue,
  parseRecordIndexAccess,
  extractArrowBodyExpression,
  collectContextConsumers,
  type ContextConsumer,
  lookupStaticRecordLiteral,
  spellStaticConstMember,
  lookupLiteralConst,
  isLowerableLoopDestructure,
  unitOpenedByElement,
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
  rootPropReadName,
  isRootPropsObject,
  attrValueMayBeNullish,
  isAriaBooleanAttr,
  isBooleanResultExpr,
  hasClientInteractivity,
  containsComponentCall,
  lowerCallbackMethod,
  renderElementShell, rawTextPartList, rawTextChildError,
  renderFragmentScope,
  renderDangerousInnerHtml,
  type ElementShellSpelling,
  inlineChildPropConst,
  inlineComputedConstAttr,
  inlineComputedConsts,
} from '@barefootjs/jsx'
import type { BindingScope, ParsedExpr, PrimitivePlan } from '@barefootjs/jsx'
import {
  escapeLineStatementSigil,
  isBooleanResultParsed,
  collectBooleanCarrierNames,
  collectNumberValueNames,
  computeSsrSeedPlan,
  isNumberValuedExpr,
  isOpaqueLocalAccessorName,
  mayYieldBooleanCarrier,
  numberValuedSeedNames,
  stringifyBooleanBranches,
} from '@barefootjs/jsx'
import { BF_SLOT, BF_COND, escapeHtml } from '@barefootjs/shared'

import type { MojoRenderCtx } from './lib/types.ts'
import { MOJO_PRIMITIVE_EMIT_MAP } from './lib/constants.ts'
import { perlHashKey, perlIdentifierFromMarkerId, perlStringLiteral } from './lib/perl-naming.ts'
import { renderSortMethod, EVAL_SPELLING } from './expr/array-method.ts'
import { staticValueToPerl } from './lib/static-value.ts'
import { MojoFilterEmitter, MojoTopLevelEmitter, CALLBACK_LOWERING, NATIVE_SAFE, truthyTest, numberLiteral } from './expr/emitters.ts'
import type { MojoEmitContext, MojoSpreadContext, MojoMemoContext } from './emit-context.ts'
import {
  conditionalSpreadToPerl,
  objectLiteralExprToPerlHashref,
} from './spread/spread-codegen.ts'
import {
  generateContextConsumerSeed,
  generateDerivedMemoSeed,
} from './memo/seed.ts'
import { collectProviderDataNames, collectStringValueNames } from './props/prop-classes.ts'

export type { MojoAdapterOptions } from './lib/types.ts'
import type { MojoAdapterOptions } from './lib/types.ts'

/**
 * Build a Perl accessor expression for a `.map()` destructure binding's
 * structured `segments` path (#2087 Phase B), walking `field` (`->{key}`,
 * quoted with `perlHashKey`'s convention when `!isIdent`) / `index`
 * (`->[N]`) steps onto `base`. Never string-parses `LoopParamBinding.path` —
 * see the repo-wide rule against regex-parsing JS/TS-derived syntax.
 *
 * Used both for a fixed binding's FULL accessor (`base` = `$__bf_item`,
 * `segments` = the whole path) and a rest binding's PARENT-prefix accessor
 * (`segments` may be empty, at the loop root, in which case this returns
 * `base` unchanged) — see `LoopParamBinding.segments` jsdoc for which case
 * a binding is in.
 */
function perlSegmentAccessor(base: string, segments: readonly LoopBindingPathSegment[]): string {
  let expr = base
  for (const seg of segments) {
    expr = `bf->get(${expr}, ${seg.kind === 'field' ? perlStringLiteral(seg.key) : seg.index})`
  }
  return expr
}

/** How a lowered loop destructure binding reads off the row item. */
const DESTRUCTURE_SPELLING: DestructureSpelling = {
  accessor: perlSegmentAccessor,
  length: (parent) => `bf->length(${parent})`,
  slice: (parent, from) => `bf->slice(${parent}, ${from}, bf->undefined)`,
  omit: (parent, keys) => `bf->omit(${parent}, [${keys.map(perlStringLiteral).join(', ')}])`,
}

/** The wording of the loop refusals the plan decides (BF104 / BF101). */
const LOOP_REFUSALS: LoopRefusalSpelling = {
  destructureMessage: (param) =>
    `Loop callback uses a destructure pattern (\`${param}\`) that the Mojo adapter cannot lower — see the diagnostic detail for the specific shape.`,
  destructureSuggestion:
    `Options:\n` +
    `  1. If this is an object-rest binding (\`{ ...rest }\`), only reading \`rest.field\` or spreading \`{...rest}\` onto an intrinsic element lowers — other uses (passing \`rest\` to a function, rendering it as text) need the client runtime.\n` +
    `  2. If this is chained \`.filter().map(({ ... }) => ...)\`, hoist the destructure into a variable inside the callback body instead.\n` +
    `  3. Mark the loop position as @client-only so the destructure runs in JS on the client.\n` +
    `  4. Move the loop into a primitive that the adapter registers explicitly.`,
  unresolvableConst: 'Mojo',
}

/**
 * `stringifyBooleanBranches` for an attribute value, keeping a `??` whose
 * boolean left operand the rewrite folds away (`(a > b) ?? 'x'` is `a > b`):
 * this target spells every `??` through its `keep_nonnil` box
 * (`NATIVE_SAFE.nullish` claims no proof, #3848 U5), so the node stays for
 * the emitter to box as the plan names, its left operand printed as JS does.
 * The output is the same; the plan and the template agree.
 */
/** Whether the emitted Perl `text` reads the variable `$name`. */
function readsPerlVar(text: string, name: string): boolean {
  return text.split(`$${name}`).slice(1).some(rest => !/^\w/.test(rest))
}

/** `body` without the nested loops that declare their own `$name`. */
function withoutRebindingLoops(body: string, name: string): string {
  let out = ''
  let from = 0
  // A scan, not a backtracking regex: the body is as long as the source makes it.
  for (let at = body.indexOf('comment("loop:'); at >= 0; at = body.indexOf('comment("loop:', from)) {
    const idStart = at + 'comment("loop:'.length
    const close = `comment("/loop:${body.slice(idStart, body.indexOf('"', idStart))}")`
    const end = body.indexOf(close, idStart)
    if (end < 0) break
    const loop = body.slice(at, end + close.length)
    const rebinds = loop.includes(`my $${name} `) || loop.includes(`my $${name};`)
    out += body.slice(from, at) + (rebinds ? '' : loop)
    from = end + close.length
  }
  return out + body.slice(from)
}

/**
 * Declares the second param of an `Object.keys()` row, so an outer variable of
 * that name is never read in its place. The loop binds no position: a row
 * that renders it, directly or through a preamble local, dies, and one that
 * only copies it (for a handler) gets an undefined value.
 */
function declareKeysPosition(loop: IRLoop, preamble: readonly string[], body: string): string[] {
  const name = loop.index
  // `$_` is Perl's topic variable, which `my` cannot redeclare.
  if (loop.objectIteration !== 'keys' || !name || name === '_') return []
  const derived = [name]
  for (const [i, line] of preamble.entries()) {
    const value = line.slice(line.indexOf('=') + 1)
    const local = loop.preamble?.declarations?.[i]?.name
    if (local && derived.some(from => readsPerlVar(value, from))) derived.push(local)
  }
  const rendered = withoutRebindingLoops(body, name)
  if (!derived.some(from => readsPerlVar(rendered, from))) return [`% my $${name};`]
  return [`% my $${name} = die "the position of an Object.keys row is not available\\n";`]
}

function stringifyBranchesKeepingNullish(expr: ParsedExpr): ParsedExpr {
  const rewritten = stringifyBooleanBranches(expr)
  if (expr.kind !== 'logical' || expr.op !== '??') return rewritten
  if (rewritten.kind === 'logical' && rewritten.op === '??') return rewritten
  return { ...expr, left: rewritten, right: stringifyBooleanBranches(expr.right) }
}

/**
 * Every identifier the component's IR spells (bindings, props, member names,
 * expression text): the names a generated local must not take (`generatedName`).
 */
function identifiersOf(value: unknown, into: Set<string> = new Set(), seen: WeakSet<object> = new WeakSet()): Set<string> {
  if (typeof value === 'string') {
    for (const match of value.matchAll(/[A-Za-z_$][\w$]*/g)) into.add(match[0])
  } else if (value !== null && typeof value === 'object' && !seen.has(value)) {
    seen.add(value)
    for (const entry of Object.values(value)) identifiersOf(entry, into, seen)
  }
  return into
}

/**
 * Whether the unit an element opens can come out unnamed: a permanent key that
 * is computed (or empty) names none when it evaluates to empty, and the node
 * is then ordinary content for the units around it.
 */
function mayBeUnnamed(unit: IRScopeUnit): boolean {
  return unit.kind === 'permanent' && (unit.key.kind !== 'literal' || unit.key.value === '')
}

/**
 * The `MojoAdapter` template adapter. Pass an instance as the `adapter` option of `@barefootjs/vite`.
 *
 * @since 0.1.0
 * @stability alpha
 */
export class MojoAdapter extends DslTemplateAdapter implements IRNodeEmitter<MojoRenderCtx> {
  name = 'mojolicious'
  extension = '.html.ep'
  templatesPerComponent = true
  /** A no-directive component is server output only; its client children are their own roots (#4100). */
  override serverComponentsStayOnServer = true
  /** Perl's `strict` rejects a template that names an undeclared variable anywhere. */
  protected override unboundReadFails = true

  /**
   * Identifier-path callees the Mojo runtime can render in template
   * scope. The relocate pass consults this map to mark matching
   * calls as template-safe so the surrounding expression stays
   * inlinable; the SSR template emitter substitutes the JS call
   * with the registered Perl helper invocation.
   *
   * The per-callee arity is read directly off `MOJO_TEMPLATE_PRIMITIVES`
   * at substitution time, so this exposed shape stays as the
   * `TemplateAdapter` interface expects (`emit`-only) without
   * carrying a parallel arity map.
   */
  templatePrimitives: TemplatePrimitiveRegistry = MOJO_PRIMITIVE_EMIT_MAP

  private options: Required<MojoAdapterOptions>
  /**
   * (#1971) Names that resolve to a real SSR template var — prop param, signal
   * getter, or memo. A `<Ctx.Provider value>` member referencing a name NOT in
   * this set is a client-only function (a local handler const like `scrollPrev`
   * or a signal setter like `setCanScrollPrev`) with no SSR value: it would
   * emit an undeclared `$var`, so it's lowered to `undef` instead.
   */
  private providerDataNames: Set<string> = new Set()
  private booleanValueNames: { names: Set<string>; props: Set<string> } = { names: new Set(), props: new Set() }
  private numberValueNames: { names: Set<string>; props: Set<string> } = { names: new Set(), props: new Set() }
  /** Signals and memos whose in-template seed is a JS number (`numberValuedSeedNames`). */
  private numberSeedNames: Set<string> = new Set()
  /** Names that may hold a decoded JSON boolean (`collectBooleanCarrierNames`). */
  private booleanCarrierNames: { names: Set<string>; props: Set<string> } = { names: new Set(), props: new Set() }

  constructor(options: MojoAdapterOptions = {}) {
    super()
    this.options = {
      clientJsBasePath: options.clientJsBasePath ?? '/static/components/',
      barefootJsPath: options.barefootJsPath ?? '/static/components/barefoot.js',
    }
  }

  protected readonly loopChildDiagnosticName = 'Mojo'

  /**
   * Names (signal getters + props) whose value is a string, so `===`/`!==`
   * against them lowers to Perl `eq`/`ne` rather than numeric `==`/`!=`.
   * Perl's numeric `==` coerces non-numeric strings to 0, making `"b" == "a"`
   * true — selecting the string operator from the operand's type avoids that.
   */
  protected stringValueNamesFor(ir: ComponentIR): Set<string> {
    return collectStringValueNames(ir)
  }

  protected override resetAdapterState(ir: ComponentIR): void {
    this.providerDataNames = collectProviderDataNames(ir)
    // A signal or memo is a boolean name by the type a read of it proves, not
    // by its initializer's last operand (`createSignal(props.x ?? false)`, #3789).
    this.booleanValueNames = collectBooleanValueNames(withProvenStoredTypes(ir.metadata))
    this.numberValueNames = collectNumberValueNames(ir)
    this.booleanCarrierNames = collectBooleanCarrierNames(ir.metadata)
    this.numberSeedNames = numberValuedSeedNames(
      ir.metadata.ssrSeedPlan ?? computeSsrSeedPlan(ir.metadata),
      (n, c, path) => this._isStringValueName(n, c, path),
      (n, c) => this._isNumberValueName(n, c),
    )
  }

  protected contextConsumerSeed(ir: ComponentIR): string {
    return generateContextConsumerSeed(ir)
  }

  /** The units the elements and calls around the node being rendered open, outermost first (`renderElement`, `renderComponent`). */
  private unitChain: Array<{ unit: IRScopeUnit; expr: string }> = []
  /** Names the locals that hold the units of elements with a computed key (`renderElement`). */
  private unitLocalCounter = 0
  /** The identifiers the component spells, which a generated local avoids (`generatedName`). */
  private sourceNames = new Set<string>()
  /** Whether the component's rendered roots differ in the unit they open (`IRScopeUnits.rootVaries`): each root element then names its own. */
  private rootVaries = false
  private scopeUnitName = ''
  /** Set by `renderElement` for the root element whose marker is being written, taken by `renderScopeMarker`. */
  private rootElementUnit: { unit: IRScopeUnit | undefined } | null = null

  override generate(ir: ComponentIR, options?: AdapterGenerateOptions): AdapterOutput {
    this.unitChain = []
    this.unitLocalCounter = 0
    this.sourceNames = identifiersOf(ir)
    this.rootElementUnit = null
    this.rootVaries = ir.metadata.scopeUnits?.rootVaries === true
    this.scopeUnitName = ir.metadata.componentName
    return super.generate(ir, options)
  }

  protected derivedMemoSeed(ir: ComponentIR): string {
    // The scope entry follows the seeds, so the key of a root that opens a
    // permanent unit (`data-bf-permanent={key()}`) reads a seeded value.
    const entry = this.rootVaries ? '' : `% ${this.scopeEntry(ir.metadata.scopeUnits?.root)};\n`
    return `${generateDerivedMemoSeed(this.memoCtx, ir, this.serverValueSettlements)}${entry}`
  }

  /**
   * The statement a template starts its body with: it settles the instance's
   * scope id from where it renders (`client_root` / `server_root` in
   * `BarefootJS.pm`; spec/scope-ids.md). Both return '', so nothing is
   * written. `own` is the unit the root element opens
   * (`IRMetadata.scopeUnits.root`). A component whose roots disagree
   * (`rootVaries`) has no such unit up front: each root element names its own
   * where it is written (`renderScopeMarker`), so the branch that renders
   * decides.
   */
  private scopeEntry(own: IRScopeUnit | undefined): string {
    // A branch that opens a unit of a component whose branches differ also
    // reserves the id of the unit the component renders in (`rootVaries`).
    const unit = own ? `, ${this.unitExpr(own)}${this.rootVaries ? ', 1' : ''}` : ''
    const method = this.serverOnly ? 'server_root' : 'client_root'
    return `bf->${method}(${perlStringLiteral(this.scopeUnitName)}${unit})`
  }

  /**
   * The name of a local the template generates: `base`, moved off every
   * identifier the component spells, so a binding of the source (a loop
   * parameter named `_bf_u0`) is never shadowed or declared twice. A pure
   * function of `base`, so each place that names a local agrees.
   */
  private generatedName(base: string): string {
    let name = base
    while (this.sourceNames.has(name)) name += '_'
    return name
  }

  /**
   * The runtime value of a unit a node opens (`region_unit` /
   * `permanent_unit`). A key computed at render is evaluated here, where the
   * node is written, and falls back to the node's `id` the way the router
   * reads it; the runtime returns no unit when both come out empty.
   */
  private unitExpr(unit: IRScopeUnit): string {
    if (unit.kind === 'region') return `bf->region_unit(${perlStringLiteral(unit.id)})`
    const { key } = unit
    if (key.kind === 'literal') return `bf->permanent_unit(${perlStringLiteral(key.value)})`
    const fallback = key.fallback ? `, ${this.unitKeyExpr(key.fallback)}` : ''
    return `bf->permanent_unit(${this.unitKeyExpr(key.value)}${fallback})`
  }

  /** An attribute value as a bare Perl expression (the value half of a props-hash entry). */
  private unitKeyExpr(value: AttrValue): string {
    const entry = emitAttrValue(value, this.componentPropEmitter, '_')
    const prefix = `${perlHashKey('_')} => `
    return entry.startsWith(prefix) ? entry.slice(prefix.length) : 'undef'
  }

  /**
   * Resolve an identifier to its inlined Perl single-quoted string literal
   * when it names a module pure-string const, else `null` (the caller then
   * falls back to its normal `$name` stash lowering). Returns the Perl
   * literal form `'<escaped>'` ready to drop into an expression.
   */
  /**
   * Resolve `IDENT.key` over a module object-literal const to its Perl
   * literal (`variantClasses.ghost` in a class template literal —
   * #1897). Same compile-time inlining family as
   * `resolveModuleStringConst`; returns `null` for any non-static shape.
   */
  /**
   * Whether `expr` is a bare reference to a boolean-TYPED prop
   * (`props.isActive` / destructured `isActive`) — used to route the
   * binding through `bool_str` even though the expression itself is
   * structurally opaque (#1897).
   */  /**
   * Parse `cond ? value : undefined` (or `: null`), returning the
   * condition/consequent source spans, else `null`. Used for the
   * attribute-omission rule (#1897); mirrors the Xslate adapter.
   */  /**
   * Inline a const (any scope) whose initializer is a pure numeric or
   * quoted string literal (`const totalPages = 5`, #1897 pagination) —
   * function-scope consts never reach the per-render stash, so a bare
   * `$totalPages` faults under strict mode.
   *
   * The threaded scope's shadow guard also covers the #2221 hazard (a loop
   * callback's own param shadowing this outer const's name): `this.scope`
   * is position-accurate (#2482 Stage 2) — pushed/popped by reference as
   * `renderLoop` descends/ascends into each loop body — so it's already
   * scope-precise for this call site; no separate coarse whole-component
   * field is needed here.
   */
  private resolveLiteralConst(name: string): string | null {
    const lit = lookupLiteralConst(name, this.localConstants, n => this.scope.isBound(n))
    if (lit === null) return null
    if (lit.kind === 'number') return numberLiteral(lit.value, null)
    // A JS boolean value, held as a JSON boolean (#3824 step 5).
    if (lit.kind === 'boolean') return lit.text === 'true' ? 'bf->boolean(1)' : 'bf->boolean(0)'
    if (lit.kind === 'null') return 'undef'
    return perlStringLiteral(lit.text)
  }

  private resolveStaticRecordLiteral(objectName: string, key: string): string | null {
    const hit = lookupStaticRecordLiteral(objectName, key, this.localConstants, name => this.scope.isBound(name))
    if (!hit) return null
    return hit.kind === 'number'
      ? hit.text
      : perlStringLiteral(hit.text)
  }

  private resolveModuleStringConst(name: string): string | null {
    // A loop body introduces `my $<param>` / `my $<index>` bindings that
    // shadow a module const of the same name — never inline inside one.
    if (this.scope.isBound(name)) return null
    const value = this.moduleStringConsts.get(name)
    if (value === undefined) return null
    return perlStringLiteral(value)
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
      // is useless. `% ...;` is a no-output EP statement line, same as
      // `register_script` below — `register_preload`'s return value is
      // never printed.
      const lines = (preloadAssets ?? []).map((url) => `% bf->register_preload('${url}');`)
      lines.push(...scriptAssets.map((url) => `% bf->register_script('${url}');`))
      lines.push('')
      return lines.join('\n')
    }

    const hasInteractivity = hasClientInteractivity(ir)
    if (!hasInteractivity) return ''

    const name = scriptBaseName ?? ir.metadata.componentName
    const runtimePath = this.options.barefootJsPath
    const clientJsPath = `${this.options.clientJsBasePath}${name}.client.js`

    const lines: string[] = []
    lines.push(`% bf->register_script('${runtimePath}');`)
    lines.push(`% bf->register_script('${clientJsPath}');`)
    lines.push('')
    return lines.join('\n')
  }

  // ===========================================================================
  // Node Rendering
  // ===========================================================================

  /**
   * Public entry point for node rendering. Delegates to the shared
   * `IRNodeEmitter` dispatcher (#1290 step 1); per-kind logic lives in
   * the `IRNodeEmitter` methods below.
   */
  renderNode(node: IRNode): string {
    return emitIRNode<MojoRenderCtx>(node, this, {} as MojoRenderCtx)
  }

  // ===========================================================================
  // IRNodeEmitter implementation (Mojo / Perl)
  // ===========================================================================

  emitElement(node: IRElement, _ctx: MojoRenderCtx, _emit: EmitIRNode<MojoRenderCtx>): string {
    return this.renderElement(node)
  }

  emitText(node: IRText): string {
    // IRText carries the entity-DECODED value (Phase 1 decodes JSX
    // character references); re-escape for direct HTML emission. A
    // line-leading `%` would be read as a line statement (#3311).
    if (node.rawText) throw rawTextChildError()
    return escapeLineStatementSigil(escapeHtml(node.value), '%', "<%= '%' %>")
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
    const value = rawTextPartList(parts, perlStringLiteral, expr => this.renderExpression(expr, true) || perlStringLiteral(''))
    return `<%== bf->raw_text("${tag}", ${value}) %>`
  }

  emitExpression(node: IRExpression): string {
    return this.renderExpression(node)
  }

  emitConditional(node: IRConditional, _ctx: MojoRenderCtx, _emit: EmitIRNode<MojoRenderCtx>): string {
    return this.renderConditional(node)
  }

  emitLoop(node: IRLoop, _ctx: MojoRenderCtx, _emit: EmitIRNode<MojoRenderCtx>): string {
    return this.renderLoop(node)
  }

  emitComponent(node: IRComponent, _ctx: MojoRenderCtx, _emit: EmitIRNode<MojoRenderCtx>): string {
    const rendered = this.renderComponent(node)
    // #3141: see `wrapComponentRootScopeComment`'s docstring.
    return node.needsScopeComment ? this.wrapComponentRootScopeComment(rendered) : rendered
  }

  emitFragment(node: IRFragment, _ctx: MojoRenderCtx, _emit: EmitIRNode<MojoRenderCtx>): string {
    return renderFragmentScope(node, children => this.renderChildren(children), rendered => this.wrapComponentRootScopeComment(rendered))
  }

  emitSlot(node: IRSlot): string {
    return this.renderSlot(node)
  }

  emitIfStatement(node: IRIfStatement, _ctx: MojoRenderCtx, _emit: EmitIRNode<MojoRenderCtx>): string {
    return this.renderIfStatement(node)
  }

  emitProvider(node: IRProvider, _ctx: MojoRenderCtx, _emit: EmitIRNode<MojoRenderCtx>): string {
    // SSR context propagation (#1297): push the provider value onto the
    // shared controller-stash context stack, render the children (descendant
    // `useContext` consumers read it via `bf->use_context`), then pop. The
    // push/pop bracket the children in the same render so the value scopes
    // exactly to the subtree — mirroring the client `provideContext`.
    const value = this.providerValuePerl(node.valueProp, node.callbackKeys)
    const children = this.renderChildren(node.children)
    const name = node.contextName
    return (
      `<% bf->provide_context('${name}', ${value}); %>` +
      children +
      `<% bf->revoke_context('${name}'); %>`
    )
  }

  /** Lower a `<Ctx.Provider value>` value prop to a Perl expression. */
  private providerValuePerl(valueProp: IRProvider['valueProp'], callbackKeys?: readonly string[]): string {
    const v = valueProp.value
    if (v.kind === 'literal') {
      return typeof v.value === 'string'
        ? perlStringLiteral(v.value)
        : String(v.value)
    }
    if (v.kind === 'expression') {
      const hashref = this.providerObjectLiteralPerl(v, callbackKeys)
      if (hashref !== null) return hashref
      return this.convertExpressionToPerl(v.expr)
    }
    if (v.kind === 'template') return this.convertTemplateLiteralPartsToPerl(v.parts)
    // Out-of-shape value (spread / jsx-children) — render as undef rather
    // than emit invalid Perl; the consumer falls back to its default.
    return 'undef'
  }

  /**
   * Lower an object-literal provider value (`value={{ open: () => props.open
   * ?? false, onOpenChange: … }}`) to a Perl hashref (#1897). The SSR
   * lowering is a per-member snapshot of what a consumer would READ during
   * the same render:
   *
   * - zero-param expression-body arrows are getters — lower the body (the
   *   value is fixed for the render, so the call-time indirection drops out)
   * - Callback members are client-only
   *   behavior SSR never invokes — lower to `undef`
   * - anything else lowers through the normal expression pipeline (so an
   *   unsupported getter body still refuses loudly with BF101)
   *
   * Keys keep their JS names verbatim so a consumer-side `ctx.open` access
   * maps onto the same key. Returns `null` when the expression is not a
   * plain object literal (spread / computed key) — the caller falls back to
   * the whole-expression path, which refuses those shapes with BF101.
   */
  private providerObjectLiteralPerl(value: ExpressionAttr, callbackKeys?: readonly string[]): string | null {
    const members = providerObjectMembers(value, callbackKeys)
    if (members === null) return null
    const entries = members.map(m => {
      // String-literal JS keys can carry `'` / `\` — escape for the
      // single-quoted Perl key string.
      const key = perlStringLiteral(m.name)
      if (m.kind === 'function') return `${key} => undef`
      const src = m.kind === 'getter' ? m.body : m.expr
      const object = m.parsedValue?.kind === 'object-literal'
        ? objectLiteralExprToPerlHashref(this.spreadCtx, m.parsedValue)
        : null
      // (#1971) A member whose value is a bare identifier that doesn't resolve
      // to a prop/signal/memo is a client-only function reference (a local
      // handler const like `scrollPrev`, or a signal setter like
      // `setCanScrollPrev`) — no SSR value, and emitting `$scrollPrev` would
      // trip Perl strict mode on an undeclared var. Lower to undef.
      if ((!m.parsedValue || m.parsedValue.kind === 'identifier') && this.isClientOnlyContextIdentifier(src)) return `${key} => undef`
      return `${key} => ${object ?? this.convertExpressionToPerl(src)}`
    })
    return `{ ${entries.join(', ')} }`
  }

  /**
   * (#1971) True when `src` is a bare identifier that doesn't resolve to a
   * prop/signal/memo or an SSR-inlinable module string const — i.e. a
   * client-only function reference in a context value (a local handler const
   * like `scrollPrev`, or a signal setter like `setCanScrollPrev`). See
   * `providerDataNames`. Module-scope string consts (`carouselClasses`) ARE
   * SSR-resolvable via `moduleStringConsts`, so they're excluded here.
   */
  private isClientOnlyContextIdentifier(src: string): boolean {
    const t = src.trim()
    if (!/^[A-Za-z_$][\w$]*$/.test(t)) return false
    return !this.providerDataNames.has(t) && !this.moduleStringConsts.has(t)
  }

  emitAsync(node: IRAsync, _ctx: MojoRenderCtx, _emit: EmitIRNode<MojoRenderCtx>): string {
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
    // A computed key is read once, where the element opens, into a local: a
    // loop below the element can bind the same name again, and the calls
    // inside it must read the unit this element named (`unitChain`).
    const expr = unit ? this.unitExpr(unit) : ''
    const local = unit && mayBeUnnamed(unit) ? `$${this.generatedName(`_bf_u${this.unitLocalCounter++}`)}` : null
    if (unit) this.unitChain.push({ unit, expr: local ?? expr })
    try {
      const rendered = renderElementShell(element, this.elementShell)
      return local ? `<% my ${local} = ${expr}; %>${rendered}` : rendered
    } finally {
      this.rootElementUnit = pending
      if (unit) this.unitChain.pop()
    }
  }

  /**
   * Route an `ssrPortalOwnerScope`-flagged element's ALREADY-RENDERED
   * markup (the `bf-po` attribute already stamped on its own tag) into
   * `bf->register_portal_element` instead of leaving it at its source
   * position (#3119).
   *
   * Reuses Mojo's own `begin %>…<% end` block-capture — the SAME mechanism
   * `renderComponent` already uses to forward JSX children (see this
   * file's "Content capture" notes near the children-capture call sites):
   * the element renders inline as normal Mojo (its own `<%= %>`/`<%== %>`
   * interpolations evaluate exactly as they would anywhere else), the
   * `begin`/`end` block captures the nested render into a CODE ref, and
   * calling that ref (`->()`) immediately materializes it to a
   * Mojo::ByteStream — mirrors `BarefootJS::Backend::Mojo#materialize`'s
   * own `ref($value) eq 'CODE' ? $value->() : $value` call. A separate
   * pure-statement `<% ... %>` tag (never `<%=`/`<%==`, so nothing prints
   * at the source position) hands that stream to the portal collector.
   */
  private wrapSsrPortalElement(rendered: string): string {
    const varName = `$bf_po_${this.childrenCaptureCounter++}`
    return `<% my ${varName} = begin %>${rendered}<% end %><% bf->register_portal_element(${varName}->()); %>`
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
        return `<%== bf->text_start("${expr.slotId}") %><%== bf->text_end %>`
      }
      return ''
    }

    // Thread the IR-carried `.parsed` tree through (mirrors go-template's
    // `convertExpressionToGo(expr.expr, classify, expr.parsed)`) so a
    // resolved bare-identifier `.map`/`.filter`/… callback
    // (`resolveCallbackMethodFunctionReferences`, #2206) isn't lost to a
    // fresh, unresolved re-parse of the raw string.
    // A boolean text child renders nothing (#3824 step 5, `planTextDisplay`);
    // one that may be a boolean is displayed through `bf->display`, after
    // every boolean its value can be is materialized as a JSON boolean.
    // An array renders its items one after another (`bf->child_text`), its
    // booleans materialized too. A number `jsStringOutput` does not know of (a
    // member of an object-typed prop) prints through `bf->child_text` as well.
    const { display, mayBeNumber, parsed } = this.textChildPlan(expr.parsed ?? parseExpression(expr.expr.trim()))
    const materialize = display === 'display' || display === 'items'
    const converted = this.convertExpressionToPerl(expr.expr, display === 'items' ? parsed : expr.parsed, 'rendered', materialize)
    if (display === 'empty') return expr.slotId ? `<%== bf->text_start("${expr.slotId}") %><%== bf->text_end %>` : ''
    const perlExpr = display === 'items' || (mayBeNumber && !this.printsAsJsString(parsed))
      ? `bf->child_text(${converted}${rawTextPart ? ', 1' : ''})`
      : this.jsStringOutput(parsed, display === 'display' ? `bf->display(${converted})` : converted)
    if (rawTextPart) return perlExpr

    if (expr.slotId) {
      return `<%== bf->text_start("${expr.slotId}") %><%= ${perlExpr} %><%== bf->text_end %>`
    }

    return `<%= ${perlExpr} %>`
  }

  // ===========================================================================
  // Conditional Rendering
  // ===========================================================================

  renderConditional(cond: IRConditional): string {
    if (cond.clientOnly && cond.slotId) {
      return `<%== bf->comment("cond-start:${cond.slotId}") %><%== bf->comment("cond-end:${cond.slotId}") %>`
    }

    // #3166: thread `cond.parsedCondition` through — a recognised
    // `<action>.isPending()` / `.error()` read has already been substituted
    // with its seed literal there; re-parsing `cond.condition` fresh here
    // would lose that and fall into the generic member-access lowering
    // (`$fetchPosts->{error}`, a hard "Global symbol requires explicit
    // package name" error under `use strict` — `$fetchPosts` is never
    // declared server-side).
    const condition = this.perlTest(cond.condition, this.convertExpressionToPerl(cond.condition, cond.parsedCondition), cond.parsedCondition)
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

    // Each newline that ends a TEXT line before a `%` line statement is
    // escaped with a trailing backslash, which Mojo::Template drops together
    // with the newline. Unescaped, it rendered as whitespace between the
    // conditional and adjacent text (`x: off` for `x:{c ? 'on' : 'off'}`,
    // #3321). A `%` line consumes its own newline, so the newline after one
    // needs no escape.
    let result: string
    if (useCommentMarkers) {
      // Fragment branches: use comment markers
      const inner = whenFalse
        ? `\\\n% if (${condition}) {\n${whenTrue}\\\n% } else {\n${whenFalse}\\\n% }\n`
        : `\\\n% if (${condition}) {\n${whenTrue}\\\n% }\n`
      result = `<%== bf->comment("cond-start:${cond.slotId}") %>${inner}<%== bf->comment("cond-end:${cond.slotId}") %>`
    } else if (markedFalse) {
      result = `\\\n% if (${condition}) {\n${markedTrue}\\\n% } else {\n${markedFalse}\\\n% }\n`
    } else if (cond.slotId) {
      // Conditional with no else: wrap with comment markers for client hydration
      result = `<%== bf->comment("cond-start:${cond.slotId}") %>\\\n% if (${condition}) {\n${whenTrue}\\\n% }\n<%== bf->comment("cond-end:${cond.slotId}") %>`
    } else {
      result = `\\\n% if (${condition}) {\n${whenTrue}\\\n% }\n`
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
    return `<%== bf->comment("cond-start:${condId}") %>${content}<%== bf->comment("cond-end:${condId}") %>`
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
      return `<%== bf->comment("loop:${loop.markerId}") %><%== bf->comment("/loop:${loop.markerId}") %>`
    }

    // A `.map()` destructure loop param (`([k, v]) => ...` / `({ id, user: {
    // name } }) => ...` / `({ id, ...rest }) => ...`) lowers to a Perl `my`
    // local per binding, walking each binding's structured `segments` path
    // (#2087 Phase B) into a native `->{key}` / `->[N]` accessor off the
    // per-item var — so the body's `$id` / `$name` / `$rest->{flag}` /
    // `{...rest}` all resolve natively, at any nesting depth.
    //
    // Check the IR's structured `paramBindings` field rather than
    // string-matching `loop.param`: Phase 1 populates `paramBindings`
    // iff the param is a destructure pattern (array or object); a
    // simple identifier leaves it `undefined`. The structured check is
    // robust to whitespace / formatting variants in the source.
    //
    // `isLowerableLoopDestructure` (#2087) still refuses: an object-rest
    // binding used any way other than member access (`rest.flag`) or a
    // `{...rest}` spread onto an intrinsic element (that needs the actual
    // residual *object*, which isn't always safe to materialize — see the
    // gate's own jsdoc for the full list); a `.filter().map(destructure)`
    // chain (the filter-param rewrite is out of scope here); and a
    // computed property key (`{ [k]: v }`, refused earlier as BF025).
    const loopPlan = this.loopPlanFor(loop, {
      resolveLiteralConst: (name) => this.resolveLiteralConst(name),
      callbackLowering: CALLBACK_LOWERING,
      spellStatic: staticValueToPerl,
    })
    loop = loopPlan.loop
    this.recordLoopPlanRefusals(loop, loopPlan, LOOP_REFUSALS)

    // A `.map()` loop whose array is a bare identifier bound to a local
    // const (module- or function-scope, #2946) with a non-statically-
    // evaluable initializer that reads props/signals/a function call (e.g.
    // `const entries = Object.entries(props.x ?? {}).filter(...)`) can't
    // render correctly. Locals get no per-render stash slot — this
    // adapter's only "elsewhere" for a local const is inlining its value at
    // the use site (`resolveLiteralConst`'s numeric/single-quoted-string fast
    // path, or a static-record-literal lookup), never binding one as a `my`
    // template local. Left unchecked, `% for my $_i (0..$#{$entries}) {`
    // over an undeclared `$entries` faults under `use strict` at request
    // time instead of failing loudly at build time. Pre-existing, general
    // limitation, orthogonal to #2087's destructure-binding work — newly
    // reachable in this adapter's test corpus only because the widened
    // destructure gate (#2087 Phase A/B) no longer refuses this fixture's
    // `([emoji, users]) => ...` param first.
    // #2208/#2946: a loop source that is a fully-static array literal —
    // either inline (`[{ label: 'Alpha' }, ...].map(...)`) or a bare
    // identifier bound to a local const (module- or function-scope) whose
    // initializer has no prop/signal/function-call dependency — inlines as
    // a native Perl arrayref/hashref literal below. A runtime-computed
    // local (#2069, e.g. `Object.entries(props.tags).filter(...)`) still
    // refuses below, whichever scope it's declared in. `isNameShadowed`
    // guards a DIFFERENT, enclosing loop's own callback param shadowing
    // this identifier (fable review) — reuses the same threaded,
    // position-accurate `this.scope` `resolveModuleStringConst` already
    // consults for this hazard class (#1749/#2482 Stage 2).
    const staticArray = loopPlan.staticSource

    const rawArray = staticArray ?? this.convertExpressionToPerl(loop.array)
    // Apply sort if present (#1448 Tier B): wrap the loop array in the
    // shared sort helper. The same shared chain (`lowerCallbackMethod`) and
    // `renderSortMethod` feed both this loop-chain hoist and the emitter's
    // `callbackMethod` sort arm, so a regression in either path surfaces
    // with the identical emit shape.
    //
    // Sort hoist: the loop bound (`0..$#{…}`) and the per-item
    // lookup (`…->[$_i]`) both reference the same array — if the
    // expression is a method call like `bf->sort(...)`, naive
    // splicing would call the helper twice per render. Bind the
    // sorted result to a `my` local so the helper runs once.
    let sortedHoist: string | null = null
    let array = rawArray
    if (loop.sortComparator) {
      sortedHoist = `bf_iter_${perlIdentifierFromMarkerId(loop.markerId)}`
      array = `$${sortedHoist}`
    }
    const param = loop.param
    // The row window (#3473): the row's scope around the preamble locals'
    // initializers, the children and the whole-item-conditional key anchor
    // (#1665). Per-row preamble locals (#2447) are emitted INSIDE the filter
    // guard below, matching JS evaluation order: a `.filter(p).map(cb)` chain
    // never runs `cb`'s body for a filtered-out item. The props the row's
    // bindings newly shadow are aliased in a block around the loop so an
    // explicit `props.X` inside still reads the root value (#3314); the block
    // keeps a sibling loop's alias from redeclaring it.
    // `bf->escape_comment_key` (#2795 follow-up) both stringifies the key
    // and neutralizes `-` so it can't spell `-->` and close the comment
    // early — see its doc in `BarefootJS.pm`.
    const { row, rootAliases, preamble: preambleLines, body: children } = this.renderLoopRow(loop, {
      preamble: (d) => `% my $${d.name} = ${this.convertExpressionToPerl(d.raw, d.valueParsed, 'rendered', true)};`,
      keyAnchor: (key) => `<%== bf->comment("loop-i:" . bf->escape_comment_key(${this.convertExpressionToPerl(key)})) %>`,
    })

    // A name the filter predicate captures from an enclosing row that this
    // loop's own row binds again would read the row's item inside the loop;
    // keep the enclosing value under a loop-scoped alias (#3402).
    const captureAliases = loopPlan.captureAliases
    const lines: string[] = []
    // Scoped per-call-site marker so sibling `.map()`s under the same parent
    // each get their own reconciliation range (#1087).
    lines.push(`<%== bf->comment("loop:${loop.markerId}") %>`)
    for (const { name, alias } of captureAliases) lines.push(`% my $${alias} = $${name};`)
    if (rootAliases.length > 0) {
      lines.push('% {')
      for (const { name, alias } of rootAliases) lines.push(`% my $${alias} = $${name};`)
    }
    if (sortedHoist) {
      // Evaluator-first (#2018 P3): serialize the comparator + emit
      // `bf->sort_eval`; fall back to the structured `bf->sort` for a
      // comparator the evaluator can't model (e.g. `localeCompare`).
      //
      // The hoisted sort runs OUTSIDE this loop, after the row window has
      // closed: the comparator's captured free vars resolve against the
      // outer scope, never against a same-named row binding.
      // The plan decides the evaluator, the structured `{keys: …}`
      // descriptor or the refusal, which keeps the source unsorted so the
      // template stays valid (#3473).
      const sorted = spellSortedSource(loopPlan.sort, rawArray, {
        emit: (e) => this.convertExpressionToPerl('', e),
        eval: EVAL_SPELLING,
        structured: renderSortMethod,
        refuse: (message, suggestion) => this._recordExprBF101(message, suggestion),
      })
      lines.push(`% my $${sortedHoist} = ${sorted};`)
    }
    const filtered = loopPlan.filter !== null
    // A `.filter().map((x, i) => …)` loop's `i` is the index after filtering,
    // so the for-variable walks the source under a name of its own and `i` is
    // bound per kept row from the runtime's count (`indexFromCount`). The row
    // key of the components in the row counts the same way when it has no
    // index to read (`rowPathLines`).
    const indexFromCount = filtered && !!loop.index && !loop.objectIteration && (!loop.iterationShape || loopPlan.pairKey !== null)
    const rowPath = this.rowPathLines(loop, row, filtered, indexFromCount)
    if (indexFromCount || rowPath.counted) lines.push(`% bf->row_count_reset('${loop.markerId}');`)
    lines.push(...this.perlLoopOpening(loop, loopPlan, array, indexFromCount))
    lines.push(...declareKeysPosition(loop, preambleLines, children + rowPath.push))

    // The row, inside the filter's guard for a filter().map() loop. The plan
    // renames the predicate's shadowed captures to their aliases (#3402) and
    // refuses a filter without a predicate (#3534). Unlike the other DSL
    // adapters, this one renders the predicate under the row's scope
    // (`row`), as it always has.
    const rowLines = [
      ...(indexFromCount ? [`% my $${loop.index} = bf->row_next('${loop.markerId}');`] : []),
      ...(loopPlan.pairKey ? [`% $${param} = [$${loopPlan.pairKey}, $${param}];`] : []),
      ...preambleLines,
      rowPath.push,
      children,
      rowPath.pop,
    ].filter((l) => l !== '')
    lines.push(...spellFilteredRow(loopPlan.filter, rowLines, {
      // The filter's param reads as the loop's row variable (`$t` →
      // `$todo`), decided by the binding rather than renamed in the text.
      condition: (filter) =>
        this.renderInScope(row.enterAliases(filter.aliases), () =>
          truthyTest(
            this.testPlan(filter.captured, this.scope.enterCallback([filter.param])),
            this.renderPerlFilterExpr(filter.captured, filter.param, new Map(), `$${param}`),
          ),
        ),
      refuse: (message, suggestion) => this._recordExprBF101(message, suggestion),
      refused: '1',
      open: (condition) => `% if (${condition}) {`,
      close: '% }',
    }))

    lines.push(`% }`)
    if (rootAliases.length > 0) lines.push('% }')
    lines.push(`<%== bf->comment("/loop:${loop.markerId}") %>`)

    return lines.join('\n')
  }

  /**
   * The statements that add a row's key to the row path of the components in
   * the row (spec/scope-ids.md "Positions"), as Hono's `rowKeyPlan` decides
   * the key: the row's key expression, else its index. Empty for a row with
   * no component call in it, which has nothing to pass the path to.
   *
   * The key is the index AFTER filtering, so a `.filter().map()` loop (and an
   * object iteration, which binds no numeric index) counts the rows it keeps
   * in the runtime (`row_push_counted`): `counted` says the loop resets that
   * count where it starts. A loop that binds its index from the count
   * (`indexFromCount`) pushes that index.
   */
  private rowPathLines(loop: IRLoop, row: BindingScope, filtered: boolean, indexFromCount: boolean): { push: string; pop: string; counted: boolean } {
    if (!loop.children.some(containsComponentCall)) return { push: '', pop: '', counted: false }
    const pop = '% bf->row_pop;'
    if (loop.key && loop.key.trim()) {
      const key = this.renderInScope(row, () => this.convertExpressionToPerl(loop.key!))
      return { push: `% bf->row_push(${key});`, pop, counted: false }
    }
    // An object's `entries` loop with an index param binds the key as that
    // param, so it is the row's key itself; the other object iterations bind
    // no index.
    const objectBindsKey = loop.objectIteration === 'entries' && !!loop.index
    if (indexFromCount) return { push: `% bf->row_push($${loop.index});`, pop, counted: false }
    if (filtered || (loop.objectIteration && !objectBindsKey)) {
      return { push: `% bf->row_push_counted('${loop.markerId}');`, pop, counted: true }
    }
    const indexVar = loop.iterationShape === 'keys'
      ? `$${loop.param}`
      : loop.index ? `$${loop.index}` : '$_i'
    return { push: `% bf->row_push(${indexVar});`, pop, counted: false }
  }

  /**
   * The `% for` opening that iterates `array` for `loop`, with the row's
   * value local: an object iteration walks the sorted keys, an array
   * iteration the index range with the item (and, for a lowered
   * destructure, one local per binding) read off it.
   */
  private perlLoopOpening(loop: IRLoop, loopPlan: LoopPlan<unknown>, array: string, indexFromCount = false): string[] {
    const param = loop.param
    if (loop.objectIteration) {
      // `objectIteration` (#2168 object-entries-map): a Perl hash has no
      // native insertion-order guarantee (unlike Ruby's `Hash`/Python's
      // `dict`) — this codebase's own runtime already works around this
      // elsewhere with `sort keys %$hash` (`BarefootJS.pm`'s
      // `spread_attrs`/`_style_to_css`), so this reuses that exact
      // convention for a deterministic, alphabetically-sorted iteration
      // (not JS insertion order — a documented known limitation for
      // out-of-alphabetical-order data, same as Go/Rust/Xslate).
      // A `keys()` param is the key whatever params follow
      // (`declareKeysPosition` handles a second one).
      const keys = loop.objectIteration === 'keys'
      const keyVar = loop.objectIteration === 'values' ? '$__bf_k' : `$${keys ? param : loop.index ?? param}`
      const header = `% for my ${keyVar} (sort keys %{${array}}) {`
      return keys ? [header] : [header, `% my $${param} = ${array}->{${keyVar}};`]
    }
    // `.keys().map(k => ...)` — the callback param is the index.
    // Use it as the for-loop variable and skip the per-item value
    // assignment.
    // Under `indexFromCount` the index param is bound per kept row instead.
    const indexVar = loop.iterationShape === 'keys'
      ? `$${param}`
      : indexFromCount
        ? `$${this.generatedName(`__bf_si_${perlIdentifierFromMarkerId(loop.markerId)}`)}`
        : loop.index ? `$${loop.index}` : '$_i'
    const header = `% for my ${indexVar} (0..$#{${array}}) {`
    if (loop.iterationShape === 'keys') return [header]
    // The row item, under the param or, for a lowered destructure, the
    // per-item var `$__bf_item` with one `my` local per binding walking
    // its `segments` path (#2087 Phase B): the full accessor for a fixed
    // binding, `bf->slice(parent, from, undef)` / `bf->omit(parent, [keys])`
    // for an array / object rest (the same runtime helpers the `.slice()`
    // method lowers to), a true residual rather than the whole item aliased.
    const lines = [header, `% my $${loopPlan.itemVar} = ${array}->[${indexVar}];`]
    for (const { name, value } of spellDestructureLocals(loopPlan, `$${loopPlan.itemVar}`, DESTRUCTURE_SPELLING)) {
      lines.push(`% my $${name} = ${value};`)
    }
    return lines
  }

  // ===========================================================================
  // Component Rendering
  // ===========================================================================

  /**
   * AttrValue lowering for component invocation props (Mojo / Perl
   * named-arg form). Routed through the shared dispatcher so a new
   * AttrValue kind becomes a TS compile error here (#1290 step 2).
   *
   * `jsx-children` returns empty — children are captured via Mojo's
   * `begin %>…<% end` block below, not threaded through the
   * `render_child` named-arg list.
   */
  private readonly componentPropEmitter: AttrValueEmitter = {
    emitLiteral: (value, name) => `${perlHashKey(name)} => ${perlStringLiteral(value.value)}`,
    emitExpression: (value, name) => {
      // The IR producer collapses component-prop `template` kinds
      // into `expression` for client-runtime reasons but preserves
      // the parsed parts on `v.parts`. Prefer the structured form
      // when available — the bare-expression path can't handle
      // `${MAP[KEY]}` shapes (the JS object literal leaks into the
      // Perl template).
      if (value.parts) {
        return `${perlHashKey(name)} => ${this.convertTemplateLiteralPartsToPerl(value.parts)}`
      }
      const init = inlineChildPropConst(value.parsed, this.computedConsts)
      if (init) return `${perlHashKey(name)} => ${this.convertExpressionToPerl('', init, 'value')}`
      // Inline object-literal child prop (carousel's `opts={{ align: 'start' }}`):
      // lower to a Perl hashref so the child can serialize it (`data-opts`),
      // instead of refusing the bare object with BF101. (#1971 Perl) Read the
      // IR-carried structured `ParsedExpr` tree (#2018) instead of re-parsing
      // `value.expr` with `ts.createSourceFile`; the lowering returns null for
      // any non-object-literal shape, so the common non-object case falls
      // straight through to the bare-expression path below.
      if (value.parsed) {
        const hashref = objectLiteralExprToPerlHashref(this.spreadCtx, value.parsed)
        if (hashref !== null) return `${perlHashKey(name)} => ${hashref}`
      }
      // A child prop is a value that leaves the expression (#3808).
      return `${perlHashKey(name)} => ${this.convertExpressionToPerl(value.expr, undefined, 'rendered', true)}`
    },
    emitSpread: (value) => {
      // Perl has no JS-style spread — emit the source as a hash
      // dereference so its entries flatten into the named-arg list
      // `render_child` accepts. `$props` already comes in as a hashref
      // by `render_child`'s calling convention; deref with `%{}`. If
      // `convertExpressionToPerl` already produced a hash variable
      // (`%foo`), leave as-is.
      const perlExpr = this.convertExpressionToPerl(value.expr)
      return perlExpr.startsWith('%') ? perlExpr : `%{${perlExpr}}`
    },
    emitTemplate: (value, name) =>
      `${perlHashKey(name)} => ${this.convertTemplateLiteralPartsToPerl(value.parts)}`,
    // A bare `<C flag />` passes JS `true`, as a JSON boolean (#3824 step 5).
    emitBooleanAttr: (_value, name) => `${perlHashKey(name)} => bf->boolean(1)`,
    emitBooleanShorthand: (_value, name) => `${perlHashKey(name)} => bf->boolean(1)`,
    // JSX children flow through Mojo's `begin %>…<% end` capture
    // below; they're not part of the named-arg list.
    emitJsxChildren: () => '',
  }

  renderComponent(comp: IRComponent): string {
    // Each named JSX-valued prop (`header={<strong>Title</strong>}`, #2168)
    // and the forwarded children are captured with a `begin … end` block,
    // evaluated in the parent's template scope (signals, conditionals), and
    // passed by variable. A named slot's variable is counter-based: a prop
    // name can contain characters (`data-slot`) that are no valid Perl
    // variable name.
    const tplName = childTemplateName(comp.name, this.importAliases)
    const captures: string[] = []
    let opened: { unit: IRScopeUnit; expr: string } | undefined
    const capture = (children: IRNode[], name: () => string) => {
      // The arguments render inside the unit the call opens, read once where
      // the call is written (see `renderElement`).
      if (comp.opens && !opened) {
        const expr = this.unitExpr(comp.opens)
        opened = { unit: comp.opens, expr: mayBeUnnamed(comp.opens) ? `$${this.generatedName(`_bf_u${this.unitLocalCounter++}`)}` : expr }
        if (opened.expr !== expr) captures.push(`<% my ${opened.expr} = ${expr}; %>`)
      }
      if (opened) this.unitChain.push(opened)
      const body = this.renderChildren(children)
      if (opened) this.unitChain.pop()
      const varName = name()
      captures.push(`<% my ${varName} = begin %>${body}<% end %>`)
      return varName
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
            return `${perlHashKey(entry.name)} => ${capture(entry.children, () => `$bf_prop_${this.childrenCaptureCounter++}`)}`
          case 'props-param':
            return `${perlHashKey(entry.name)} => $${entry.name}`
          case 'slot-id':
            return `_bf_slot => '${entry.slotId}'`
          case 'children':
            return `children => ${capture(entry.children, () => `$bf_children_${comp.slotId ?? 'c' + this.childrenCaptureCounter++}`)}`
        }
      },
      // A `%{…}` hash dereference flattens a spread into the named-arg list (`emitSpread`).
      spread: (value) => emitAttrValue(value, this.componentPropEmitter, ''),
      // The fallback (no caller keys recorded) is JS `name in props` read
      // off the value: present unless `undefined`, so an explicit `undef`
      // (`null`) counts as passed. Not `defined`, which `UNDEF` passes.
      presentParam: (name) =>
        `%{ bf->passed(${perlStringLiteral(name)}, !bf->is_undefined($${name})) ? +{ ${perlHashKey(name)} => $${name} } : +{} }`,
    })
    const placement = this.scopePlacementEntries(comp)
    if (placement.length > 0) segments.push({ kind: 'entries', parts: placement })
    const parts = segments.flatMap((s) => (s.kind === 'entries' ? s.parts : s.expr ? [s.expr] : []))
    const propsStr = parts.length > 0 ? `, ${parts.join(', ')}` : ''
    // A server component's child call says so: a "use client" child then
    // renders as a hydration root of its own (#4100).
    const call = this.serverOnly ? 'render_from_server' : 'render_child'
    return `${captures.join('')}<%== bf->${call}('${tplName}'${propsStr}) %>`
  }

  /**
   * What the call tells the callee about where it sits, as reserved props the
   * runtime takes off before the callee sees them (`BarefootJS::child_of`;
   * spec/scope-ids.md "Positions"):
   *
   *   - `_bf_slot` of a row root too: the slot is the row root's link (`bf-h`
   *     / `bf-m`) even though its id is its own; `_bf_own` says the id is
   *     minted, not derived from the slot;
   *   - `_bf_unit`: the units the call is written in, when the call or a
   *     `<Region>` / `data-bf-permanent` node around it opens one: the
   *     nearest that is a unit at render wins. A call in no unit takes its
   *     host's;
   *   - `_bf_unsendable`: the props the compiler found cannot be serialized
   *     (signals, memos, reads of them), refused if the call crosses a unit.
   *     A prop marked `function` is a handler the template never passes, so it
   *     is left out.
   *
   * Where a layout itself places its children (a `<Region>` inside the
   * layout's own template) is the layout's to say, and that template is a
   * different file: the children captured here render in the units written
   * around them in this file.
   */
  private scopePlacementEntries(comp: IRComponent): string[] {
    const parts: string[] = []
    if (comp.loopItemRoot) {
      if (comp.slotId != null) parts.push(`_bf_slot => '${comp.slotId}'`)
      parts.push('_bf_own => 1')
    }
    // The units around the call, innermost first: the first that is a unit at
    // render (a computed key may come out empty) is the one the call sits in,
    // and the caller's own unit is the last resort.
    const units = [...(comp.opens ? [this.unitExpr(comp.opens)] : []), ...[...this.unitChain].reverse().map((e) => e.expr)]
    if (units.length > 0) parts.push(`_bf_unit => (${units.join(' // ')})`)
    const unsendable = (comp.unsendableProps ?? []).filter((p) => p.why !== 'function')
    if (unsendable.length > 0) {
      const entries = unsendable.map((p) => `[${perlStringLiteral(p.name)}, ${perlStringLiteral(p.why)}]`)
      parts.push(`_bf_unsendable => [${entries.join(', ')}]`)
    }
    return parts
  }

  /** Uniquifies the `presenceOrUndefined` temp binding (`$bf_puN`) so two
   *  presence-folded attrs in one template don't collide. */
  private presenceVarCounter = 0
  // ===========================================================================
  // If-Statement (Conditional Return) Rendering
  // ===========================================================================

  protected renderIfStatement(ifStmt: IRIfStatement): string {
    const condition = this.perlTest(ifStmt.condition, this.convertExpressionToPerl(ifStmt.condition), ifStmt.parsedCondition)
    const consequent = ifStmt.consequent.type === 'if-statement'
      ? this.renderIfStatement(ifStmt.consequent as IRIfStatement)
      : this.renderNode(ifStmt.consequent)
    let result = `% if (${condition}) {\n${consequent}\n`

    if (ifStmt.alternate) {
      if (ifStmt.alternate.type === 'if-statement') {
        const altResult = this.renderIfStatement(ifStmt.alternate as IRIfStatement)
        // Replace leading "% if" with "% } elsif"
        result += altResult.replace(/^% if/, '% } elsif')
      } else {
        const alternate = this.renderNode(ifStmt.alternate)
        result += `% } else {\n${alternate}\n`
      }
    }

    result += `% }`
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
    const open = this.serverOnly ? 'bf->scope_comment(0)' : 'bf->scope_comment'
    return `<%== ${open} %>${rendered}<%== bf->scope_comment_end %>`
  }

  private renderSlot(_slot: IRSlot): string {
    return `<%= content %>`
  }

  override renderAsync(node: IRAsync): string {
    const fallback = this.renderNode(node.fallback)
    const children = this.renderChildren(node.children)
    // Use the BarefootJS.pm streaming helpers for OOS streaming.
    // bf->async_boundary() wraps the fallback in a <div bf-async="aX"> placeholder.
    // The resolved content is rendered below for non-streaming fallback;
    // in streaming mode, Mojo's write_chunk delivers it as a resolve chunk.
    //
    // The fallback is captured into a CODE ref via `begin %>…<% end` in
    // its own action — embedding the `begin/end` inside the `<%== ... %>`
    // that wraps `async_boundary` would let the inner `%>` close the
    // outer tag, leaving the trailing `)` in plain template text and
    // breaking Mojo's lexer (#1298). Same shape as `renderComponent`'s
    // children capture.
    const fallbackVar = `$bf_async_fallback_${node.id}`
    return `<% my ${fallbackVar} = begin %>${fallback}<% end %><%== bf->async_boundary('${node.id}', ${fallbackVar}) %>\n${children}`
  }

  // ===========================================================================
  // Attribute Rendering
  // ===========================================================================

  /**
   * AttrValue lowering for intrinsic-element attributes (Mojo / EP
   * template). Routed through the shared dispatcher (#1290 step 2).
   */
  private readonly elementAttrEmitter: AttrValueEmitter = {
    // A literal value can span lines; a line-leading `%` in it would be
    // read as a line statement, as in text (#3767).
    emitLiteral: (value, name) => `${name}="${escapeLineStatementSigil(escapeHtml(value.value), '%', "<%= '%' %>")}"`,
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
        isLoopBound: (n) => this.scope.isBound(n),
        boolStr: (expr, attr) => isBooleanResultExpr(expr) || isAriaBooleanAttr(attr) || isBooleanTypedPropRef(expr, { propsObjectName: this.propsObjectName, booleanTypedProps: this.booleanTypedProps, isBound: (n) => this.scope.isBound(n) }),
      })
      // A dynamic value is printed through `bf->attr_value`, which escapes
      // markup the component received. `scalar` keeps the scalar context
      // `<%= %>` evaluates in.
      const attrValue = (printed: string) => `${name}="<%= bf->attr_value(scalar(${printed})) %>"`
      // `parsed` is the value `v` holds, printed as JS stringifies it (#3783).
      const attr = (v: string, boolStr: boolean, parsed?: ParsedExpr | null) =>
        boolStr ? `${name}="<%= bf->bool_str(${v}) %>"` : attrValue(this.jsStringOutput(parsed, v))
      const valueParsed = value.parsed ?? parseExpression(value.expr.trim())
      // Each kind is documented on `AttrExpressionPlan`.
      switch (plan.kind) {
        case 'omit-nullable': {
          // A bare read here, so it doubles as the guard test and the value.
          const v = this.convertExpressionToPerl(value.expr)
          return `<% if (!bf->is_nullish(${v})) { %>${attr(v, plan.boolStr, valueParsed)}<% } %>`
        }
        case 'boolean-attr':
          return `<%= ${this.perlTest(value.expr, this.convertExpressionToPerl(value.expr, value.parsed), value.parsed)} ? '${name}' : '' %>`
        case 'presence': {
          const v = this.convertExpressionToPerl(value.expr)
          const tmp = `$bf_pu${this.presenceVarCounter++}`
          return `<% my ${tmp} = ${v}; if (${truthyTest(this.testPlan(valueParsed), tmp)}) { %>${attr(tmp, plan.boolStr, valueParsed)}<% } %>`
        }
        case 'undefined-alternate': {
          // A mixed boolean / string branch renders its boolean as JS does.
          const m = plan.ternary
          const cond = this.convertExpressionToPerl('', m.testParsed)
          const val = this.convertExpressionToPerl('', stringifyBooleanBranches(m.consequentParsed))
          const shown = isBooleanResultParsed(m.consequentParsed)
            ? `bf->bool_str(${val})`
            : this.jsStringOutput(m.consequentParsed, val)
          return `<% if (${truthyTest(this.testPlan(m.testParsed), cond)}) { %>${attrValue(shown)}<% } %>`
        }
        case 'omit-nil':
        case 'plain': {
          // A ternary with a boolean and a string branch renders its boolean
          // as JS does, unless the whole value goes through `bool_str`.
          const mixedParsed = valueParsed && !plan.boolStr ? stringifyBranchesKeepingNullish(valueParsed) : value.parsed
          const v = this.convertExpressionToPerl(value.expr, mixedParsed)
          if (plan.kind === 'plain') return attr(v, plan.boolStr, mixedParsed)
          const tmp = `$bf_pu${this.presenceVarCounter++}`
          return `<% my ${tmp} = ${v}; if (!bf->is_nullish(${tmp})) { %>${attr(tmp, plan.boolStr, mixedParsed)}<% } %>`
        }
      }
    },
    emitBooleanAttr: (_value, name) => name,
    emitTemplate: (value, name) =>
      `${name}="<%= bf->attr_value(scalar(${this.convertTemplateLiteralPartsToPerl(value.parts)})) %>"`,
    // Spread attributes (`<div {...attrs()} />`) lower through the
    // `bf->spread_attrs` Perl runtime helper (#1407), mirroring the
    // Go adapter's `bf_spread_attrs` and the JS `spreadAttrs` from
    // `@barefootjs/client/runtime`. The bag's source JS expression
    // is translated to a Perl expression via `convertExpressionToPerl`
    // (e.g. `attrs()` → `$attrs`, `props.bag` → `$bag`); the helper
    // accepts a hashref and emits a Mojo::ByteStream with sorted,
    // escaped `key="value"` pairs.
    //
    // No struct-field plumbing is needed on Perl: templates evaluate
    // expressions inline against the props hash, so the spread
    // identifier resolves directly. `IRAttribute.slotId` is set by
    // the IR pass but the Mojo adapter ignores it — the slot field
    // exists only for the Go adapter's static-typed Props struct.
    emitSpread: (value) => {
      const plan = planSpreadAttr(value, {
        propsObjectName: this.propsObjectName,
        propsParams: this.propsParams,
        localConstants: this.localConstants ?? [],
        isBound: (n) => this.scope.isBound(n),
      })
      // `{...props}`: props arrive as separate template vars, so enumerate them.
      if (plan.kind === 'props-object') {
        const entries = plan.params.map((p) => `${JSON.stringify(p)} => $${p}`)
        return `<%== bf->spread_attrs({${entries.join(', ')}}) %>`
      }
      // A conditional inline-object spread (`{...(cond ? {…} : {})}`) lowers to
      // a ternary of hashes; the falsy `{}` omits the key.
      for (const candidate of plan.candidates) {
        const lowered = conditionalSpreadToPerl(this.spreadCtx, candidate)
        if (lowered !== null) return `<%== bf->spread_attrs(${lowered}) %>`
      }
      return `<%== bf->spread_attrs(${this.convertExpressionToPerl(value.expr)}) %>`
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
        // Lower the `__html` expression and emit it through Mojo EP's raw sink
        // `<%== %>` (the unescaped sibling of the escaping `<%= %>`). The
        // runtime evaluates the expression, so no template-metachar guard
        // applies; the element already carries its hydration slot marker. #2319.
        `<%== ${this.convertExpressionToPerl(expr, parsed)} %>`,
      ),
    renderChildren: children => this.renderChildren(children),
    renderRawTextContent: (tag, parts) => this.renderRawTextContent(tag, parts),
    renderScopeMarker: instanceIdExpr => this.renderScopeMarker(instanceIdExpr),
    renderSlotMarker: slotId => this.renderSlotMarker(slotId),
    dataKeyRelay: `<%== bf->data_key_attr %>`,
    scopeIdValue: `<%= bf->scope_attr %>`,
    wrapSsrPortalElement: rendered => this.wrapSsrPortalElement(rendered),
  }

  /**
   * Lower a `style={{ … }}` object literal to a `bf->style_object(...)` call,
   * e.g. `{ backgroundColor: color }` → `<%== bf->style_object('background-color',
   * $color) %>`. `style_object` is the single oracle-matching sanitizer
   * (ported from Hono's `hasUnsafeStyleValue`, shared with the Xslate
   * adapter via `BarefootJS.pm`): it drops any key:value pair whose value
   * could break out of a CSS declaration and HTML-escapes the rest, so the
   * call uses `<%== %>` (raw) rather than `<%= %>` to avoid double-encoding
   * the already-safe result (#2261). Returns null when the shape is
   * unsupported or any value can't be lowered (caller then falls through to
   * the BF101 refusal). (#1322)
   */
  private tryLowerStyleObject(value: ExpressionAttr): string | null {
    const entries = planStyleObject(value)
    if (!entries) return null
    const args = entries.flatMap(e => [
      perlStringLiteral(e.cssKey),
      e.kind === 'literal' ? perlStringLiteral(e.value) : this.convertExpressionToPerl(e.expr, e.parsed),
    ])
    return `<%== bf->style_object(${args.join(', ')}) %>`
  }

  // ===========================================================================
  // Hydration Markers
  // ===========================================================================

  renderScopeMarker(_instanceIdExpr: string): string {
    // bf-s is the addressable scope id (#1249 — bare, no `~` prefix).
    // hydration_attrs adds bf-h / bf-m / bf-r conditionally.
    // A server component is no hydration root and its props stay on the
    // server; it names its host only below a "use client" component, at
    // any depth, which the runtime decides (#4100).
    // The entry of a root that varies sits inside the attribute value, where
    // it writes nothing, so the markers that follow read the settled id.
    const entry = this.rootElementUnit ? `<% ${this.scopeEntry(this.rootElementUnit.unit)}; %>` : ''
    this.rootElementUnit = null
    if (this.serverOnly) return `bf-s="${entry}<%= bf->scope_attr %>" <%== bf->hydration_attrs(0) %>`
    return `bf-s="${entry}<%= bf->scope_attr %>" <%== bf->hydration_attrs %> <%== bf->props_attr %>`
  }

  renderSlotMarker(slotId: string): string {
    return `${BF_SLOT}="${slotId}"`
  }

  renderCondMarker(condId: string): string {
    return `${BF_COND}="${condId}"`
  }

  // ===========================================================================
  // Filter Predicate Rendering (ParsedExpr → Perl)
  // ===========================================================================

  /**
   * Convert a ParsedExpr AST to Perl expression string for filter
   * predicates. Wraps the shared ParsedExpr dispatcher with a
   * `MojoFilterEmitter` carrying the predicate's loop param and
   * any block-body local var aliases (#1250 phase 1B).
   */
  private renderPerlFilterExpr(
    expr: ParsedExpr,
    param: string,
    localVarMap: Map<string, string> = new Map(),
    paramVar = `$${param}`,
  ): string {
    // Nested higher-order in filter predicates was refused outright
    // until #1443 PR4 because the `member` emit produced
    // `[ ... ]->{length}` for `.length` on a `[grep ...]` anonymous
    // array ref — undef at runtime. With `MojoFilterEmitter.member`
    // now lowering `.length` on a higher-order object to
    // `scalar(@{...})`, the canonical
    // `x.tags.filter(t => t.active).length > 0` shape lowers
    // cleanly, and nested `filter` / `every` / `some` lower to real
    // inline `grep` forms. The shapes the emitter can only DEGRADE
    // (nested `find*`, sort / reduce / flatMap inside a predicate)
    // surface BF101 through the hook below instead of silently
    // rewriting the predicate (#2038). Wholesale refusal would block
    // the canonical case #1443 exists to enable, so the gate lives at
    // the exact degrade points inside `MojoFilterEmitter.callbackMethod`.
    const predicateScope = this.scope.enterCallback([param, ...localVarMap.keys()])
    return emitParsedExpr(
      expr,
      new MojoFilterEmitter(
        param,
        localVarMap,
        (n, property, path) => this._isStringValueName(n, property, path, predicateScope),
        (message, reason) => this._recordExprBF101(message, reason),
        new Map(),
        paramVar,
        n => this.scope.isBound(n),
        (n, property) => this._isNumberValueName(n, property, predicateScope),
        this.scope.propsObject,
      ).typedBy(this.operandTyping, predicateScope),
    )
  }

  // ===========================================================================
  // Expression Conversion: JS → Perl
  // ===========================================================================

  private convertTemplateLiteralPartsToPerl(literalParts: IRTemplatePart[]): string {
    const parts: string[] = []
    for (const part of literalParts) {
      if (part.type === 'string') {
        parts.push(perlStringLiteral(part.value))
      } else if (part.type === 'expression') {
        parts.push(this.convertExpressionToPerl(part.expr, this.splitLiteralValue(literalParts, part)))
      } else if (part.type === 'ternary') {
        const cond = this.perlTest(part.condition, this.convertExpressionToPerl(part.condition))
        parts.push(`(${cond} ? ${perlStringLiteral(part.whenTrue)} : ${perlStringLiteral(part.whenFalse)})`)
      } else if (part.type === 'lookup') {
        // `${MAP[KEY]}` against a Record<T, string> literal — emit a
        // Perl anonymous hash with an immediate `->{ $key } // ''`
        // lookup. The `//''` guard turns a miss into an empty string,
        // matching the go-template adapter's "empty when no case
        // matches" semantics. Pass `key` through `convertExpressionToPerl`
        // so its top-level-identifier tail (`variant` → `$variant`) and
        // existing `props.x` rule apply uniformly. The table holds only
        // string literals and is read natively, so a miss is Perl's `undef`,
        // never `UNDEF`: `//` is exact here (#3848 U5).
        const keyExpr = this.convertExpressionToPerl(part.key)
        const entries = Object.entries(part.cases)
          .map(([k, v]) => `${perlStringLiteral(k)} => ${perlStringLiteral(v)}`)
          .join(', ')
        parts.push(`({ ${entries} }->{${keyExpr}} // '')`)
      }
    }
    // Join with Perl string concatenation
    return parts.length === 1 ? parts[0] : parts.join(' . ')
  }

  /**
   * Build the EmitContext seam the top-level `ParsedExpr` emitter depends on.
   * Built as a private object (the adapter does NOT `implements MojoEmitContext`)
   * so the wrapped bookkeeping — `_searchParamsLocals`, the const/record
   * resolvers, BF101 recording, the filter-predicate entry — stays private and
   * off the exported adapter's public type, matching the Go adapter's
   * `emitCtx` and the `spreadCtx` / `memoCtx` seams below.
   */
  private get emitCtx(): MojoEmitContext {
    return {
      _searchParamsLocals: this._searchParamsLocals,
      _propsObjectName: this.propsObjectName,
      _isGlobalName: (name: string) => this.computedConsts?.isGlobal(name) ?? false,
      _loweringMatchers: this._loweringMatchers,
      resolveModuleStringConst: (name) => this.resolveModuleStringConst(name),
      resolveLiteralConst: (name) => this.resolveLiteralConst(name),
      rootPropReadName: (name) => rootPropReadName(name, this.scope, this.rootPropAliases),
      isRootPropsObject: (expr) => isRootPropsObject(expr, n => this.scope.isBound(n), this.scope.propsObject),
      resolveStaticRecordLiteral: (o, k) => this.resolveStaticRecordLiteral(o, k),
      staticConstMember: (o, k) => spellStaticConstMember(o, k, this.localConstants, n => this.scope.isBound(n), this.errorSink()),
      _isStringValueName: (name, property, path) => this._isStringValueName(name, property, path),
      _operandTyping: () => this.operandTypingAt(),
      _isBooleanValueName: (name, property) => property ? !this.scope.shadowsPropsObject() && this.booleanValueNames.props.has(name) : !this.scope.isBound(name) && this.booleanValueNames.names.has(name),
      _isNumberValueName: (name, property) => this._isNumberValueName(name, property),
      _jsStringOutput: (parsed, perl) => this.jsStringOutput(parsed, perl),
      _arithmeticCoercion: (op, operand, other) => this.arithmeticCoercion(op, operand, other, n => this.scope.isBound(n)),
      _isOpaqueLocalAccessorCall: (name) => isOpaqueLocalAccessorName(name, this.localConstants),
      _recordExprBF101: (message, reason) => this._recordExprBF101(message, reason),
      _renderPerlFilterTestPublic: (e, p) => this._renderPerlFilterTestPublic(e, p),
    }
  }

  /**
   * Build the narrow context the extracted spread lowering depends on. Passing
   * a purpose-built object (rather than `this`) keeps the adapter's bookkeeping
   * members private — they stay internal implementation detail, not part of the
   * exported class's public surface.
   */
  private get spreadCtx(): MojoSpreadContext {
    return {
      componentName: this.componentName,
      errors: this.errors,
      localConstants: this.localConstants,
      propsParams: this.propsParams,
      convertExpressionToPerl: (e, preParsed) => this.convertExpressionToPerl(e, preParsed),
      convertTestToPerl: (test) => this.perlTest('', this.convertExpressionToPerl('', test), test),
    }
  }

  /** Build the narrow context the extracted memo seeding depends on. */
  private get memoCtx(): MojoMemoContext {
    return {
      errors: this.errors,
      convertExpressionToPerl: (e, preParsed, pos) => this.convertExpressionToPerl(e, preParsed, pos),
    }
  }

  /**
   * `materialize` reads the expression as a value that leaves it (#3824 step
   * 5): every boolean the value can be is spelled through the boolean-value
   * plan (`emitParsedValue`), so it reaches the child, the stored seed or the
   * display helper as a JSON boolean, not as Perl's `1` / `''` / `0`. A
   * derived-seed RHS (`pos === 'value'`) is always one.
   */
  private convertExpressionToPerl(
    expr: string,
    preParsed?: ParsedExpr,
    pos: 'rendered' | 'value' = 'rendered',
    materialize = pos === 'value',
  ): string {
    // Parse-first lowering — parity with the Go adapter's
    // `convertExpressionToGo`. Parse the JS expression once, gate it on
    // the shared `isSupported`, and render every supported shape through
    // the AST emitter (`renderParsedExprToPerl`). The parser's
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
    // the tree (`MojoTopLevelEmitter`'s `lowering` seam does the actual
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
            ? `${support.reason}\n\nOptions:\n1. Use /* @client */ for client-side evaluation\n2. Pre-compute the value in Perl`
            : 'Options:\n1. Use /* @client */ for client-side evaluation\n2. Pre-compute the value in Perl',
        },
      })
      // Safe Perl empty-string literal — valid in every context the
      // result might land in (`<%= '' %>`, `% if ('') {`, attribute
      // interpolation, template-literal substitution).
      return "''"
    }

    return this.renderParsedExprToPerl(parsed, materialize)
  }


  /**
   * Render a full ParsedExpr tree to Perl for top-level (non-filter)
   * expressions where identifiers are signals / stash vars. Delegates
   * to the shared ParsedExpr dispatcher with `MojoTopLevelEmitter`
   * (#1250 phase 1B).
   */
  private renderParsedExprToPerl(expr: ParsedExpr, materialize = false): string {
    const emitter = new MojoTopLevelEmitter(this.emitCtx)
    return materialize ? emitParsedValue(expr, emitter) : emitParsedExpr(expr, emitter)
  }

  /**
   * Hook for the ParsedExpr emitters to record a BF101 while walking
   * the AST — used for Mojo-specific gaps (`.find` / `.findIndex` have
   * no Embedded-Perl lowering) and templatePrimitive arity errors.
   */
  /**
   * Print a value JS stringifies differently from Perl with JS `String`
   * (`bf->string`): a number — an arithmetic result, or a read of a
   * number-typed name or a number-valued seed — rather than Perl's `%.15g`,
   * which pads a small exponent (`1.23456789e-06`), drops digits past 15
   * (#3380) and spells the infinities `Inf` (#3711); and a value that may be
   * a decoded JSON boolean (`mayYieldBooleanCarrier`), which Perl prints as
   * `0` / `1` (#3783).
   */
  private jsStringOutput(parsed: ParsedExpr | null | undefined, perl: string): string {
    return this.printsAsJsString(parsed) ? `bf->string(${perl})` : perl
  }

  /** Whether {@link jsStringOutput} prints `parsed` with JS `String`. */
  private printsAsJsString(parsed: ParsedExpr | null | undefined): boolean {
    const isNumber = isNumberValuedExpr(parsed, (n, c, path) => this._isStringValueName(n, c, path), (n, c) => this._isNumberOutputName(n, c))
    return isNumber || mayYieldBooleanCarrier(parsed, (n, c) => this._isBooleanCarrierName(n, c), this.operandTypingAt())
  }

  /** Whether `name` may hold a decoded JSON boolean here
   *  (`collectBooleanCarrierNames`) and no binding shadows it. */
  private _isBooleanCarrierName(name: string, componentProperty = false): boolean {
    if (componentProperty) return !this.scope.shadowsPropsObject() && this.booleanCarrierNames.props.has(name)
    return !this.scope.isBound(name) && this.booleanCarrierNames.names.has(name)
  }

  /** Whether `name` holds a number here: declared `number`, or a signal /
   *  memo whose seed is a number (`numberSeedNames`), unshadowed. */
  private _isNumberOutputName(name: string, componentProperty = false): boolean {
    if (this._isNumberValueName(name, componentProperty)) return true
    return !componentProperty && !this.scope.isBound(name) && this.numberSeedNames.has(name)
  }

  /** Whether `name` (a signal getter or prop) holds a string value, so an
   *  equality comparison against it should use Perl `eq`/`ne` (#1672). */
  private _isStringValueName(name: string, componentProperty = false, path: readonly string[] = [], scope = this.scope): boolean {
    return this.isStringValueNameAt(name, componentProperty, path, scope)
  }

  /** Whether `name` (a getter, prop or const) is declared `number` here and
   *  no binding shadows it, so a strict equality against it keeps Perl's
   *  numeric `==` rather than the runtime's `strict_eq`. */
  private _isNumberValueName(name: string, componentProperty = false, scope: BindingScope = this.scope): boolean {
    if (componentProperty) return !scope.shadowsPropsObject() && this.numberValueNames.props.has(name)
    return !scope.isBound(name) && this.numberValueNames.names.has(name)
  }

  private _recordExprBF101(message: string, reason?: string): void {
    this.errors.push({
      code: 'BF101',
      severity: 'error',
      message,
      loc: { file: this.componentName + '.tsx', start: { line: 1, column: 0 }, end: { line: 1, column: 0 } },
      suggestion: {
        message: reason
          ? `${reason}\n\nOptions:\n1. Use /* @client */ for client-side evaluation\n2. Pre-compute the value in Perl`
          : 'Options:\n1. Use /* @client */ for client-side evaluation\n2. Pre-compute the value in Perl',
      },
    })
  }

  /** Internal hook for higher-order: predicate body re-uses the filter emitter, as a test (#3824). */
  private _renderPerlFilterTestPublic(expr: ParsedExpr, param: string): string {
    return truthyTest(this.testPlan(expr, this.scope.enterCallback([param])), this.renderPerlFilterExpr(expr, param))
  }

  /** The ToBoolean plan of a test position the dispatcher does not plan, typed at `scope` (#3824). */
  private testPlan(expr: ParsedExpr | null | undefined, scope: BindingScope = this.scope): PrimitivePlan | null {
    return expr ? planTest(expr, this.operandTypingAt(scope), NATIVE_SAFE) : null
  }

  /** A condition's rendered Perl test, spelled from its ToBoolean plan (#3824, #3823). */
  private perlTest(source: string, rendered: string, parsed?: ParsedExpr | null): string {
    const plan = parsed ? this.testPlan(parsed) : planTestOfSource(source, this.operandTypingAt(), NATIVE_SAFE)
    return truthyTest(plan, rendered)
  }
}

export const mojoAdapter = new MojoAdapter()
