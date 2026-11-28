/**
 * Per-template bindings for inlined consts (#4021).
 *
 * The CSR template lambda runs at module scope, so it cannot read a
 * component's (or a relocated module's) const by name: each read is
 * substituted with the const's resolved value. For a value that is a
 * primitive this is invisible. For an initializer that creates a new value
 * each time it runs (`{ k: 'v' }`, `mk()`, `new Date(0)`, `Math.random()`)
 * it is not: two reads in one template evaluation see two objects, or two
 * samples, where the server evaluates the declaration once.
 *
 * Such a const (`ConstantInfo.freshPerEvaluation`, decided in Phase 1) is
 * instead bound once per template evaluation: the template body is wrapped
 * in `((__bf_const_B) => \`…\`)(<value>)`, every read of `B` inside it is
 * substituted with `__bf_const_B`, and `<value>` is exactly what a read of
 * `B` at the top of the template substitutes to, so the value is the one
 * main spliced at a top-level read. Only consts the template actually reads
 * are bound; a read the template leaves to init (an unsafe expression)
 * never counts as one. The parameter's spelling avoids every `__bf_` name of
 * the source file (`IRMetadata.generatedNameSpellings`), so no source
 * binding can capture it. A const whose initializer reads another fresh
 * const is left to the splice (`freshValueCarriers`).
 */

import type { ConstantInfo, FunctionInfo, MemoInfo, ParamInfo, SignalInfo } from '../types.ts'
import type { CsrEnv, CsrSubstitution } from './csr-substitute.ts'
import { interp, templateLiteralMarkup, withOuterBindings } from './safe-html.ts'
import { templatePropBindings, type TemplatePropBinding } from '../props-binding.ts'

/** The parts of a component's context the binding decision reads. */
export interface TemplateBindingSources {
  readonly localConstants: readonly ConstantInfo[]
  readonly signals: readonly SignalInfo[]
  readonly memos: readonly MemoInfo[]
  readonly generatedNameSpellings?: ReadonlySet<string>
  /** Absent in a hand-built context: no prop is bound. */
  readonly propsParams?: readonly ParamInfo[]
  readonly propsObjectName?: string | null
  readonly localFunctions?: readonly FunctionInfo[]
}

/**
 * The consts a template binds once instead of splicing at each read. A name
 * qualifies only when every const declared with it (a module const and a
 * component const may share one) is a plain, unwritten declaration whose
 * initializer evaluates to a fresh value, and reads nothing that carries
 * another fresh value (`readsFreshValue`).
 */
function templateBoundConstNames(sources: TemplateBindingSources): Set<string> {
  const fresh = new Set<string>()
  const excluded = new Set<string>()
  const carriers = freshValueCarriers(sources)
  for (const c of sources.localConstants) {
    const bindable = c.freshPerEvaluation && !c.mutatedAfterDeclaration && !c.isJsx && !c.isJsxFunction && !c.systemConstructKind
      && !readsAny(c.freeIdentifiers, carriers)
    if (bindable) fresh.add(c.name)
    else excluded.add(c.name)
  }
  for (const name of excluded) fresh.delete(name)
  return fresh
}

/**
 * The names whose substituted value carries a fresh value of its own: a
 * fresh const that is not a function literal, and, to a fixpoint, any const,
 * signal or memo whose initializer reads one (a function literal included,
 * since its call evaluates what it reads).
 *
 * A const that reads such a name is not bound (#4021). The substituted value
 * of `const B = { a: A }` is chain-closed (`{ a: Math.random() }`), so binding
 * `B` would still sample `A` separately from `A`'s own binding: `A === B.a`
 * would stay false while looking bound. Leaving `B` spliced keeps main's
 * behaviour for that shape (the `module-const-alias-identity` limitation).
 * A fresh function literal itself carries nothing: calling a second copy of
 * `() => ({ k: V })` gives what the first gives.
 */
function freshValueCarriers(sources: TemplateBindingSources): Set<string> {
  const carriers = new Set<string>()
  const reads: Array<[string, ReadonlySet<string> | undefined]> = []
  for (const c of sources.localConstants) {
    if (c.freshPerEvaluation && !c.isFunctionValue) carriers.add(c.name)
    reads.push([c.name, c.freeIdentifiers])
  }
  for (const s of sources.signals) reads.push([s.getter, s.initialFreeIdentifiers])
  for (const m of sources.memos) reads.push([m.name, m.computationFreeIdentifiers])
  let grew = true
  while (grew) {
    grew = false
    for (const [name, freeIdentifiers] of reads) {
      if (carriers.has(name) || !readsAny(freeIdentifiers, carriers)) continue
      carriers.add(name)
      grew = true
    }
  }
  return carriers
}

function readsAny(names: ReadonlySet<string> | undefined, of: ReadonlySet<string>): boolean {
  if (!names) return false
  for (const name of names) {
    if (of.has(name)) return true
  }
  return false
}

/**
 * Which consts a template binds, the spellings their parameters avoid, and
 * the parameter props it binds outside them (`templatePropBindings`, #3980).
 */
export interface TemplateBindingPlan {
  readonly names: ReadonlySet<string>
  readonly reserved: ReadonlySet<string>
  readonly props: readonly TemplatePropBinding[]
  /**
   * The bound props a const, memo or signal seed names: the template reads
   * one through that name's substituted text, which no emitted expression's
   * free identifiers report.
   */
  readonly propReaders: ReadonlySet<string>
  /**
   * The bound consts every declaration of which is a module const. A
   * parameter prop's default can read one (and nothing the body declares),
   * so its binding wraps the prop bindings and a default reads it.
   */
  readonly moduleNames: ReadonlySet<string>
}

export function templateBindingPlan(sources: TemplateBindingSources): TemplateBindingPlan {
  const reserved = sources.generatedNameSpellings ?? new Set<string>()
  const props = sources.propsParams
    ? templatePropBindings({
      propsObjectName: sources.propsObjectName ?? null,
      propsParams: sources.propsParams,
      signals: sources.signals,
      memos: sources.memos,
      localFunctions: sources.localFunctions ?? [],
      localConstants: sources.localConstants,
    }, reserved)
    : []
  const names = templateBoundConstNames(sources)
  const moduleNames = new Set([...names].filter(name => sources.localConstants.every(c => c.name !== name || c.isModule)))
  return { names, reserved, props, propReaders: substitutedPropReaders(sources, props), moduleNames }
}

/**
 * The props of `props` a component-scope const, a memo or a signal seed
 * names. A const whose free identifiers were not recorded counts as reading
 * every one.
 */
function substitutedPropReaders(sources: TemplateBindingSources, props: readonly TemplatePropBinding[]): Set<string> {
  const readers = new Set<string>()
  if (props.length === 0) return readers
  const sets: Array<ReadonlySet<string> | undefined> = [
    ...sources.localConstants.filter(c => !c.isModule).map(c => c.freeIdentifiers),
    ...sources.memos.map(m => m.computationFreeIdentifiers),
    ...sources.signals.map(s => s.initialFreeIdentifiers),
  ]
  for (const p of props) {
    if (sets.some(names => !names || names.has(p.name))) readers.add(p.name)
  }
  return readers
}

/** The bindings one template evaluation declares, and which of them it reads. */
export interface TemplateConstBindings {
  /** Parameter name → the value it is bound to, in binding order. */
  readonly values: ReadonlyMap<string, string>
  /** The parameters a substituted (and emitted) expression reads. */
  readonly read: Set<string>
  /** The prop parameters the plan may bind (`TemplatePropBinding.param`). */
  readonly propParams: ReadonlySet<string>
  /**
   * Each bindable prop's parameter by the prop's name, for a read the
   * template splices as Phase-1 text instead of substituting (a loop row's
   * preamble, `notePropReads`).
   */
  readonly propParamOf: ReadonlyMap<string, string>
  /** The parameters of module consts (`TemplateBindingPlan.moduleNames`). */
  readonly moduleParams: ReadonlySet<string>
}

/** Bindings for a template that binds no const, to record its prop reads. */
export function propOnlyBindings(plan: TemplateBindingPlan): TemplateConstBindings | undefined {
  if (plan.props.length === 0) return undefined
  return { values: new Map(), read: new Set(), ...propParamsOf(plan), moduleParams: new Set() }
}

function propParamsOf(plan: TemplateBindingPlan): Pick<TemplateConstBindings, 'propParams' | 'propParamOf'> {
  return { propParams: new Set(plan.props.map(p => p.param)), propParamOf: new Map(plan.props.map(p => [p.name, p.param])) }
}

/**
 * Re-point each bindable const of `env` at a parameter. `valueOf` gives the
 * value a top-level read of the const substitutes to, or null when the
 * template cannot evaluate it (the const keeps its spliced substitution).
 */
export function bindTemplateConsts(
  env: CsrEnv,
  plan: TemplateBindingPlan,
  valueOf: (name: string) => string | null,
): { env: CsrEnv; bindings: TemplateConstBindings } {
  const { names, reserved } = plan
  const values = new Map<string, string>()
  const moduleParams = new Set<string>()
  const substitutions = new Map<string, CsrSubstitution>(env.substitutions)
  for (const name of names) {
    const sub = env.substitutions.get(name)
    if (!sub || sub.kind !== 'identifier') continue
    const value = valueOf(name)
    if (value === null) continue
    const param = freshParamName(name, reserved, values)
    values.set(param, value)
    if (plan.moduleNames.has(name)) moduleParams.add(param)
    substitutions.set(name, { kind: 'identifier', replacement: param, freeIdentifiers: new Set([param]) })
  }
  return { env: { ...env, substitutions }, bindings: { values, read: new Set(), ...propParamsOf(plan), moduleParams } }
}

/**
 * `__bf_const_<name>`, suffixed until it is no spelling of the source file
 * (`reserved`, which covers every source binding and reference that could
 * capture or shadow it) and no parameter already chosen. Every other name the
 * compiler generates into a template has a different prefix.
 */
function freshParamName(name: string, reserved: ReadonlySet<string>, chosen: ReadonlyMap<string, string>): string {
  const base = `__bf_const_${name}`
  let param = base
  for (let n = 1; reserved.has(param) || chosen.has(param); n++) param = `${base}_${n}`
  return param
}

/** Record the bound parameters an emitted expression reads. */
export function noteBindingReads(freeIdentifiers: ReadonlySet<string>, bindings: TemplateConstBindings | undefined): void {
  if (!bindings) return
  for (const name of freeIdentifiers) {
    if (bindings.values.has(name) || bindings.propParams.has(name)) bindings.read.add(name)
  }
}

/**
 * Record the bound props among `names`, source-level prop names a text the
 * template splices verbatim reads: Phase 1 spelled each such read as the
 * prop's parameter (`templateText`), which no substitution walk reports.
 */
export function notePropReads(names: Iterable<string>, bindings: TemplateConstBindings | undefined): void {
  if (!bindings) return
  for (const name of names) {
    const param = bindings.propParamOf.get(name)
    if (param) bindings.read.add(param)
  }
}

/** A template expression's text and the free identifiers it reads. */
export interface TemplateValue {
  readonly text: string
  readonly freeIdentifiers: ReadonlySet<string>
}

/**
 * Wrap a template body in the bindings it reads: its per-evaluation consts
 * (#4021) and its parameter props (#3980). Returned unchanged when it reads
 * none, so a template without either is byte-identical.
 *
 * A prop is read when an emitted expression names its parameter
 * (`bindings.read`) or a const, memo or signal seed names it
 * (`propReaders`), and so is each earlier bound prop its default reads. Each
 * prop value is a template expression (`valueOf`, with bound consts read
 * through their parameters), evaluated in parameter order; a value the
 * template cannot evaluate reads the bare prop. A later value reads an
 * earlier one through its parameter: a nested binding per prop.
 *
 * With a prop bound, the consts split around the prop bindings: a module
 * const (`moduleParams`), the only kind a default can name, binds outside
 * them, so two defaults and a markup read of `const shared = ['x']` see one
 * array; a component const, which can read a prop, binds inside them.
 */
export function wrapTemplateBindings(
  templateHtml: string,
  plan: TemplateBindingPlan | undefined,
  bindings: TemplateConstBindings | undefined,
  valueOf: (value: string) => TemplateValue | null,
): string {
  if (!bindings) return templateHtml
  const props = plan ? readProps(plan, bindings) : []
  if (props.length === 0) return wrapParams(templateHtml, bindings, () => true)
  const inner = wrapParams(templateHtml, bindings, param => !bindings.moduleParams.has(param))
  const withProps = props.reduceRight((body, p) => {
    const value = valueOf(p.value)
    if (value) noteBindingReads(value.freeIdentifiers, bindings)
    return interp(withOuterBindings([p.param], [value?.text ?? p.base], templateLiteralMarkup(body)))
  }, inner)
  return wrapParams(withProps, bindings, param => bindings.moduleParams.has(param))
}

/** The bound props the template reads, in parameter order. */
function readProps(plan: TemplateBindingPlan, bindings: TemplateConstBindings): TemplatePropBinding[] {
  const needed = new Set<string>()
  for (const p of [...plan.props].reverse()) {
    if (!needed.has(p.name) && !plan.propReaders.has(p.name) && !bindings.read.has(p.param)) continue
    needed.add(p.name)
    for (const name of p.earlier) needed.add(name)
  }
  return plan.props.filter(p => needed.has(p.name))
}

/** Wrap `body` in the read const parameters `include` keeps, in one binding. */
function wrapParams(body: string, bindings: TemplateConstBindings, include: (param: string) => boolean): string {
  const params = [...bindings.values.keys()].filter(param => bindings.read.has(param) && include(param))
  if (params.length === 0) return body
  const values = params.map(param => bindings.values.get(param)!)
  return interp(withOuterBindings(params, values, templateLiteralMarkup(body)))
}
