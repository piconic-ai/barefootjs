/**
 * The `generate()` the eight DSL template adapters (Blade, ERB, Jinja,
 * Mojolicious, Pebble, MiniJinja, Twig, Xslate) share (#3475), with the
 * per-compile state it sets up. Each adapter renders the nodes in its own
 * template language; how one compile begins and ends lives here once.
 */

import { augmentInheritedPropAccesses, collectModuleStringConsts } from '../augment-inherited-props.ts'
import { buildImportAliasMap } from '../ir-to-client-js/component-scope.ts'
import { prepareLoweringMatchers, type LoweringMatcher } from '../lowering-registry.ts'
import { freeIdentifiers, parseExpression, type ParsedExpr } from '../expression-parser.ts'
import {
  arithmeticOperandCoercion,
  collectNullableSignalGetters,
  collectNullishAttrContext,
  type ArithmeticCoercion,
  type NullishAttrContext,
} from '../nullable-signal-attr.ts'
import { BindingScope } from '../scope/binding-scope.ts'
import type { ServerValueSettlements } from '../server-value-settlements.ts'
import { computeSsrSeedPlan, type SsrSeedStep } from '../ssr-seed-plan.ts'
import { isServerComponent, isServerOnlyComponent } from '../server-component.ts'
import { declaredValueMayBeNil, declaredValueType, declaredValueTypes, loopRowType, type DeclaredValueTypes } from './loop-row-type.ts'
import { collectOperandTyping, EMPTY_OPERAND_TYPING, factsOfType, type OperandTyping, type ScopedOperandTyping } from './operand-typing.ts'
import { rootPropAliasesForLoop, rootPropAliasNames } from '../scope/root-prop-alias.ts'
import type {
  CompilerError,
  ComponentIR,
  ConstantInfo,
  IRIfStatement,
  IRLoop,
  IRMetadata,
  IRTemplatePart,
  PreambleValueDeclaration,
} from '../types.ts'
import { refuseNonPrimitiveStrictEquality, type NonPrimitiveEqualitySink } from './non-primitive-equality.ts'
import { refuseUnboundModuleReads } from './unbound-module-read.ts'
import { refuseSettledSeeds } from './refuse-settled-seeds.ts'
import { refuseUnreadableConstReads } from './unreadable-const-read.ts'
import { planTextChild, planTextDisplay, type TextChildPlan } from './primitive-plan.ts'
import { propsObjectSeeds, refuseUnboundPropsObjectReads } from './unbound-props-object.ts'
import { collectImportedLoopChildComponentErrors } from './component-tree.ts'
import { computedConstContext, type ComputedConstContext } from './computed-const.ts'
import { searchParamsLocalNames } from './env-signal.ts'
import { BaseAdapter, type AdapterGenerateOptions, type AdapterOutput } from './interface.ts'
import { type LoopPlan, type LoopPlanContext, planLoop } from './loop-plan.ts'
import { collectBooleanTypedProps, collectNullableOptionalProps } from './prop-classes.ts'
import { childrenPropNames, splitLiteralValue } from './split-literal-value.ts'
import { templateNameCollisionErrors } from './template-name-collisions.ts'

type DerivedSeedStep = Extract<SsrSeedStep, { kind: 'derived' }>

/** Emit derived seeds in plan order. Only server reads retain a lowering refusal. */
export function emitDerivedSeedAssignments<Lowered extends { text: string }>(
  ir: ComponentIR,
  settlements: ServerValueSettlements,
  errors: CompilerError[],
  lower: (step: DerivedSeedStep, getterNames: ReadonlySet<string>) => Lowered,
  assign: (name: string, lowered: Lowered) => string,
  stashAlias?: (name: string) => string,
): string {
  const plan = ir.metadata.ssrSeedPlan ?? computeSsrSeedPlan(ir.metadata)
  const getterNames = new Set(plan.steps.filter(step => step.kind !== 'env-reader').map(step => step.name))
  const fromPropsObject = propsObjectSeeds(ir.metadata.propsObjectName, plan.steps).dependents
  const lines: string[] = []
  for (const step of plan.steps) {
    if (step.kind === 'static' && stashAlias) lines.push(stashAlias(step.name))
    if (step.kind !== 'derived') continue
    // Nothing binds the props object, so its lowering can fail at render
    // time. A seed the server never reads is not worth that risk.
    if (!step.serverRead && fromPropsObject.has(step.name)) {
      if (stashAlias) lines.push(stashAlias(step.name))
      continue
    }

    const before = errors.length
    const lowered = lower(step, getterNames)
    const accepted = settlements.recordLowering(ir.metadata.componentName, step, lowered.text, errors, before)
    if (accepted) lines.push(assign(step.name, lowered))
    else if (stashAlias) lines.push(stashAlias(step.name))
  }
  return lines.filter(Boolean).map(line => line + '\n').join('')
}

/**
 * How an adapter that renames reserved names spells a source identifier as
 * a template variable, and the engine name its collision diagnostic uses.
 */
export interface TemplateIdentifierSpelling {
  /** The adapter's mangling (`jinjaIdent`, `twigIdent`, …). */
  ident(name: string): string
  /** The engine name in the diagnostic ("Jinja", "MiniJinja", …). */
  label: string
}

/**
 * An adapter's spelling of a loop row's window ({@link DslTemplateAdapter.renderLoopRow}).
 * Each hook runs under the row's scope.
 */
export interface LoopRowSpelling {
  /** Runs first, before anything in the row renders: the adapter's own per-row bookkeeping. */
  enter?(row: BindingScope, outside: BindingScope): void
  /** A `.map()` preamble declaration as a per-row local (#2447). */
  preamble(declaration: PreambleValueDeclaration): string
  /** The whole-item-conditional `<!--bf-loop-i:KEY-->` anchor for the key expression `key`. */
  keyAnchor(key: string): string
}

/** A loop row rendered under its own scope. */
export interface LoopRow {
  /** The scope outside the loop, current again once the row is rendered. */
  outside: BindingScope
  /** `outside.enterLoopRow(loop)`: the scope the row rendered under. */
  row: BindingScope
  /** The props the row's bindings newly shadow, each with its root alias (#3314). */
  rootAliases: { name: string; alias: string }[]
  /** One spelled local per preamble declaration, in source order. */
  preamble: string[]
  /** The children, after the key anchor of a whole-item-conditional body. */
  body: string
}

/** The parts of a {@link LoopPlanContext} each adapter spells. */
export type LoopPlanSpelling<Spelled> = Pick<
  LoopPlanContext<Spelled>,
  'resolveLiteralConst' | 'callbackLowering' | 'spellStatic'
>

/**
 * An adapter's wording of the refusals a {@link LoopPlan} decides
 * ({@link DslTemplateAdapter.recordLoopPlanRefusals}).
 */
export interface LoopRefusalSpelling {
  /** The BF104 message for a destructure pattern `param` that no template binds. */
  destructureMessage(param: string): string
  /** The BF104 suggestion. */
  destructureSuggestion: string
  /**
   * BF101 for a source naming a const no template binds: the engine name
   * the shared wording uses ("Jinja", "MiniJinja", …), or the adapter's own
   * recording of it.
   */
  unresolvableConst: string | ((constant: ConstantInfo) => void)
}

/**
 * Whether an expression of the loop's row (its key, children or preamble) reads
 * `name`. String literals and a binding that shadows the name are not reads; an
 * expression that cannot be analyzed counts as one when it spells the name.
 */
function readsName(loop: IRLoop, name: string): boolean {
  const spelled = new RegExp(`(?<![\\w$])${name.replaceAll('$', '\\$')}(?![\\w$])`)
  const reads = (text: string): boolean => {
    if (!spelled.test(text)) return false
    return freeIdentifiers(parseExpression(text))?.has(name) ?? true
  }
  const visit = (value: unknown, field: string): boolean => {
    if (typeof value === 'string') return /^(expr|condition|key|raw|array)$/.test(field) && reads(value)
    if (!value || typeof value !== 'object' || field === 'loc') return false
    const inner = value as { type?: string; param?: string; array?: string }
    // A nested loop that binds the name again reads it only in its source.
    if (inner.type === 'loop' && inner.param === name) return reads(inner.array ?? '')
    return Object.entries(value).some(([k, v]) => visit(v, Array.isArray(value) ? field : k))
  }
  return visit(loop.key, 'key') || visit(loop.children, 'children') || visit(loop.preamble, 'preamble')
}

export abstract class DslTemplateAdapter extends BaseAdapter {
  readonly usesStashSeeds = true
  // ===========================================================================
  // Per-compile state, set at `generate()` entry
  // ===========================================================================

  protected componentName: string = ''
  /**
   * Set by an adapter whose templates render a server component as server
   * output only (`TemplateAdapter.serverComponentsStayOnServer`, #4100).
   */
  serverComponentsStayOnServer = false
  /**
   * Set by an adapter whose render fails on a read of a name it never bound
   * ({@link refuseUnreadableConstReads}).
   */
  protected unboundReadFails = false
  /** The component being compiled is a server component this adapter renders as server output only (#4100). */
  protected serverOnly = false
  /** Diagnostics collected while rendering, merged into `ir.errors` at the end. */
  protected errors: CompilerError[] = []
  /**
   * SolidJS-style props identifier (`function(props: P)`). The spread
   * emission builds a props-object bag from it without re-walking the IR.
   */
  protected propsObjectName: string | null = null
  /**
   * Name of the destructured `...rest` binding (`function X({ ...rest })`),
   * if any. A closed-type rest-expanded attribute's expression is
   * `${restPropsName}.${key}` (`expandSpreadAttribute`, #3057). Stripping
   * this prefix the same way `propsObjectName.` is stripped lets the
   * nullable-optional-props guard recognise it as a bare optional reference
   * instead of falling through to unconditional emission.
   */
  protected restPropsName: string | null = null
  protected propsParams: { name: string; optional: boolean }[] = []
  /** Names bound to the component's own `children` (`childrenPropNames`). */
  private childrenNames: ReadonlySet<string> = new Set()
  /** Props whose declared TS type is boolean (`collectBooleanTypedProps`). */
  protected booleanTypedProps: Set<string> = new Set()
  /** Names (signal getters + props) whose value is a string (`stringValueNamesFor`). */
  protected stringValueNames: Set<string> = new Set()
  /** The declared types a loop row's type is read from (`loopRowType`, #3762). */
  protected declaredTypes: DeclaredValueTypes | null = null
  /**
   * The component's operand typing (`collectOperandTyping`), which the
   * emitters' primitive plans read through the scope at the emission site
   * (`operandTypingAt`, #3824).
   */
  protected operandTyping: OperandTyping = EMPTY_OPERAND_TYPING
  /**
   * Module-scope pure-string consts (`const x = 'literal'`), keyed by name →
   * unescaped value. A className template literal that references such a
   * const (`className={`${x} ${className}`}`) must inline the literal: the
   * const is module-scope, so it never reaches the per-render context.
   */
  protected moduleStringConsts: Map<string, string> = new Map()
  /**
   * (#1922) Local binding names the request-scoped `searchParams()` env
   * signal is imported under (handles `import { searchParams as sp }`). When
   * non-empty the emitter lowers a `<binding>().get(k)` call to a real method
   * call on the per-request `searchParams` reader instead of the generic
   * deref. Read by the top-level ParsedExpr emitter.
   */
  protected _searchParamsLocals: Set<string> = new Set()
  /**
   * Call-lowering matchers active for this component (#2057), read by the
   * top-level emitter. Covers both userland plugins and the compiler's
   * built-in plugins (e.g. `queryHref`, #2042): one uniform path, no per-API
   * branch.
   */
  protected _loweringMatchers: LoweringMatcher[] = []
  /** The component's computed consts, inlined where a template reads them (#3494). */
  protected computedConsts: ComputedConstContext | null = null
  /**
   * Local + module constants from the IR, used by the conditional-spread and
   * `Record<staticKeys, scalar>[propKey]` lowering paths (#textarea /
   * #checkbox): the spread emission resolves a bare local const
   * (`const sizeAttrs = size ? {…} : {}`) to its initializer text.
   */
  protected localConstants: IRMetadata['localConstants'] = []
  /** Each prop's collision-free root alias (#3314), decided once per component. */
  protected rootPropAliases: ReadonlyMap<string, string> = new Map()
  /**
   * The one canonical, position-accurate "names bound by an enclosing loop
   * callback" service (#2482 Stage 2). Every shadow-guard site reads this
   * one threaded, immutable scope: `renderLoop` enters the row with
   * `enterLoopRow` around the loop's children and restores the outer scope
   * by reference afterwards, mirroring `ctx.scope` in `jsx-to-ir.ts`.
   * `IRLoop` structurally satisfies `LoopBindingSource`, so `renderLoop`
   * passes the loop node straight to `enterLoopRow`.
   */
  protected scope: BindingScope = BindingScope.EMPTY
  /**
   * Optional, no-default props that are absent when the caller omits them
   * (`collectNullableOptionalProps`). A bare-reference attribute of one is
   * guarded with the template's presence test, so the attribute drops rather
   * than rendering `attr=""` (Hono-style nullish omission, e.g. textarea's
   * `rows`).
   */
  protected nullableOptionalProps: Set<string> = new Set()
  /** Getters of nullable signals (`collectNullableSignalGetters`, #3304). */
  protected nullableSignalGetters: Set<string> = new Set()
  /** Signals and memos `attrValueMayBeNullish` reads (#3322). */
  protected nullishAttrCtx: NullishAttrContext = { nullableSignals: new Set(), memos: new Map() }
  /**
   * Local alias -> declared/exported name for imported components (#2822,
   * the SSR-side counterpart of #2777's client-JS registry-key fix). A child
   * referenced under an import alias (`import { Foo as Bar }`, `<Bar/>`)
   * must build its cross-template call against the child's own declared
   * name (`Foo`, what `foo.tsx` registers its template as), never the
   * caller-local binding. Read by `childTemplateName`.
   */
  protected importAliases: Map<string, string> = new Map()
  /** Numbers the children captures of a child component that has no slot id. */
  protected childrenCaptureCounter = 0
  /**
   * True while a loop row's children render ({@link renderLoopRow}): a
   * component inside takes the loop-child naming, and a child prop that
   * needs a per-instance value has none to read.
   */
  protected inLoop = false

  // ===========================================================================
  // What each adapter supplies
  // ===========================================================================

  /** The adapter's name in the BF103 imported-loop-child diagnostic ("The Jinja adapter emits …"). */
  protected abstract readonly loopChildDiagnosticName: string
  /**
   * For an adapter that renames reserved names: two source names the
   * renaming turns into one template variable would read the same value, so
   * `generate()` refuses them (#3404). `null` when the adapter renames none.
   */
  protected readonly templateIdentifierSpelling: TemplateIdentifierSpelling | null = null
  /** The names whose value is a string, for `stringValueNames`. */
  protected abstract stringValueNamesFor(ir: ComponentIR): Set<string>
  /**
   * Sets the adapter's own per-compile state. Runs after the shared state
   * above and before any diagnostic or rendering.
   */
  protected resetAdapterState(_ir: ComponentIR): void {}

  /**
   * Whether `name` (a signal getter, prop, local constant or loop binding)
   * holds a string value at `scope`, which picks the template's string
   * concatenation for a JS `+` (`isStringConcatBinary`). A loop row or
   * callback binding of the same name shadows the outer typing; a row field
   * read (`path`: `row.id`) takes the row type's declared field type.
   * `componentProperty`: read as `props.<name>`.
   */
  protected isStringValueNameAt(
    name: string,
    componentProperty = false,
    path: readonly string[] = [],
    scope: BindingScope = this.scope,
  ): boolean {
    return scope.isStringValueName(name, n => this.stringValueNames.has(n), componentProperty, path, this.declaredTypes?.namedFields)
  }

  /** The component's operand typing at `scope` (the emission site's, by default). */
  protected operandTypingAt(scope: BindingScope = this.scope): ScopedOperandTyping {
    return this.operandTyping.at(scope)
  }

  /** {@link planTextChild} at the current scope, over the component's constants. */
  protected textChildPlan(parsed: ParsedExpr): TextChildPlan {
    return planTextChild(parsed, this.operandTypingAt(), this.computedConsts)
  }

  /** {@link splitLiteralValue} at the current scope: a value of a template-literal attribute split into `parts`. */
  protected splitLiteralValue(
    parts: readonly IRTemplatePart[],
    value: Extract<IRTemplatePart, { type: 'expression' }>,
  ): ParsedExpr {
    return splitLiteralValue(parts, value, {
      typing: this.operandTypingAt(),
      computedConsts: this.computedConsts,
      childrenNames: this.childrenNames,
    })
  }

  /** `render()` under `scope`, the current scope restored afterwards. */
  protected renderInScope<T>(scope: BindingScope, render: () => T): T {
    const outer = this.scope
    this.scope = scope
    try {
      return render()
    } finally {
      this.scope = outer
    }
  }

  /**
   * The coercion an arithmetic operand's emitter spells
   * (`arithmeticOperandCoercion`). `isShadowed` is the adapter's scope test
   * at the emission site.
   */
  protected arithmeticCoercion(
    op: string,
    operand: ParsedExpr,
    other: ParsedExpr | undefined,
    isShadowed: (name: string) => boolean,
  ): ArithmeticCoercion {
    return arithmeticOperandCoercion(op, operand, other, this.nullishAttrCtx, isShadowed)
  }

  protected errorSink(): NonPrimitiveEqualitySink {
    return { errors: this.errors, componentName: this.componentName }
  }

  /** {@link planLoop} against the current scope and the component's constants. */
  protected loopPlanFor<Spelled>(loop: IRLoop, spelling: LoopPlanSpelling<Spelled>): LoopPlan<Spelled> {
    return planLoop(loop, { scope: this.scope, localConstants: this.localConstants ?? [], ...spelling })
  }

  /**
   * Record the refusals `plan` decided for `loop`, at the loop's location:
   * BF104 for a destructure pattern no template binds, then BF101 for a
   * source naming a computed const no template binds (#3473). The plan
   * decides; the adapter only words them. A pattern over `Object.values()` /
   * `Object.entries()` / `keys()` is BF104 too: those for-headers bind the
   * param itself, so the pattern would be written into the template.
   */
  protected recordLoopPlanRefusals(loop: IRLoop, plan: LoopPlan<unknown>, spelling: LoopRefusalSpelling): void {
    const loc = loop.loc ?? { file: this.componentName + '.tsx', start: { line: 1, column: 0 }, end: { line: 1, column: 0 } }
    if (plan.destructure === 'unlowerable') {
      this.errors.push({
        code: 'BF104',
        severity: 'error',
        message: spelling.destructureMessage(loop.param),
        loc,
        suggestion: { message: spelling.destructureSuggestion },
      })
    }
    if (plan.destructure === 'lowerable' && (loop.objectIteration || loop.iterationShape === 'keys')) {
      this.errors.push({
        code: 'BF104',
        severity: 'error',
        message: `Loop callback destructures the row of an object or \`keys()\` iteration (\`${loop.param}\`), whose template loop binds a single name.`,
        loc,
        suggestion: {
          // An entries row is a `[key, value]` pair the template loop binds as
          // two names, so naming the whole pair would read the wrong one.
          message:
            loop.objectIteration === 'entries'
              ? 'Bind the key and the value, and read the value\'s fields in the body: `Object.entries(o).map(([k, v]) => <li key={k}>{v.name}</li>)`.'
              : 'Name the row and read its fields in the body: `Object.values(o).map(v => <li>{v.name}</li>)`.',
          escape: [{ kind: 'rewrite' }],
        },
      })
    }
    // An `entries()` row bound to one name: the template loop binds the key and
    // the value apart and no backend builds the pair, so the name would read
    // the value.
    const isEntries = loop.objectIteration === 'entries' || loop.iterationShape === 'entries'
    if (isEntries && !loop.index && plan.destructure === 'none' && readsName(loop, loop.param)) {
      this.errors.push({
        code: 'BF104',
        severity: 'error',
        message: `Loop callback reads an \`entries()\` pair as one value (\`${loop.param}\`), which the template loop does not bind.`,
        loc,
        suggestion: {
          message: 'Destructure the key and the value: `Object.entries(o).map(([k, v]) => <li key={k}>{v}</li>)`.',
          escape: [{ kind: 'rewrite' }],
        },
      })
    }
    const constant = plan.unresolvableConst
    if (!constant) return
    if (typeof spelling.unresolvableConst === 'function') {
      spelling.unresolvableConst(constant)
      return
    }
    this.errors.push({
      code: 'BF101',
      severity: 'error',
      message: `Loop array \`${constant.name}\` is a const (module- or function-scope) computed value (\`${constant.value}\`) that the ${spelling.unresolvableConst} adapter cannot bind as a template variable — only numeric/string-literal locals inline at their use site.`,
      loc,
      suggestion: {
        message:
          'Pre-compute the array server-side and pass it as a prop, or mark the loop position as @client-only so it runs in JS on the client.',
        escape: [{ kind: 'prop-precompute' }, { kind: 'client-directive' }],
      },
    })
  }

  /**
   * A loop row's window (#3473): the row's scope entered around everything
   * that evaluates per row (the preamble locals' initializers, the children,
   * the whole-item-conditional key anchor) and the outer scope restored
   * after. The children render under `inLoop`; the key anchor, after them,
   * does not. The preamble converts first, so a later initializer sees an
   * earlier local, as in the source block.
   *
   * What sits outside the window stays the adapter's: the loop header, the
   * sort, and the filter predicate, which a filter callback's own frame
   * scopes rather than the `.map()` row.
   */
  protected renderLoopRow(loop: IRLoop, spelling: LoopRowSpelling): LoopRow {
    const outside = this.scope
    const rowType = this.declaredTypes ? loopRowType(this.declaredTypes, loop, outside) : null
    const row = outside.enterLoopRow(rowType ? { ...loop, rowType } : loop)
    return this.renderInScope(row, () => {
      spelling.enter?.(row, outside)
      const preamble = (loop.preamble?.declarations ?? []).map(d => spelling.preamble(d))
      const children = this.renderInLoop(() => this.renderChildren(loop.children))
      const body = loop.bodyIsItemConditional && loop.key ? `${spelling.keyAnchor(loop.key)}\n${children}` : children
      return { outside, row, rootAliases: rootPropAliasesForLoop(outside, row, this.rootPropAliases), preamble, body }
    })
  }

  private renderInLoop<T>(render: () => T): T {
    const outer = this.inLoop
    this.inLoop = true
    try {
      return render()
    } finally {
      this.inLoop = outer
    }
  }

  /** The root `if` statement of a component with conditional returns. */
  protected abstract renderIfStatement(ifStmt: IRIfStatement): string
  /** The script registrations the template starts with. */
  protected abstract generateScriptRegistrations(
    ir: ComponentIR,
    scriptBaseName?: string,
    scriptAssets?: string[],
    preloadAssets?: string[],
  ): string
  /**
   * SSR context consumers (`const x = useContext(Ctx)`): seeds each local
   * from the active provider value, or the `createContext` default. The
   * provider side pushes the value via `emitProvider` (#1297).
   */
  protected abstract contextConsumerSeed(ir: ComponentIR): string
  /**
   * Server-read derived seeds (e.g.
   * `createMemo(() => props.value * 10)`), computed in-template from the
   * already-seeded prop/signal vars, mirroring Go's generated child
   * constructor (#1297).
   */
  protected abstract derivedMemoSeed(ir: ComponentIR): string

  /**
   * The statement a `"use client"` component's template starts with, when
   * the adapter renders server components as server output only
   * (`serverComponentsStayOnServer`): it lets the runtime turn the
   * component into a hydration root of its own when a server component's
   * template is rendering it (#4100). Emits no output.
   */
  protected clientRootEntry(_componentName: string): string {
    return ''
  }

  generate(ir: ComponentIR, options?: AdapterGenerateOptions): AdapterOutput {
    const refusal = refuseUnboundModuleReads(ir, this.extension)
    if (refusal) return refusal
    this.resetCompileState(ir)
    this.collectCompileErrors(ir, options)

    const templateBody = ir.root.type === 'if-statement'
      ? this.renderIfStatement(ir.root as IRIfStatement)
      : this.renderNode(ir.root)
    // A server component has no client module of its own, so the fallback
    // registration (`<Name>.client.js`) is skipped; its client children
    // register theirs from their own templates (#4100). An explicit
    // `scriptAssets` list is the host's resolved answer and stays as given.
    const skipFallback = this.serverOnly && options?.scriptAssets === undefined
    const scriptReg = options?.skipScriptRegistration || skipFallback
      ? ''
      : this.generateScriptRegistrations(ir, options?.scriptBaseName, options?.scriptAssets, options?.preloadAssets)
    const ctxSeed = this.contextConsumerSeed(ir)
    const memoSeed = this.derivedMemoSeed(ir)
    const rootEntry = this.serverComponentsStayOnServer && !isServerComponent(ir)
      ? this.clientRootEntry(ir.metadata.componentName)
      : ''
    const template = `${scriptReg}${rootEntry}${ctxSeed}${memoSeed}${templateBody}\n`

    // After the template, so it sees what the lowering already refused.
    refuseUnreadableConstReads(ir, this.errors, this.unboundReadFails
      ? { omitsText: (expr, scope) => planTextDisplay(expr, this.operandTyping.at(scope)) === 'empty' }
      : {})

    if (this.errors.length > 0) {
      ir.errors.push(...this.errors)
    }

    // A DSL template has no JS-style imports / types / default-export
    // sections. The `templatesPerComponent` mode emits one file per
    // component using the raw `template` value; sections are populated for
    // contract uniformity so the compiler never has to string-parse the
    // template.
    return {
      template,
      sections: { imports: '', types: '', component: template, defaultExport: '' },
      extension: this.extension,
    }
  }

  private resetCompileState(ir: ComponentIR): void {
    this.componentName = ir.metadata.componentName
    this.serverOnly = isServerOnlyComponent(ir, this)
    this.propsObjectName = ir.metadata.propsObjectName ?? null
    this.restPropsName = ir.metadata.restPropsName ?? null
    // (#checkbox) Enumerate the props-object pattern's inherited attribute
    // accesses (`props.className`/`id`/`disabled`) into propsParams, before
    // deriving `nullableOptionalProps` below, so a bare optional attribute
    // like `id={props.id}` gets the template's presence guard. This mutates
    // the IR: a harness that serialized it before `generate` doesn't see it.
    augmentInheritedPropAccesses(ir)
    this.childrenNames = childrenPropNames(ir.metadata)
    this.propsParams = ir.metadata.propsParams.map(p => ({ name: p.name, optional: p.optional }))
    this.booleanTypedProps = collectBooleanTypedProps(ir)
    this.localConstants = ir.metadata.localConstants ?? []
    this.rootPropAliases = rootPropAliasNames(ir, this.propsParams.map(p => p.name))
    this.scope = BindingScope.forComponent(this.propsObjectName)
    this.nullableOptionalProps = collectNullableOptionalProps(ir)
    this.stringValueNames = this.stringValueNamesFor(ir)
    const declaredTypes = declaredValueTypes(ir)
    this.declaredTypes = declaredTypes
    this.nullishAttrCtx = {
      ...collectNullishAttrContext(ir),
      declaredNil: expr => declaredValueMayBeNil(declaredTypes, expr, this.scope),
    }
    this.nullableSignalGetters = new Set([
      ...collectNullableSignalGetters(ir),
      ...memberSeededNilSignals(ir, this.declaredTypes, this.scope),
    ])
    this.operandTyping = collectOperandTyping(ir.metadata, { namedFields: this.declaredTypes.namedFields })
    this.moduleStringConsts = collectModuleStringConsts(ir.metadata.localConstants)
    this._searchParamsLocals = searchParamsLocalNames(ir.metadata)
    this._loweringMatchers = prepareLoweringMatchers(ir.metadata)
    this.computedConsts = computedConstContext(ir.metadata, name => this.scope.isBound(name))
    this.importAliases = buildImportAliasMap(ir.metadata.imports ?? [])
    this.childrenCaptureCounter = 0
    this.inLoop = false
    this.errors = []
    this.resetAdapterState(ir)
  }

  private collectCompileErrors(ir: ComponentIR, options?: AdapterGenerateOptions): void {
    const spelling = this.templateIdentifierSpelling
    if (spelling) {
      const propNames = this.propsParams.map(p => p.name)
      this.errors.push(...templateNameCollisionErrors(ir, propNames, spelling.ident, spelling.label, this.componentName))
    }
    // A child component referenced inside a loop body that is imported from
    // a sibling .tsx renders as a cross-template call, which resolves only if
    // the sibling template is registered alongside the parent at render
    // time. Surface it loudly here, unless the caller (e.g. the barefoot
    // CLI) guarantees that every sibling template is registered on the same
    // template instance.
    if (!options?.siblingTemplatesRegistered) {
      this.errors.push(...collectImportedLoopChildComponentErrors(ir, this.componentName, this.loopChildDiagnosticName))
    }
    // `===` / `!==` over an object or array (#3774, #3824 step 8).
    refuseNonPrimitiveStrictEquality(ir, this.operandTyping, this.errorSink())
    refuseSettledSeeds(ir, { ...this.errorSink(), settlements: this.serverValueSettlements })
    refuseUnboundPropsObjectReads(ir, { ...this.errorSink(), settlements: this.serverValueSettlements })
  }
}

/**
 * Getters of signals seeded from a member of a prop whose declared type
 * admits `null` or `undefined` (`type Init = { label?: string }`,
 * `createSignal(initial.label)`): the signal holds the field's JS value, so
 * an attribute bound to it is omitted when that value is nullish, as for any
 * other nullable signal (`collectNullableSignalGetters`).
 */
function memberSeededNilSignals(ir: ComponentIR, types: DeclaredValueTypes, scope: BindingScope): string[] {
  return (ir.metadata.signals ?? [])
    .filter(s => s.parsed?.kind === 'member' && factsOfType(declaredValueType(types, s.parsed, scope)).types.has('nil'))
    .map(s => s.getter)
}
