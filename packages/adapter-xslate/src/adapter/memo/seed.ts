/**
 * In-template memo / context seeding for the Text::Xslate template adapter.
 *
 * Extracted from `xslate-adapter.ts` (domain-module refactor, issue #2018
 * track D). Free functions taking a `XslateMemoContext` (built by the adapter's
 * `memoCtx` getter) so the cluster depends only on the recursive expression entry, not
 * the whole adapter class. These emit the `: my $x = ...;` line-statements
 * that let the body's bare `$x` resolve to a derived signal/memo value or an
 * active context value at SSR time. Mirror of the Go / Mojo adapter's `memo/*`.
 */

import {
  type ComponentIR,
  type ContextConsumer,
  computeSsrSeedPlan,
  contextConsumerSeed,
  collectLoopBoundNames,
  emitDerivedSeedAssignments,
  type ServerValueSettlements,
} from '@barefootjs/jsx'

import type { XslateMemoContext } from '../emit-context.ts'

/** Kolon literal for a context-consumer's `createContext` default. */
export function contextDefaultKolon(c: ContextConsumer): string {
  const d = c.defaultValue
  if (d === undefined) return '$bf.undefined()'
  if (d === null) return 'nil'
  if (typeof d === 'string') return `'${d.replace(/[\\']/g, m => `\\${m}`)}'`
  // A JS boolean value, held as a JSON boolean (#3824 step 5).
  if (typeof d === 'boolean') return d ? '$bf.boolean(1)' : '$bf.boolean(0)'
  return String(d)
}

/**
 * Emit one `: my $<local> = $bf.use_context(...)` line-statement per
 * context consumer so the body's bare `$<local>` resolves to the active
 * provider value (or the `createContext` default). (#1297)
 */
export function generateContextConsumerSeed(ir: ComponentIR): string {
  return contextConsumerSeed(
    ir.metadata,
    c => `: my $${c.localName} = $bf.use_context('${c.contextName}', ${contextDefaultKolon(c)});`,
  )
}

/**
 * Lower the plan's derived expressions in dependency order. Static values
 * arrive in the stash; an empty lowering emits no assignment.
 */
/**
 * Derived memos whose name some `.map()`/`.filter()` callback in the same
 * component also binds as its item or index param (#3369), mapped to the
 * Kolon local they are declared and read under instead. A derived memo is a
 * template-level `: my $<name>`, and Kolon refuses a loop variable (or any
 * nested `my`) that redeclares an enclosing lexical (`for … -> $label` →
 * `Expected '{', but got '$label'`), so the memo moves out of the row param's
 * way: `__bf_memo_<name>` follows the adapter's `__bf_` internal-local
 * convention (`__bf_item`, `__bf_seed_*`). The row param keeps its own name,
 * so reads inside the row still resolve to the row, as in JavaScript.
 */
export function collectMemoKolonRenames(ir: ComponentIR): Map<string, string> {
  const plan = ir.metadata.ssrSeedPlan ?? computeSsrSeedPlan(ir.metadata)
  const loopBound = collectLoopBoundNames(ir)
  const renames = new Map<string, string>()
  for (const step of plan.steps) {
    if ((step.kind === 'derived' || step.kind === 'static') && loopBound.has(step.name)) renames.set(step.name, `__bf_memo_${step.name}`)
  }
  return renames
}

export function generateDerivedMemoSeed(ctx: XslateMemoContext, ir: ComponentIR, settlements: ServerValueSettlements): string {
  return emitDerivedSeedAssignments(
    ir, settlements, ctx.errors,
    step => {
      // Compare the emitted Kolon reads: a different free (e.g. props.size)
      // can use the variable spelling of the local we are about to declare.
      const reads = new Set<string>()
      const text = ctx.convertExpressionToKolon(step.expr, step.parsed, 'value', name => reads.add(name))
      return { text, reads }
    },
    (name, { text, reads }) => {
      const local = ctx.memoKolonName(name)
      if (!reads.has(name)) return `: my $${local} = ${text};`
      // Capture the stash read before the declaration can shadow it (#2679).
      const tmp = `__bf_seed_${name}`
      return `: my $${tmp} = ${text};\n: my $${local} = $${tmp};`
    },
    name => {
      const local = ctx.memoKolonName(name)
      return local === name ? '' : `: my $${local} = $${name};`
    },
  )
}
