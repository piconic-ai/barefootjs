/**
 * In-template memo / context seeding for the Pebble template adapter.
 *
 * Ported from `packages/adapter-xslate/src/adapter/memo/seed.ts`. Free
 * functions taking a `PebbleMemoContext` (built by the adapter's `memoCtx`
 * getter) so the cluster depends only on the recursive expression entry, not
 * the whole adapter class. These emit the `{% set x = ... %}` statements
 * that let the body's bare `x` resolve to a derived signal/memo value or an
 * active context value at SSR time.
 *
 * One deliberate behavioural IMPROVEMENT over the Kolon port, carried from
 * the Jinja/Twig ports: Kolon's `my` declares a NEW lexical, so `: my $x = …
 * $x …;` reads the not-yet-assigned lexical on its own right-hand side —
 * broken. Xslate therefore skips in-template seeding for a same-name
 * signal/memo (a `refsSelf` guard in its `generateDerivedMemoSeed`). Jinja's
 * and Twig's `{% set %}` have no such shadowing hazard — `{% set x = x + 1
 * %}` resolves the right-hand `x` against the value ALREADY bound in the
 * enclosing scope, verified empirically for both. Pebble's own `{% set %}`
 * assignment semantics are UNVERIFIED here (the Java runtime doesn't exist
 * yet to check against — a Phase 3/4 watchpoint alongside the `{% set
 * %}...{% endset %}` block-capture gap this file's sibling `pebble-adapter.ts`
 * documents), but this adapter assumes the same non-shadowing behavior by
 * default (a plain assignment reading its own prior binding is the
 * unsurprising default for a `set` statement in most template languages,
 * and is what every other DSL sibling in this family does) and seeds a
 * same-name signal/memo too — strictly more correct IF the assumption
 * holds, since the seed then re-derives from the already-bound prop instead
 * of leaving the render var on its static (possibly per-callsite-wrong)
 * default. No self-ref guard is ported for this reason; verify this
 * assumption against the real Pebble engine once the Java runtime lands.
 */

import {
  type ComponentIR,
  type ContextConsumer,
  contextConsumerSeed,
  emitDerivedSeedAssignments,
  type ServerValueSettlements,
  materializeGetterCalls,
} from '@barefootjs/jsx'

import type { PebbleMemoContext } from '../emit-context.ts'
import { pebbleIdent, pebbleStringLiteral } from '../lib/pebble-naming.ts'

/** Pebble literal for a context-consumer's `createContext` default. */
export function contextDefaultPebble(c: ContextConsumer): string {
  const d = c.defaultValue
  if (d === undefined) return 'bf.undefined()'
  if (d === null) return 'null'
  if (typeof d === 'string') return pebbleStringLiteral(d)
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
    c => `{% set ${pebbleIdent(c.localName)} = bf.use_context('${c.contextName}', ${contextDefaultPebble(c)}) %}`,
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
export function generateDerivedMemoSeed(ctx: PebbleMemoContext, ir: ComponentIR, settlements: ServerValueSettlements): string {
  return emitDerivedSeedAssignments(
    ir, settlements, ctx.errors,
    (step, getterNames) => {
      const parsed = materializeGetterCalls(step.parsed, getterNames)
      return { text: ctx.convertExpressionToPebble('', parsed, 'value') }
    },
    (name, { text }) => `{% set ${pebbleIdent(name)} = ${text} %}`,
  )
}
