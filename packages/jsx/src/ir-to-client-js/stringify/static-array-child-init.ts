/**
 * Stringify `StaticArrayChildInitsPlan` to source lines.
 *
 * Three output shapes (preserved byte-identical from the legacy
 * `emitStaticArrayChildInits`):
 *
 *   single-comp:
 *     <i>// Initialize static array children (hydrate skips nested instances)
 *     <i>if (<container>) {
 *     <i>  const __childScopes = childScopesBySlot(<container>, __scopeId, '<slot>')
 *     <i>                       // or qsaChildScopes(<container>, <selector>) without a slot
 *     <i>  __childScopes.forEach((childScope, <idx>) => {
 *     <i>    const <param> = <array>[<idx>]
 *     <i>    <outerPreludeStatements*>   // raw outer preamble (#1064)
 *     <i>    initChild('<name>', childScope, <props>)
 *     <i>    {<each row event: qsa(childScope, …) + addEventListener>}
 *     <i>  })
 *     <i>}
 *
 *   outer-nested:
 *     <i>// Initialize nested <name> in static array
 *     <i>if (<container>) {
 *     <i>  <array>.forEach((<param>, <idx>) => {
 *     <i>    const __iterEl = <container>.children[<offset>]
 *     <i>    if (__iterEl) {
 *     <i>      <outerPreludeStatements*>   // raw outer preamble (#1064)
 *     <i>      const __compEl = childScopeBySlot(__iterEl, __scopeId, '<slot>')
 *     <i>      if (__compEl) initChild('<name>', __compEl, <props>)
 *     <i>    }
 *     <i>  })
 *     <i>}
 *
 *   inner-loop-nested:
 *     <i>// Initialize inner-loop components in static array (depth N)
 *     <i>if (<container>) {
 *     <i>  <outerArr>.forEach((<outerParam>, <outerIdx>) => {
 *     <i>    const __outerEl = <container>.children[<outerOffset>]
 *     <i>    if (!__outerEl) return
 *     <i>    <outerPreludeStatements*>   // raw outer preamble (#1064)
 *     <i>    const __ic = <innerContainer-or-outerEl>
 *     <i>    <innerArr>.forEach((<innerParam>, <innerIdx>) => {
 *     <i>      const __innerEl = __ic.children[<innerOffset>]
 *     <i>      if (!__innerEl) return
 *     <i>      <innerPreludeStatements*>   // raw inner preamble (#1064)
 *     <i>      <per-comp lookup + initChild>
 *     <i>    })
 *     <i>  })
 *     <i>}
 *
 * Each block is followed by a single blank line for readability — same
 * as the legacy emitter.
 */

import type {
  ChildScopesLookup,
  ComponentRootedInnerLoopInitPlan,
  InnerLoopNestedInitPlan,
  OuterNestedInitPlan,
  SingleCompInitPlan,
  StaticArrayChildInitPlan,
  StaticArrayChildInitsPlan,
} from '../plan/static-array-child-init.ts'
import { nameForRegistryRef } from '../component-scope.ts'
import { varSlotId, uncountedRowGuard } from '../utils.ts'
import { emitDedupedAttrUpdate, DEDUP_STORE_DECL } from '../emit-reactive.ts'
import { claimPlanLiteral, claimWriterVarName, rowTextSlotKind, rowTextSlotValue, type ClaimSlotSpec } from '../control-flow/stringify/claim-plan.ts'
import { emitLoopChildRefs } from '../control-flow/stringify/loop.ts'
import { emitRowEventListener } from '../control-flow/shared.ts'
import { stringifyInnerLoops } from '../control-flow/stringify/inner-loop.ts'

export function stringifyStaticArrayChildInits(
  lines: string[],
  plans: StaticArrayChildInitsPlan,
): void {
  for (const plan of plans) {
    stringifyOne(lines, plan)
  }
}

function stringifyOne(lines: string[], plan: StaticArrayChildInitPlan): void {
  switch (plan.kind) {
    case 'single-comp':
      emitSingleComp(lines, plan)
      break
    case 'outer-nested':
      emitOuterNested(lines, plan)
      break
    case 'inner-loop-nested':
      emitInnerLoopNested(lines, plan)
      break
    case 'component-rooted-inner-loop':
      emitComponentRootedInnerLoop(lines, plan)
      break
  }
}

/** `[...x.entries()]` or `(x ?? [])` opening a line would subscript or call the line above it. */
function statementStart(expr: string): string {
  return expr.startsWith('[') || expr.startsWith('(') ? `;${expr}` : expr
}

/** Spell a `ChildScopesLookup` as the runtime call that finds every scope. */
function childScopesCall(containerVar: string, lookup: ChildScopesLookup): string {
  return lookup.by === 'slot'
    ? `childScopesBySlot(${containerVar}, __scopeId, '${lookup.slotId}')`
    : `qsaChildScopes(${containerVar}, ${lookup.selector})`
}

/** Spell a `ChildScopesLookup` as the runtime call that finds one scope. */
function childScopeCall(elVar: string, lookup: ChildScopesLookup): string {
  return lookup.by === 'slot'
    ? `childScopeBySlot(${elVar}, __scopeId, '${lookup.slotId}')`
    : `qsaChildScope(${elVar}, ${lookup.selector})`
}

function emitSingleComp(lines: string[], plan: SingleCompInitPlan): void {
  const { containerVar, componentName, lookup, arrayExpr, param, indexParam, outerPreludeStatements, propsExpr, rowEvents, innerLoops } = plan
  lines.push(`  // Initialize static array children (hydrate skips nested instances)`)
  lines.push(`  if (${containerVar}) {`)
  lines.push(`    const __childScopes = ${childScopesCall(containerVar, lookup)}`)
  lines.push(`    __childScopes.forEach((childScope, ${indexParam}) => {`)
  lines.push(`      const ${param} = ${arrayExpr}[${indexParam}]`)
  // Outer `.map()` callback preamble locals — emitted unwrapped after
  // the `param` lookup so they can read it (#1064). Must precede the
  // `initChild` call because the propsExpr getter resolves them lazily.
  for (const stmt of outerPreludeStatements) {
    lines.push(`      ${stmt}`)
  }
  lines.push(`      initChild('${nameForRegistryRef(componentName)}', childScope, ${propsExpr})`)
  for (const ev of rowEvents) emitRowEventListener(lines, '      ', 'childScope', ev)
  stringifyInnerLoops(lines, innerLoops, '      ')
  lines.push(`    })`)
  lines.push(`  }`)
  lines.push('')
}

function emitOuterNested(lines: string[], plan: OuterNestedInitPlan): void {
  const { containerVar, componentName, lookup, arrayExpr, param, indexParam, offsetExpr, rowElementCount, outerPreludeStatements, propsExpr } = plan
  lines.push(`  // Initialize nested ${componentName} in static array`)
  lines.push(`  if (${containerVar}) {`)
  lines.push(`    ${arrayExpr}.forEach((${param}, ${indexParam}) => {`)
  lines.push(`      const __iterEl = ${containerVar}.children[${offsetExpr}]`)
  lines.push(`      if (__iterEl) {`)
  for (const stmt of uncountedRowGuard('__iterEl', rowElementCount)) lines.push(`        ${stmt}`)
  // Outer `.map()` callback preamble locals — emitted unwrapped (forEach
  // param is the literal item, #1064). Placed inside the `if (__iterEl)`
  // block so the "no SSR element ⇒ skip work" semantics match
  // `inner-loop-nested`'s post-guard placement.
  for (const stmt of outerPreludeStatements) {
    lines.push(`        ${stmt}`)
  }
  lines.push(`        const __compEl = ${childScopeCall('__iterEl', lookup)}`)
  lines.push(`        if (__compEl) initChild('${nameForRegistryRef(componentName)}', __compEl, ${propsExpr})`)
  lines.push(`      }`)
  lines.push(`    })`)
  lines.push(`  }`)
  lines.push('')
}

function emitInnerLoopNested(lines: string[], plan: InnerLoopNestedInitPlan): void {
  const {
    containerVar,
    outerArrayExpr,
    outerParam,
    outerIndexParam,
    outerOffsetExpr,
    outerRowElementCount,
    outerPreludeStatements,
    innerContainerSlotId,
    innerArrayExpr,
    innerParam,
    innerIndexParam,
    innerOffsetExpr,
    innerRowElementCount,
    innerPreludeStatements,
    depth,
    comps,
    attrsBySlot,
    texts,
    refs,
  } = plan
  lines.push(`  // Initialize inner-loop components in static array (depth ${depth})`)
  lines.push(`  if (${containerVar}) {`)
  lines.push(`    ${outerArrayExpr}.forEach((${outerParam}, ${outerIndexParam}) => {`)
  lines.push(`      const __outerEl = ${containerVar}.children[${outerOffsetExpr}]`)
  lines.push(`      if (!__outerEl) return`)
  for (const stmt of uncountedRowGuard('__outerEl', outerRowElementCount)) lines.push(`      ${stmt}`)
  // Outer `.map()` callback preamble — locals declared here may be read
  // by inner forEach's component setup (#1064).
  for (const stmt of outerPreludeStatements) {
    lines.push(`      ${stmt}`)
  }
  if (innerContainerSlotId) {
    // The row root itself first: a row component's own element can carry the
    // same slot id below it, and `querySelector` only looks below.
    const selector = `'[bf="${innerContainerSlotId}"]'`
    lines.push(`      const __ic = __outerEl.matches(${selector}) ? __outerEl : __outerEl.querySelector(${selector}) || __outerEl`)
  } else {
    lines.push(`      const __ic = __outerEl`)
  }
  lines.push(`      ${statementStart(innerArrayExpr)}.forEach((${innerParam}, ${innerIndexParam}) => {`)
  lines.push(`        const __innerEl = __ic.children[${innerOffsetExpr}]`)
  lines.push(`        if (!__innerEl) return`)
  for (const stmt of uncountedRowGuard('__innerEl', innerRowElementCount)) lines.push(`        ${stmt}`)
  // Inner `.map()` callback preamble — must precede the per-component
  // prop getters so they can resolve the locals (#1064).
  for (const stmt of innerPreludeStatements) {
    lines.push(`        ${stmt}`)
  }
  // Each inner-loop component gets a uniquely-suffixed `__compEl` binding.
  // Multiple comps share one inner `forEach` body, so a fixed name would
  // re-declare `const __compEl` in the same scope (#1664).
  comps.forEach((comp, i) => {
    const compElVar = comps.length > 1 ? `__compEl${i}` : '__compEl'
    lines.push(`        const ${compElVar} = ${childScopeCall('__innerEl', comp.lookup)}`)
    lines.push(`        if (${compElVar}) initChild('${nameForRegistryRef(comp.componentName)}', ${compElVar}, ${comp.propsExpr})`)
  })
  // Plain-element reactive attrs / texts / refs inside this inner loop's
  // body (#2798) — mirrors `stringifyStaticLoop`'s own per-row wiring for
  // the OUTER static loop, one nesting level in. `forEach` binds
  // `innerParam` as the raw item value, so `texts`/`attrsBySlot`
  // expressions stay unwrapped, same as the outer row.
  if (attrsBySlot.length > 0) lines.push(`        ${DEDUP_STORE_DECL}`)
  let ordinal = 0
  for (const [slotId, attrs] of attrsBySlot) {
    const varName = `__t_${varSlotId(slotId)}`
    lines.push(`        const ${varName} = qsa(__innerEl, '[bf="${slotId}"]')`)
    lines.push(`        if (${varName}) {`)
    for (const attr of attrs) {
      lines.push(`          createEffect(() => {`)
      for (const stmt of emitDedupedAttrUpdate(varName, attr.attrName, attr.expression, attr, ordinal++)) {
        lines.push(`            ${stmt}`)
      }
      lines.push(`          })`)
    }
    lines.push(`        }`)
  }
  if (texts.length > 0) {
    const slots: ClaimSlotSpec[] = texts.map(t => ({ id: t.slotId, kind: rowTextSlotKind(t), path: [] }))
    const writer = claimWriterVarName(slots, varSlotId)
    lines.push(`        const ${writer} = lazySlots(__innerEl, ${claimPlanLiteral(slots)})`)
    for (const text of texts) {
      lines.push(`        createEffect(() => { ${writer}('${text.slotId}', ${rowTextSlotValue(text, text.expression)}) })`)
    }
  }
  // Ref callbacks fire on every forEach iteration — initial mount and any
  // future array-change-driven re-iteration. For a static array the array
  // is non-reactive, so refs effectively fire once per item (#1244).
  emitLoopChildRefs(lines, refs, { indent: '        ', elVar: '__innerEl', bodyIsMultiRoot: false })
  lines.push(`      })`)
  lines.push(`    })`)
  lines.push(`  }`)
  lines.push('')
}

/**
 * Emit shape for `component-rooted-inner-loop` (#1725):
 *
 *   <i>// Initialize component-rooted inner-loop components (depth N)
 *   <i>if (<container>) {
 *   <i>  const <scopes_c> = childScopesBySlot(<container>, __scopeId, '<slot_c>')   // per comp
 *   <i>  let <cursor_c> = 0
 *   <i>  <outerArr>.forEach((<outerParam>[, <outerIdx>]) => {
 *   <i>    <outerPreludeStatements*>
 *   <i>    <innerArr>.forEach((<innerParam>[, <innerIdx>]) => {
 *   <i>      <innerPreludeStatements*>
 *   <i>      const <compEl_c> = <scopes_c>[<cursor_c>++]              // per comp
 *   <i>      if (<compEl_c>) initChild('<name>', <compEl_c>, <props>)
 *   <i>    })
 *   <i>  })
 *   <i>}
 *
 * The scopes are queried once over the whole container and consumed in
 * document order by a per-component cursor, so the SSR render order
 * (outer-then-inner, depth-first) pairs each scope with its data item
 * whether the outer component root is an element or a fragment.
 */
function emitComponentRootedInnerLoop(lines: string[], plan: ComponentRootedInnerLoopInitPlan): void {
  const {
    containerVar,
    outerArrayExpr,
    outerParam,
    outerIndexParam,
    outerPreludeStatements,
    innerArrayExpr,
    innerParam,
    innerIndexParam,
    innerPreludeStatements,
    depth,
    comps,
  } = plan
  // A single comp uses the bare `__compScopes` / `__ci` names; multiple
  // comps (e.g. `{items.map(it => <><A/><B/></>)}`) get index suffixes so
  // each keeps its own document-order cursor.
  const scopesVar = (i: number) => (comps.length > 1 ? `__compScopes${i}` : '__compScopes')
  const cursorVar = (i: number) => (comps.length > 1 ? `__ci${i}` : '__ci')
  const compElVar = (i: number) => (comps.length > 1 ? `__compEl${i}` : '__compEl')

  lines.push(`  // Initialize component-rooted inner-loop components (depth ${depth})`)
  lines.push(`  if (${containerVar}) {`)
  comps.forEach((comp, i) => {
    lines.push(`    const ${scopesVar(i)} = ${childScopesCall(containerVar, comp.lookup)}`)
    lines.push(`    let ${cursorVar(i)} = 0`)
  })
  // Declared index names are appended to the forEach heads (#2231);
  // index-less loops keep the bare single-param head byte-identical.
  lines.push(`    ${statementStart(outerArrayExpr)}.forEach((${outerParam}${outerIndexParam ? `, ${outerIndexParam}` : ''}) => {`)
  for (const stmt of outerPreludeStatements) {
    lines.push(`      ${stmt}`)
  }
  lines.push(`      ${statementStart(innerArrayExpr)}.forEach((${innerParam}${innerIndexParam ? `, ${innerIndexParam}` : ''}) => {`)
  for (const stmt of innerPreludeStatements) {
    lines.push(`        ${stmt}`)
  }
  comps.forEach((comp, i) => {
    lines.push(`        const ${compElVar(i)} = ${scopesVar(i)}[${cursorVar(i)}++]`)
    lines.push(`        if (${compElVar(i)}) initChild('${nameForRegistryRef(comp.componentName)}', ${compElVar(i)}, ${comp.propsExpr})`)
  })
  lines.push(`      })`)
  lines.push(`    })`)
  lines.push(`  }`)
  lines.push('')
}
