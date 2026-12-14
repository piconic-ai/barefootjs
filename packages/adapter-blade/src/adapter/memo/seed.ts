/**
 * In-template memo / context seeding for the Blade template adapter.
 *
 * Ported from `packages/adapter-twig/src/adapter/memo/seed.ts`. Free
 * functions taking a `BladeMemoContext` (built by the adapter's `memoCtx`
 * getter) so the cluster depends only on the recursive expression entry, not
 * the whole adapter class. These emit the `@php($x = ...)` statements that
 * let the body's bare `$x` resolve to a derived signal/memo value or an
 * active context value at SSR time.
 *
 * One deliberate behavioural IMPROVEMENT over the Kolon port, carried
 * through from the Twig/Jinja ports unchanged: Kolon's `my` declares a NEW
 * lexical, so `: my $x = … $x …;` reads the not-yet-assigned lexical on its
 * own right-hand side — broken. Blade's `@php($x = ...)` compiles to a
 * plain PHP assignment statement — PHP has function-level (not block-level)
 * scope, and the view-rendering method already `extract()`ed the incoming
 * template vars into real PHP variables before this statement runs, so
 * `@php($x = $x + 1)` simply reads-then-reassigns the SAME `$x` — no
 * shadowing hazard (verified empirically:
 * `$factory->make('t', ['x' => 5])->render()` over a template whose body is
 * `@php($x = $x + 1)\n{{ $x }}` → `"6"`, not an error or a stale `5` — same
 * behaviour Twig/Jinja exhibit). This adapter therefore seeds a same-name
 * signal/memo too, which is strictly more correct — the seed then
 * re-derives from the already-bound prop instead of leaving the render var
 * on its static (possibly per-callsite-wrong) default. No self-ref guard is
 * ported for this reason (same as the Twig port's divergence 8).
 */

import {
  type ComponentIR,
  type ContextConsumer,
  contextConsumerSeed,
  emitDerivedSeedAssignments,
  type ServerValueSettlements,
  materializeGetterCalls,
} from '@barefootjs/jsx'

import type { BladeMemoContext } from '../emit-context.ts'
import { bladeVar, bladeStringLiteral } from '../lib/blade-naming.ts'

/** Blade/PHP literal for a context-consumer's `createContext` default. */
export function contextDefaultBlade(c: ContextConsumer): string {
  const d = c.defaultValue
  if (d === undefined) return '$bf->undefined()'
  if (d === null) return 'null'
  if (typeof d === 'string') return bladeStringLiteral(d)
  if (typeof d === 'boolean') return d ? 'true' : 'false'
  return String(d)
}

/**
 * Emit one `@php($local = $bf->use_context(...))` statement per context
 * consumer so the body's bare `$local` resolves to the active provider
 * value (or the `createContext` default). (#1297)
 */
export function generateContextConsumerSeed(ir: ComponentIR): string {
  return contextConsumerSeed(
    ir.metadata,
    c => `@php(${bladeVar(c.localName)} = $bf->use_context('${c.contextName}', ${contextDefaultBlade(c)}))`,
  )
}

/**
 * Lower server-read seeds in dependency order, keeping any BF101.
 *
 * Materialize calls to earlier getters before lowering so callback
 * serialization can capture their seeded values as free variables.
 * `env-reader` names are excluded from the materializable set — the runtime
 * supplies those via the per-request reader, not a template-var lexical, so
 * a call to one (`searchParams()`) must stay a real call, not a bare var.
 */
export function generateDerivedMemoSeed(ctx: BladeMemoContext, ir: ComponentIR, settlements: ServerValueSettlements): string {
  return emitDerivedSeedAssignments(
    ir, settlements, ctx.errors,
    (step, getterNames) => {
      const parsed = materializeGetterCalls(step.parsed, getterNames)
      return { text: ctx.convertExpressionToBlade('', parsed, 'value') }
    },
    (name, { text }) => `@php(${bladeVar(name)} = ${text})`,
  )
}
