/**
 * In-template memo / context seeding for the minijinja template adapter.
 *
 * Near-verbatim port of `packages/adapter-jinja/src/adapter/memo/seed.ts`
 * (itself ported from `packages/adapter-xslate/src/adapter/memo/seed.ts`).
 * Free functions taking a `JinjaMemoContext` (built by the adapter's `memoCtx`
 * getter) so the cluster depends only on the recursive expression entry, not
 * the whole adapter class. These emit the `{% set x = ... %}` statements
 * that let the body's bare `x` resolve to a derived signal/memo value or an
 * active context value at SSR time.
 *
 * One deliberate behavioural IMPROVEMENT over the Kolon port: Kolon's `my`
 * declares a NEW lexical, so `: my $x = … $x …;` reads the not-yet-assigned
 * lexical on its own right-hand side — broken. Xslate therefore skips
 * in-template seeding for a same-name signal/memo (a `refsSelf` guard in its
 * `generateDerivedMemoSeed`). Jinja's `{% set %}` has no such shadowing
 * hazard — `{% set x = x + 1 %}` resolves the right-hand `x` against the
 * value ALREADY bound in the enclosing scope (verified empirically against
 * Python's Jinja 3.1: `env.from_string("{% set x = x + 1 %}{{ x }}").render(x=5)`
 * → `"6"`, not an error or a stale `5`; `{% set %}` inside `{% for %}` was
 * independently re-verified against minijinja 2.21 by the orchestrator
 * spike). This adapter therefore seeds a
 * same-name signal/memo too, which is strictly more correct — the seed then
 * re-derives from the already-bound prop instead of leaving the render var
 * on its static (possibly per-callsite-wrong) default. No self-ref guard is
 * ported for this reason.
 */

import {
  type ComponentIR,
  type ContextConsumer,
  contextConsumerSeed,
  emitDerivedSeedAssignments,
  type ServerValueSettlements,
  materializeGetterCalls,
} from '@barefootjs/jsx'

import type { JinjaMemoContext } from '../emit-context.ts'
import { minijinjaIdent, escapeMinijinjaSingleQuoted } from '../lib/minijinja-naming.ts'

/** Jinja literal for a context-consumer's `createContext` default. */
export function contextDefaultJinja(c: ContextConsumer): string {
  const d = c.defaultValue
  if (d === null || d === undefined) return 'none'
  if (typeof d === 'string') return `'${escapeMinijinjaSingleQuoted(d)}'`
  if (typeof d === 'boolean') return d ? 'true' : 'false'
  return String(d)
}

/**
 * Emit one `{% set <local> = bf.use_context(...) %}` statement per context
 * consumer so the body's bare `<local>` resolves to the active provider
 * value (or the `createContext` default). (#1297)
 */
export function generateContextConsumerSeed(ir: ComponentIR): string {
  return contextConsumerSeed(
    ir.metadata,
    c => `{% set ${minijinjaIdent(c.localName)} = bf.use_context('${c.contextName}', ${contextDefaultJinja(c)}) %}`,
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
export function generateDerivedMemoSeed(ctx: JinjaMemoContext, ir: ComponentIR, settlements: ServerValueSettlements): string {
  return emitDerivedSeedAssignments(
    ir, settlements, ctx.errors,
    (step, getterNames) => {
      const parsed = materializeGetterCalls(step.parsed, getterNames)
      return { text: ctx.convertExpressionToJinja('', parsed, 'value') }
    },
    (name, { text }) => `{% set ${minijinjaIdent(name)} = ${text} %}`,
  )
}
