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

import type { ServerValueSettlements } from '@barefootjs/jsx'

import {
  type ComponentIR,
  type ContextConsumer,
  contextConsumerSeed,
  collectLoopBoundNames,
  computeSsrSeedPlan,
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
 * Emit `: my $<name> = <kolon>;` line-statements for every `derived` step of
 * the backend-neutral SSR seed plan — the scope/availability/ordering
 * analysis lives in `computeSsrSeedPlan` (packages/jsx/src/ssr-seed-plan.ts);
 * this only lowers each step's expression to Kolon and applies the
 * backend-specific emit guards: skip an empty lowering, skip a lowering that
 * the plan marks `constant` (a constant init/body — e.g. a `derived` step
 * reading only inlined module consts — keeps the existing static ssr-defaults seed instead),
 * and capture-before-shadow a self-referencing lowering (Kolon's `my`
 * shadows the RHS, so `: my $x = … $x …` would read the just-declared
 * undefined lexical rather than the render var — the plan rules out
 * SOURCE-level self-refs, but a lowered canonical name could still collide,
 * e.g. `createMemo(() => props.size ?? 'icon')` lowers `props.size` straight
 * to the stash var `$size`, colliding with the memo's own name). The
 * self-referencing case still emits the SAME verbatim Kolon — nothing about
 * `kolon` changes — just as the RHS of a throwaway `__bf_seed_*` local
 * declared BEFORE `$<name>` is shadowed, so `$<name>` inside `kolon` still
 * resolves to the stash var, not the fresh lexical; a second statement then
 * binds the real name off the already-evaluated capture. `env-reader` and
 * `opaque` steps emit nothing (the runtime supplies the reader, or the
 * adapter's ssr-defaults path already covers it). (#1297, #2075, #2679)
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
    if (step.kind === 'derived' && loopBound.has(step.name)) renames.set(step.name, `__bf_memo_${step.name}`)
  }
  return renames
}

export function generateDerivedMemoSeed(ctx: XslateMemoContext, ir: ComponentIR, settlements: ServerValueSettlements): string {
  // Package G attached this to metadata at compile time; the `??` fallback
  // only covers hand-built metadata in older tests that predate the attached
  // plan — same shared function, so there's no divergence from the compiler.
  const plan = ir.metadata.ssrSeedPlan ?? computeSsrSeedPlan(ir.metadata)
  const lines: string[] = []
  for (const step of plan.steps) {
    if (step.kind !== 'derived') continue
    const errorsBefore = ctx.errors.length
    // `'value'` — this RHS is an assignment, not a render (#2696 review).
    // `reads` collects each Kolon variable the lowering reads, as the
    // emitter spells it: the plan's `frees` never name the step itself, but
    // a free's Kolon spelling can (`props.size` reads `$size`).
    const reads = new Set<string>()
    const kolon = ctx.convertExpressionToKolon(step.expr, step.parsed, 'value', name => reads.add(name))
    const local = ctx.memoKolonName(step.name)
    settlements.recordLowering(ir.metadata.componentName, step, kolon, ctx.errors, errorsBefore)
    if (kolon === '' || step.constant) {
      // Not computed in-template: the value arrives as the stash var
      // `$<name>`. A renamed memo still needs its local bound to it.
      if (local !== step.name) lines.push(`: my $${local} = $${step.name};`)
      continue
    }
    if (reads.has(step.name)) {
      // Self-referencing lowering (#2679): capture the RHS into a
      // throwaway local BEFORE `$<name>` is declared — `$<name>` inside
      // `kolon` still reads the stash var at this point, nothing is
      // shadowed yet — then bind the real name off the capture. The
      // `__bf_seed_` prefix follows the adapter's established internal-
      // temporary convention (`__bf_item` / `__bf_pair` in the loop
      // lowering); suffixing with `step.name` keeps two derived steps in
      // the same template from colliding, since `step.name` is itself
      // unique per plan (each step declares a distinct local).
      const tmp = `__bf_seed_${step.name}`
      lines.push(`: my $${tmp} = ${kolon};`)
      lines.push(`: my $${local} = $${tmp};`)
      continue
    }
    lines.push(`: my $${local} = ${kolon};`)
  }
  return lines.length > 0 ? lines.join('\n') + '\n' : ''
}
