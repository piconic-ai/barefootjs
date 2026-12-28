/**
 * Build a `ReferencesGraph` (see `packages/jsx/src/types.ts`) for a
 * component from its `ClientJsContext` plus the IR root.
 *
 * Replaces the three ad-hoc extraction passes
 * (`collectUsedIdentifiers` / `collectUsedFunctions` /
 * `collectIdentifiersFromIRTree`) that `generate-init.ts` used to run
 * inline. Callers derive the facts they need via pure queries on the
 * returned graph:
 *
 *   usedIdentifiers           = edges not tagged 'assignment-target',
 *                               unioned over `.to`
 *   usedFunctions             = edges tagged 'event-handler',
 *                               unioned over `.to`
 *   initStmtAssignedIdents    = edges tagged 'assignment-target',
 *                               unioned over `.to`
 *   functionReferences(name)  = edges whose `from.kind === 'function'`
 *                               and `from.name === name`
 *
 * Byte-identical invariant: edges are emitted in the exact same order
 * that the pre-#1021 composition of `collectUsedIdentifiers` +
 * `collectUsedFunctions` + `collectIdentifiersFromIRTree` + the init
 * statement merge produced, so that the `Set` derived from `.to` has
 * the same insertion order — which `emitPropsExtraction` relies on for
 * deterministic prop destructure line ordering.
 *
 * Stage B of issue #1021 — analysis-on-IR refactor.
 */

import type {
  FunctionInfo,
  IRLoopChildComponent,
  IRNode,
  ReferenceContext,
  ReferenceEdge,
  ReferenceSource,
  ReferencesGraph,
} from '../types.ts'
import { preambleAnalysisText, type ConstantInfo } from '../types.ts'
import type { IRVisitor as WalkerVisitor } from './walker.ts'
import { attrValueToString } from './utils.ts'
import type { ClientJsContext } from './types.ts'
import { usedReplicaDeclarations, type ModuleScopeReplica } from '../module-scope.ts'
import {
  addReferencedNames,
  addReferencedTemplateNames,
  extractIdentifiers,
  isKeywordOrGlobal,
  scanReceiverMembers,
  type ReferenceFacts,
} from './identifiers.ts'
import { walkIR } from './walker.ts'
import { signalSecondBinding } from '../signal-initializer.ts'

// All non-declaration edge origins share a single null source — no
// query on the graph distinguishes them on read today. Stage E
// simplification of the pre-Stage E `'component-root'`, `'effect'`,
// `'on-mount'`, `'init-statement'` kinds which were populated but
// never queried. See issue #1021 Stage E reassessment.
const ROOT_SOURCE: ReferenceSource | null = null
const BARE_IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/

export function buildReferencesGraph(ctx: ClientJsContext, irRoot: IRNode): ReferencesGraph {
  const edges: ReferenceEdge[] = []
  const declaredNames = new Set<string>()
  const propNames = new Set<string>()

  for (const c of ctx.localConstants) declaredNames.add(c.name)
  for (const f of ctx.localFunctions) declaredNames.add(f.name)
  for (const s of ctx.signals) {
    declaredNames.add(s.getter)
    const second = signalSecondBinding(s)
    if (second) declaredNames.add(second)
  }
  for (const m of ctx.memos) declaredNames.add(m.name)
  for (const p of ctx.propsParams) {
    declaredNames.add(p.name)
    propNames.add(p.name)
  }
  if (ctx.propsObjectName) {
    declaredNames.add(ctx.propsObjectName)
    propNames.add(ctx.propsObjectName)
  }

  const reader = referenceFacts(ctx)

  const addExprEdges = (
    from: ReferenceSource | null,
    expr: string,
    context: ReferenceContext,
  ): void => {
    const names = new Set<string>()
    addReferencedNames(expr, reader, names)
    for (const name of names) edges.push({ from, to: name, context })
  }

  const addTemplateEdges = (
    from: ReferenceSource | null,
    template: string,
    context: ReferenceContext,
  ): void => {
    const names = new Set<string>()
    addReferencedTemplateNames(template, reader, names)
    for (const name of names) edges.push({ from, to: name, context })
  }

  // ============================================================================
  // Phase 1 — mirror `collectUsedIdentifiers` in identifiers.ts verbatim order.
  // Each block is annotated with the equivalent lines in the old function so
  // future drift between the two is easy to catch during review.
  // ============================================================================

  // identifiers.ts L79-83
  for (const elem of ctx.interactiveElements) {
    for (const event of elem.events) {
      addExprEdges(ROOT_SOURCE, event.handler, 'init-body')
    }
  }

  // identifiers.ts L85-87
  for (const elem of ctx.dynamicElements) {
    addExprEdges(ROOT_SOURCE, elem.expression, 'template-closure')
  }

  // identifiers.ts L89-93
  for (const elem of ctx.conditionalElements) {
    addExprEdges(ROOT_SOURCE, elem.condition, 'template-closure')
    addTemplateEdges(ROOT_SOURCE, elem.whenTrueHtml, 'template-closure')
    addTemplateEdges(ROOT_SOURCE, elem.whenFalseHtml, 'template-closure')
  }

  // identifiers.ts L95-105
  for (const elem of ctx.clientOnlyConditionals) {
    addExprEdges(ROOT_SOURCE, elem.condition, 'template-closure')
    addTemplateEdges(ROOT_SOURCE, elem.whenTrueHtml, 'template-closure')
    addTemplateEdges(ROOT_SOURCE, elem.whenFalseHtml, 'template-closure')
    for (const event of elem.whenTrue.events) {
      addExprEdges(ROOT_SOURCE, event.handler, 'init-body')
    }
    for (const event of elem.whenFalse.events) {
      addExprEdges(ROOT_SOURCE, event.handler, 'init-body')
    }
  }

  // No identifiers.ts precedent — `clientOnlyElements` (Slot unification
  // Step B) postdates the file this phase mirrors. A `/* @client */`
  // expression's Phase 3 IR-walk visitor below deliberately adds no edge
  // at all (never mind which context) so a referenced name isn't
  // misclassified as template-reachable; without a substitute edge here,
  // a prop used ONLY inside such an expression never reaches
  // `neededProps` (`analyzeClientNeeds`/`init-declarations.ts`), so
  // `emitPropsExtraction` never binds it and the emitted `createEffect`
  // reads an unbound identifier — a real `ReferenceError` at hydrate,
  // not a hypothetical (#2634). `'init-body'` is the same context an
  // event handler's identifiers use (few lines up) — correct here for
  // the same reason: the expression runs in `initX`'s scope, never the
  // template closure.
  for (const elem of ctx.clientOnlyElements) {
    addExprEdges(ROOT_SOURCE, elem.expression, 'init-body')
  }

  // identifiers.ts L107-135
  for (const elem of ctx.loopElements) {
    addExprEdges(ROOT_SOURCE, elem.array, 'template-closure')
    addTemplateEdges(ROOT_SOURCE, elem.template, 'template-closure')
    for (const handler of elem.childEventHandlers) {
      addExprEdges(ROOT_SOURCE, handler, 'init-body')
    }
    if (elem.childComponent) {
      for (const prop of elem.childComponent.props) {
        const v = attrValueToString(prop.value)
        if (v) addExprEdges(ROOT_SOURCE, v, 'template-closure')
      }
    }
    if (elem.nestedComponents) {
      for (const comp of elem.nestedComponents) {
        for (const prop of comp.props) {
          const v = attrValueToString(prop.value)
          if (v) addExprEdges(ROOT_SOURCE, v, 'template-closure')
        }
      }
    }
    if (elem.filterPredicate) addExprEdges(ROOT_SOURCE, elem.filterPredicate.raw, 'template-closure')
    if (elem.sortComparator) addExprEdges(ROOT_SOURCE, elem.sortComparator.raw, 'template-closure')
    if (elem.preamble) addExprEdges(ROOT_SOURCE, preambleAnalysisText(elem.preamble), 'template-closure')
    // flatMap descriptor bodies (`elem.flatMapClient`) are NOT traced here:
    // the rendered body embeds leaf HTML template literals, and the regex
    // identifier extractor would turn tag/attr names into false-positive
    // edges. The Phase 3 loop visitor traces the same content structurally
    // (js segments via `preambleAnalysisText`, leaf attrs/keys/interpolations
    // via `walkIR` on `flatMapCallback` segments) — that's what keeps
    // `const maxTags = _p.maxTags` in the extracted props.
    for (const attr of elem.bindings.reactiveAttrs) {
      addExprEdges(ROOT_SOURCE, attr.expression, 'template-closure')
    }
    // Ref callbacks must reach the reachability graph or the user's
    // `const fn = ...` declaration gets stripped as dead code (#1244).
    for (const ref of elem.bindings.refs) {
      addExprEdges(ROOT_SOURCE, ref.callback, 'init-body')
    }
  }

  // identifiers.ts L137-139
  for (const signal of ctx.signals) {
    // An async factory's declaration is its whole call (`createQuery(fn,
    // options)`, #3165): the request function's reads are dependencies too.
    addExprEdges({ kind: 'signal', name: signal.getter }, signal.factory?.argsText ?? signal.initialValue, 'init-body')
  }

  // identifiers.ts L141-143
  for (const memo of ctx.memos) {
    addExprEdges({ kind: 'memo', name: memo.name }, memo.computation, 'init-body')
  }

  // identifiers.ts L145-147
  for (const effect of ctx.effects) {
    addExprEdges(ROOT_SOURCE, effect.body, 'init-body')
  }

  // identifiers.ts L149-151
  for (const onMount of ctx.onMounts) {
    addExprEdges(ROOT_SOURCE, onMount.body, 'init-body')
  }

  // identifiers.ts L153-155
  for (const elem of ctx.refElements) {
    addExprEdges(ROOT_SOURCE, elem.callback, 'init-body')
  }

  // identifiers.ts L157-164 — conditional ref callbacks (top-level)
  for (const elem of ctx.conditionalElements) {
    for (const ref of elem.whenTrue.refs) {
      addExprEdges(ROOT_SOURCE, ref.callback, 'init-body')
    }
    for (const ref of elem.whenFalse.refs) {
      addExprEdges(ROOT_SOURCE, ref.callback, 'init-body')
    }
  }

  // identifiers.ts L166-173 — client-only conditional ref callbacks
  for (const elem of ctx.clientOnlyConditionals) {
    for (const ref of elem.whenTrue.refs) {
      addExprEdges(ROOT_SOURCE, ref.callback, 'init-body')
    }
    for (const ref of elem.whenFalse.refs) {
      addExprEdges(ROOT_SOURCE, ref.callback, 'init-body')
    }
  }

  // identifiers.ts L175-177
  for (const fn of ctx.localFunctions) {
    addFunctionEdges({ kind: 'function', name: fn.name }, fn, reader, edges)
  }

  // identifiers.ts L179-181
  addConstantEdges(ctx.localConstants, ctx.propsObjectName, edges)


  // identifiers.ts L183-185
  for (const child of ctx.childInits) {
    addExprEdges(ROOT_SOURCE, child.propsExpr, 'template-closure')
  }

  // identifiers.ts L187-189
  for (const attr of ctx.reactiveAttrs) {
    addExprEdges(ROOT_SOURCE, attr.expression, 'template-closure')
  }
  for (const elem of ctx.restAttrElements) {
    if (elem.live) addExprEdges(ROOT_SOURCE, elem.source, 'template-closure')
  }

  // identifiers.ts L191-194
  for (const provider of ctx.providerSetups) {
    addExprEdges(ROOT_SOURCE, provider.contextName, 'init-body')
    addExprEdges(ROOT_SOURCE, provider.valueExpr, 'init-body')
  }

  // ============================================================================
  // Phase 2 — bare event-handler names. Mirrors `collectUsedFunctions`.
  // Emitted as additional `event-handler` edges AFTER the init-body edges
  // above so that `graphUsedFunctions` is the tighter query surface for
  // `emitPropsEventHandlers`. These names are already covered in phase 1
  // via `extractIdentifiers`, so the relative order of `to`-values in
  // `graphUsedIdentifiers` is unchanged.
  // ============================================================================

  for (const elem of ctx.interactiveElements) {
    for (const event of elem.events) {
      if (BARE_IDENT_RE.test(event.handler)) {
        edges.push({ from: ROOT_SOURCE, to: event.handler, context: 'event-handler' })
      }
    }
  }

  // ============================================================================
  // Phase 3 — IR tree walk, mirrors `collectIdentifiersFromIRTree`. Catches
  // identifiers in ANY context (nested component props, loop children,
  // conditional branches, provider value props, …). Stage B keeps the walk
  // as a safety net so new JSX patterns do not silently break; Stage C+
  // folds these contexts into first-class edge emitters as the IR node
  // shapes tighten.
  // ============================================================================

  const visitor: WalkerVisitor<null> = {
    element: ({ node: el, descend }) => {
      for (const attr of el.attrs) {
        // `/* @client */` attrs route through `reactiveAttrs` (an
        // init-body createEffect), not the template closure — the
        // SSR template skips them entirely. Mirrors the JSX-child
        // `clientOnly` carve-out below so usage-aware diagnostics
        // (BF060/BF061) don't false-positive against them.
        if (attr.clientOnly) continue
        // Only `expression` / `template` / `spread` variants carry a runtime
        // expression worth tracing; literals and boolean attrs reference no
        // identifiers. `attrValueToString` returns null for the latter.
        const v = attrValueToString(attr.value)
        if (v && attr.value.kind !== 'literal') addExprEdges(ROOT_SOURCE, v, 'template-closure')
      }
      for (const ev of el.events) addExprEdges(ROOT_SOURCE, ev.handler, 'init-body')
      // A `ref` callback runs in `initX`'s closure, same context as an event
      // handler — not the template closure. Without this edge, a ref inside
      // a loop nested past the top level (`elem.innerLoops`, never walked by
      // Phase 1's dedicated ref traces) is invisible to reachability, so
      // `computeDeclarationScopes` (compute-scope.ts) drops its declaration
      // as dead code while the emitter still emits the call site (#2750).
      if (el.ref) addExprEdges(ROOT_SOURCE, el.ref, 'init-body')
      descend()
    },
    component: ({ node: c, descend, descendJsxChildren }) => {
      for (const prop of c.props) {
        // `/* @client */` props are stripped from `renderChild` and
        // populated via `initChild`'s getter — the value lives in
        // init scope, not template scope, so no template-closure
        // edge.
        if (prop.clientOnly) continue
        const v = attrValueToString(prop.value)
        if (v && prop.value.kind !== 'literal') addExprEdges(ROOT_SOURCE, v, 'template-closure')
      }
      descend()
      descendJsxChildren()
    },
    expression: ({ node: ex }) => {
      // `/* @client */` expressions route through `ctx.clientOnlyElements`
      // (collect-elements.ts) and don't reach the regular template
      // closure — adding a `template-closure` edge here would falsely
      // mark the referenced names as template-reachable, defeating the
      // usage-aware BF060/BF061 suppression in `compute-inlinability`.
      if (ex.clientOnly) return
      addExprEdges(ROOT_SOURCE, ex.expr, 'template-closure')
    },
    conditional: ({ node: c, descend }) => {
      addExprEdges(ROOT_SOURCE, c.condition, 'template-closure')
      descend()
    },
    ifStatement: ({ node: i, descend }) => {
      addExprEdges(ROOT_SOURCE, i.condition, 'template-closure')
      for (const sv of i.scopeVariables) {
        addExprEdges(ROOT_SOURCE, sv.initializer, 'init-body')
      }
      descend()
    },
    loop: ({ node: l, descend }) => {
      addExprEdges(ROOT_SOURCE, l.array, 'template-closure')
      if (l.filterPredicate) addExprEdges(ROOT_SOURCE, l.filterPredicate.raw, 'template-closure')
      if (l.sortComparator) addExprEdges(ROOT_SOURCE, l.sortComparator.raw, 'template-closure')
      if (l.preamble) addExprEdges(ROOT_SOURCE, preambleAnalysisText(l.preamble), 'template-closure')
      // flatMap bodies: js segments reference init-scope names; segment
      // leaves are IR nodes off `children`, so `descend()` never reaches
      // them — walk them explicitly (mirrors attachParsedExpressions).
      if (l.flatMapCallback) {
        addExprEdges(ROOT_SOURCE, preambleAnalysisText(l.flatMapCallback), 'template-closure')
        for (const seg of l.flatMapCallback.segments) {
          if (seg.kind === 'jsx') walkIR(seg.ir, null, visitor)
        }
      }
      descend()
      if (l.childComponent) walkChildComponent(l.childComponent)
      if (l.nestedComponents) {
        for (const comp of l.nestedComponents) walkChildComponent(comp)
      }
    },
    provider: ({ node: p, descend }) => {
      addExprEdges(ROOT_SOURCE, p.contextName, 'init-body')
      const v = attrValueToString(p.valueProp.value)
      if (v && p.valueProp.value.kind !== 'literal') addExprEdges(ROOT_SOURCE, v, 'template-closure')
      descend()
    },
  }

  const walkChildComponent = (comp: IRLoopChildComponent): void => {
    for (const prop of comp.props) {
      const v = attrValueToString(prop.value)
      if (v) addExprEdges(ROOT_SOURCE, v, 'template-closure')
    }
    for (const child of comp.children) walkIR(child, null, visitor)
  }

  walkIR(irRoot, null, visitor)

  // ============================================================================
  // Phase 4 — init statements (#930, #933). Mirrors generate-init.ts L95-107.
  // Free identifiers flow into `usedIdentifiers` via the `init-statement`
  // context; assignment targets flow into `initStmtAssignedIdentifiers`
  // via the `assignment-target` context.
  // ============================================================================

  for (const stmt of ctx.initStatements) {
    if (stmt.freeIdentifiers) {
      for (const id of stmt.freeIdentifiers) {
        edges.push({ from: ROOT_SOURCE, to: id, context: 'init-statement' })
      }
    }
    if (stmt.assignedIdentifiers) {
      for (const id of stmt.assignedIdentifiers) {
        edges.push({ from: ROOT_SOURCE, to: id, context: 'assignment-target' })
      }
    }
  }

  addPropDefaultEdges(ctx, edges, propNames)

  // Last: which replica declarations are emitted depends on every read above.
  addModuleScopeReplicaEdges(ctx.moduleScopeReplica, edges)

  return { edges, declaredNames, propNames }
}

/**
 * Phase 5 — destructure defaults of the props the client reads.
 *
 * A destructured prop's read is emitted as `_p.m ?? <default>`, so the
 * default's own references (a module const `{ m = DEFAULT }`, a module
 * helper `{ m = fmt('x') }`) are client reads too. No earlier phase sees
 * them: the IR expression names only `m`. Without these edges
 * `computeDeclarationScopes` drops `DEFAULT` as unused while the emitted
 * effect still reads it — a `ReferenceError` at hydrate.
 *
 * The names come from the analyzer's `ParamInfo.defaultFreeIdentifiers`
 * (the initializer's own AST), not a token scan of `defaultValue`: an
 * object key, member name or callback parameter in the default
 * (`{ m = ({ label: 'm' }).label }`) is no read, and an edge to it would
 * keep an unrelated module `const label = …` in `initX`.
 *
 * Only a default whose prop is read gets traced (an unread prop's default
 * is never emitted). A default that reads an earlier prop of the same
 * pattern (`{ a = DEFAULT, b = a }`) renders that prop's own read in turn
 * (`PropDefaultPart`), so its default is traced as well; the earlier prop
 * itself is not added as an edge — the emitted text reads it as `_p.a`,
 * never as the bare binding.
 *
 * A default is evaluated before the component body runs, so it never sees
 * a body binding. A name a body binding shadows gets no edge here: the
 * edge would only add the module declaration next to the body one, and
 * two `const`s of one name in `initX` are a SyntaxError for the whole
 * module.
 */
function addPropDefaultEdges(
  ctx: ClientJsContext,
  edges: ReferenceEdge[],
  propNames: ReadonlySet<string>,
): void {
  const bodyBound = componentBodyBindings(ctx)
  const used = graphUsedIdentifiers({ edges, declaredNames: new Set(), propNames: new Set() })
  const byName = new Map(ctx.propsParams.map(p => [p.name, p]))
  const pending = ctx.propsParams.filter(p => used.has(p.name)).map(p => p.name)
  const traced = new Set<string>()
  while (pending.length > 0) {
    const name = pending.pop()!
    if (traced.has(name)) continue
    traced.add(name)
    const param = byName.get(name)
    if (!param?.defaultFreeIdentifiers) continue
    for (const ref of param.defaultFreeIdentifiers) {
      if (propNames.has(ref)) pending.push(ref)
      else if (!bodyBound.has(ref)) edges.push({ from: ROOT_SOURCE, to: ref, context: 'init-body' })
    }
  }
}

/**
 * Edges from each local constant to the names its initializer reads. The
 * initializer's own AST names them (`ConstantInfo.freeIdentifiers`): an object
 * key, a member name or a callback parameter in the value is no read, and an
 * edge to it would keep an unrelated declaration of that name alive. A
 * constant without the AST-derived set falls back to a token scan of its value.
 *
 * A body destructure of the props object (`const { b = (a = 2) } = props`) is
 * synthesized as `props.b ?? <default>`, whose AST set covers only the default.
 * It also reads the props object and its own key, which keeps the declaration
 * when its default has an effect (`prune-unused-prop-extractions`).
 */
function addConstantEdges(
  constants: readonly ConstantInfo[],
  propsObjectName: string | null,
  edges: ReferenceEdge[],
): void {
  for (const constant of constants) {
    const names = new Set<string>()
    if (constant.freeIdentifiers) {
      for (const id of constant.freeIdentifiers) names.add(id)
      if (constant.propsDestructure && propsObjectName) {
        names.add(propsObjectName)
        names.add(constant.propsDestructure.sourceKey)
      }
    } else if (constant.value) extractIdentifiers(constant.value, names)
    for (const name of names) {
      if (!isKeywordOrGlobal(name)) edges.push({ from: { kind: 'constant', name: constant.name }, to: name, context: 'init-body' })
    }
  }
}

/** What the graph reads IR text with: the recorded facts and the props receivers. */
function referenceFacts(ctx: ClientJsContext): ReferenceFacts {
  return { facts: ctx.sourceFacts ?? {}, receivers: propsReceivers(ctx) }
}

/**
 * The names whose members are uses of a prop: the props object, the rest bag,
 * and the component constants that alias one (`const p = props`, through any
 * number of hops).
 */
function propsReceivers(ctx: ClientJsContext): ReadonlySet<string> {
  const names = new Set<string>()
  if (ctx.propsObjectName) names.add(ctx.propsObjectName)
  if (ctx.restPropsName) names.add(ctx.restPropsName)
  let grew = names.size > 0
  while (grew) {
    grew = false
    for (const c of ctx.localConstants) {
      if (c.isModule || names.has(c.name) || c.parsed?.kind !== 'identifier' || !names.has(c.parsed.name)) continue
      names.add(c.name)
      grew = true
    }
  }
  return names
}

/**
 * Edges from a function to the names its body reads: the function's own AST
 * names them (`FunctionInfo.freeIdentifiers`, parameters excluded), so a member
 * name, a property key or a callback parameter in the body keeps no declaration
 * of that name alive. A function without the AST-derived set falls back to its
 * body text.
 */
function addFunctionEdges(
  from: ReferenceSource | null,
  fn: FunctionInfo,
  reader: ReferenceFacts,
  edges: ReferenceEdge[],
): void {
  const names = new Set<string>()
  const facts = Object.hasOwn(reader.facts, fn.body) ? reader.facts[fn.body] : undefined
  if (fn.freeIdentifiers && facts) {
    for (const id of fn.freeIdentifiers) if (!isKeywordOrGlobal(id)) names.add(id)
    for (const [object, name] of facts.members) if (reader.receivers.has(object)) names.add(name)
  } else if (fn.freeIdentifiers) {
    for (const id of fn.freeIdentifiers) if (!isKeywordOrGlobal(id)) names.add(id)
    scanReceiverMembers(fn.body, reader.receivers, names)
  } else addReferencedNames(fn.body, reader, names)
  for (const name of names) edges.push({ from, to: name, context: 'init-body' })
}

/**
 * The references of the module-scope replica's declarations. They are not in
 * `ctx.localConstants` / `ctx.localFunctions` (those hold the reads of its
 * members, #3739), so what they reference is recorded here: a module-level
 * declaration only the replica reads (a `createContext()` const, a helper)
 * must still be emitted.
 *
 * Only the declarations the script emits count (`usedReplicaDeclarations`
 * over the reads recorded so far), and only their reads of names the replica
 * does not declare itself, which resolve outside it.
 */
function addModuleScopeReplicaEdges(replica: ModuleScopeReplica | null, edges: ReferenceEdge[]): void {
  if (!replica) return
  const used = new Set<string>()
  for (const edge of edges) if (edge.context !== 'assignment-target') used.add(edge.to)
  const emitted = usedReplicaDeclarations(replica, used)
  if (!emitted) return
  const declared = new Set([...replica.constants, ...replica.functions].map(d => d.name))
  const replicaEdges: ReferenceEdge[] = []
  addConstantEdges([...emitted.constants, ...emitted.shared], null, replicaEdges)
  for (const fn of emitted.functions) addFunctionEdges(ROOT_SOURCE, fn, { facts: {}, receivers: new Set() }, replicaEdges)
  for (const edge of replicaEdges) {
    if (!declared.has(edge.to)) edges.push({ ...edge, from: ROOT_SOURCE })
  }
}

/** Names the component body itself binds (not module-level declarations). */
function componentBodyBindings(ctx: ClientJsContext): Set<string> {
  const names = new Set<string>()
  for (const c of ctx.localConstants) if (!c.isModule) names.add(c.name)
  for (const f of ctx.localFunctions) if (!f.isModule) names.add(f.name)
  for (const s of ctx.signals) {
    if (s.isModule) continue
    names.add(s.getter)
    const second = signalSecondBinding(s)
    if (second) names.add(second)
  }
  for (const m of ctx.memos) if (!m.isModule) names.add(m.name)
  return names
}

// =============================================================================
// Graph queries (pure; no state)
// =============================================================================

/** Name-level reachability: every identifier referenced in any emitted
 *  context except assignment-target. Byte-identical to the pre-#1021
 *  `usedIdentifiers` union built in `generate-init.ts`. */
export function graphUsedIdentifiers(graph: ReferencesGraph): Set<string> {
  const used = new Set<string>()
  for (const edge of graph.edges) {
    if (edge.context === 'assignment-target') continue
    used.add(edge.to)
  }
  return used
}

/** Bare function names used as event handlers (the tighter subset that
 *  `emitPropsEventHandlers` consumes). */
export function graphUsedFunctions(graph: ReferencesGraph): Set<string> {
  const used = new Set<string>()
  for (const edge of graph.edges) {
    if (edge.context === 'event-handler') used.add(edge.to)
  }
  return used
}

/** Identifiers assigned to inside init statements (#933). These route
 *  to module scope in `generate-init.ts`. */
export function graphAssignedIdentifiers(graph: ReferencesGraph): Set<string> {
  const used = new Set<string>()
  for (const edge of graph.edges) {
    if (edge.context === 'assignment-target') used.add(edge.to)
  }
  return used
}

/** All names referenced from a specific function body. Replaces the
 *  per-iteration `extractIdentifiers(fn.body, refs)` inside the
 *  function fixpoint (generate-init.ts L255-278). */
export function graphFunctionReferences(graph: ReferencesGraph, fnName: string): Set<string> {
  return graphDeclarationReferences(graph, 'function', fnName)
}

/** All names referenced from a specific named declaration's body /
 *  initializer / computation. Replaces per-declaration regex
 *  re-extraction in `declaration-sort.ts`. */
export function graphDeclarationReferences(
  graph: ReferencesGraph,
  kind: 'constant' | 'function' | 'signal' | 'memo',
  name: string,
): Set<string> {
  const refs = new Set<string>()
  for (const edge of graph.edges) {
    if (edge.from?.kind === kind && edge.from.name === name) {
      refs.add(edge.to)
    }
  }
  return refs
}
