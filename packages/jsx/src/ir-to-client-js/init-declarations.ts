/**
 * Local-declaration classification + sorted emission for the init body.
 *
 * Splits the orchestrator's analysis-to-emission pipeline into two pure
 * stages:
 *
 *   1. `classifyLocalDeclarations(ctx, graph)` — walks `ctx.localConstants`
 *      and `ctx.localFunctions`, consults the precomputed scope maps, and
 *      returns the buckets the orchestrator needs: init-scope constants,
 *      module-level constants, module-level functions, reactive-data-
 *      dependent props, and the controlled-signal list.
 *
 *   2. `emitSortedDeclarations(lines, ctx, classification)` — builds a
 *      unified `Declaration[]`, runs the dependency-based topological
 *      sort (#508), and emits each declaration via the existing
 *      per-kind emitters.
 *
 * Keeping the split lets `generate-init.ts` read like a pipeline of
 * typed stages rather than an inline cascade of `for`-loops. Byte-
 * identical to the pre-Stage D.2 inline version.
 */

import type {
  ConstantInfo,
  FunctionInfo,
  DestructureDefaultWrite,
  MemoInfo,
  ReferencesGraph,
  ReferenceEdge,
  SignalInfo,
} from '../types.ts'
import { computeDeclarationScopes } from './compute-scope.ts'
import { graphUsedIdentifiers } from './build-references.ts'
import { isModuleLevelReactive, sharedStorageNames } from '../module-scope.ts'
import { getControlledPropName } from './prop-handling.ts'
import { type Declaration, providedNames, sortDeclarations } from './declaration-sort.ts'
import { buildDeclarationEmitLookups, buildDeclarationEmitPlan } from './plan/build-declaration-emit.ts'
import { stringifyDeclarationEmit } from './stringify/declaration-emit.ts'
import type { ClientJsContext } from './types.ts'

export interface ControlledSignal {
  signal: SignalInfo
  propName: string
}

export interface LocalClassification {
  /** Constants routed to init scope — emitted inside the init function. */
  neededConstants: ConstantInfo[]
  /** Constants routed to module scope — emitted at module level. */
  moduleLevelConstants: ConstantInfo[]
  /** Functions routed to init scope — emitted inside the init function. */
  initScopeFunctions: FunctionInfo[]
  /** Functions routed to module scope — emitted at module level. */
  moduleLevelFunctions: FunctionInfo[]
  /** Props referenced anywhere reachable from the emitted init body
   *  (direct identifier match in the reference graph OR transitively
   *  via an init-scope constant's reactive-data scan). */
  neededProps: Set<string>
  /** Signals whose initial value reads a prop — they need a
   *  createEffect to sync with parent updates. */
  controlledSignals: ControlledSignal[]
  /** Signals declared at module scope under `/* @client *​/`. */
  moduleLevelSignals: SignalInfo[]
  /** Memos declared at module scope under `/* @client *​/`. */
  moduleLevelMemos: MemoInfo[]
}

export function classifyLocalDeclarations(
  ctx: ClientJsContext,
  graph: ReferencesGraph,
): LocalClassification {
  const usedIdentifiers = graphUsedIdentifiers(graph)
  const { constantScope, functionScope } = computeDeclarationScopes(ctx, graph)
  // The module-scope replica declares these at module level, from the value
  // its own scope evaluates (#3932).
  const sharedNames = sharedStorageNames(ctx.moduleScopeReplica, usedIdentifiers)

  const neededProps = new Set<string>()
  const neededConstants: ConstantInfo[] = []
  const moduleLevelConstants: ConstantInfo[] = []
  for (const constant of ctx.localConstants) {
    const scope = constantScope.get(constant.name)
    if (scope === 'skip') continue
    if (scope === 'module') {
      if (!sharedNames.has(constant.name)) moduleLevelConstants.push(constant)
      continue
    }
    // scope === 'init'
    neededConstants.push(constant)
    addConstantPropRefsToSet(constant, ctx, graph, neededProps)
  }

  for (const id of usedIdentifiers) {
    if (ctx.propsParams.some(p => p.name === id)) {
      neededProps.add(id)
    }
  }

  const moduleLevelFunctions: FunctionInfo[] = []
  const initScopeFunctions: FunctionInfo[] = []
  for (const fn of ctx.localFunctions) {
    const scope = functionScope.get(fn.name)
    if (scope === 'module') moduleLevelFunctions.push(fn)
    else if (scope === 'init') initScopeFunctions.push(fn)
  }

  const controlledSignals: ControlledSignal[] = []
  const moduleLevelSignals: SignalInfo[] = []
  const moduleLevelMemos: MemoInfo[] = []
  for (const signal of ctx.signals) {
    if (isModuleLevelReactive(signal)) {
      moduleLevelSignals.push(signal)
      continue
    }
    const controlledPropName = getControlledPropName(signal)
    if (controlledPropName) {
      controlledSignals.push({ signal, propName: controlledPropName })
    }
  }
  for (const memo of ctx.memos) {
    if (isModuleLevelReactive(memo)) {
      moduleLevelMemos.push(memo)
    }
  }

  return {
    neededConstants,
    moduleLevelConstants,
    initScopeFunctions,
    moduleLevelFunctions,
    neededProps,
    controlledSignals,
    moduleLevelSignals,
    moduleLevelMemos,
  }
}

/** The init-scope declarations in the order their initializers run. */
export function orderInitDeclarations(
  ctx: ClientJsContext,
  classification: LocalClassification,
  graph: ReferencesGraph,
): Declaration[] {
  const { neededConstants, initScopeFunctions, controlledSignals } = classification
  const declarations: Declaration[] = []

  for (const constant of neededConstants) {
    declarations.push({
      kind: 'constant',
      info: constant,
      sourceIndex: constant.loc.start.line,
    })
  }

  for (const fn of initScopeFunctions) {
    declarations.push({
      kind: 'function',
      info: fn,
      sourceIndex: fn.loc.start.line,
    })
  }

  for (const signal of ctx.signals) {
    if (isModuleLevelReactive(signal)) continue
    const controlled = controlledSignals.find(c => c.signal === signal)
    declarations.push({
      kind: 'signal',
      info: signal,
      controlledPropName: controlled?.propName ?? null,
      sourceIndex: signal.loc.start.line,
    })
  }

  for (const memo of ctx.memos) {
    if (isModuleLevelReactive(memo)) continue
    declarations.push({
      kind: 'memo',
      info: memo,
      sourceIndex: memo.loc.start.line,
    })
  }

  const declNameSet = new Set<string>()
  for (const decl of declarations) {
    for (const name of providedNames(decl)) {
      declNameSet.add(name)
    }
  }

  const patternEdges = defaultPatternOrderEdges(ctx.destructureDefaultWrites, declNameSet)
  const ordering = patternEdges.length ? { ...graph, edges: [...graph.edges, ...patternEdges] } : graph
  return sortDeclarations(declarations, declNameSet, ordering)
}

/** A dependency of one default (such as a helper) must not push it past the
 * next binding. The split declarations still evaluate as one pattern. */
function defaultPatternOrderEdges(
  writes: readonly DestructureDefaultWrite[] | undefined, declared: ReadonlySet<string>,
): ReferenceEdge[] {
  const edges: ReferenceEdge[] = []
  for (const { bodyBindings } of writes ?? []) {
    const retained = bodyBindings?.filter(name => declared.has(name)) ?? []
    for (let i = 1; i < retained.length; i++) {
      edges.push({ from: { kind: 'constant', name: retained[i]! }, to: retained[i - 1]!, context: 'init-body' })
    }
  }
  return edges
}

/** Emit the init-scope declarations in dependency-sorted order (#508). */
export function emitSortedDeclarations(
  lines: string[],
  ctx: ClientJsContext,
  classification: LocalClassification,
  graph: ReferencesGraph,
): void {
  const sorted = orderInitDeclarations(ctx, classification, graph)
  const lookups = buildDeclarationEmitLookups(ctx, classification.controlledSignals)

  let emittedAny = false
  for (const decl of sorted) {
    const plan = buildDeclarationEmitPlan(decl, ctx, lookups)
    stringifyDeclarationEmit(lines, plan)
    emittedAny = true
  }
  if (emittedAny) lines.push('')
}

/**
 * Collect prop names referenced by a constant's initializer into `out`.
 *
 * Two complementary sources, both AST/graph-backed:
 *   1. `constant.freeIdentifiers ∩ graph.propNames` — catches bare prop
 *      references (destructured-prop form).
 *   2. `propsObjectName.xxx` member access — not visible through
 *      `freeIdentifiers` (the analyzer intentionally skips member
 *      properties). We still need this regex to catch the case where
 *      the user writes `props.someName`, especially for names that
 *      were missed by `extractPropsFromType` (e.g. inherited HTML
 *      attrs). `children` is excluded as it is not a hydratable prop.
 *
 * Pre-Stage E.3 this was routed through `valueReferencesReactiveData`
 * in `prop-handling.ts`, which did a regex scan per prop — O(|props|
 * × |body|). The freeIdentifiers path here is O(|freeIds|) and AST-
 * backed, so the common case stops being a regex loop.
 */
export function addConstantPropRefsToSet(
  constant: ConstantInfo,
  ctx: ClientJsContext,
  _graph: ReferencesGraph,
  out: Set<string>,
): void {
  if (!constant.value) return
  // Iterate `propsParams` in source order so the insertion order into
  // `out` matches the pre-Stage E.3 behaviour — which downstream
  // `emitPropsExtraction` relies on for prop destructure line order.
  //
  // Strict identifier check via the AST-derived `freeIdentifiers` set
  // (#1267). Member-access tail names (e.g. the `className` in
  // `props.className`) are not free identifiers and are picked up
  // separately by the `propsObjectName.<tail>` regex below.
  if (constant.freeIdentifiers) {
    for (const prop of ctx.propsParams) {
      if (constant.freeIdentifiers.has(prop.name)) {
        out.add(prop.name)
      }
    }
  }
  if (ctx.propsObjectName) {
    const re = new RegExp(`\\b${ctx.propsObjectName}\\.(\\w+)`, 'g')
    let match: RegExpExecArray | null
    while ((match = re.exec(constant.value)) !== null) {
      if (match[1] !== 'children') out.add(match[1])
    }
  }
}
