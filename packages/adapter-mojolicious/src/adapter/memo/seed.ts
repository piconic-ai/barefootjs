/**
 * In-template memo / context seeding for the Mojolicious EP template adapter.
 *
 * Extracted from `mojo-adapter.ts` (domain-module refactor, issue #2018
 * track D). Free functions taking a `MojoMemoContext` (built by the adapter's
 * `memoCtx` getter) so the cluster depends only on the recursive expression entry, not
 * the whole adapter class. These emit the `% my $x = ...;` seed lines that let
 * the template body's bare `$x` resolve to a derived signal/memo value or an
 * active context value at SSR time. Mirror of the Go adapter's `memo/*`.
 */

import type { ServerValueSettlements } from '@barefootjs/jsx'

import {
  type ComponentIR,
  type ContextConsumer,
  contextConsumerSeed,
  computeSsrSeedPlan,
} from '@barefootjs/jsx'

import type { MojoMemoContext } from '../emit-context.ts'
import { perlStringLiteral } from '../lib/perl-naming.ts'

/** Perl literal for a context-consumer's `createContext` default. */
export function contextDefaultPerl(c: ContextConsumer): string {
  const d = c.defaultValue
  if (d === undefined) return 'bf->undefined'
  if (d === null) return 'undef'
  if (typeof d === 'string') return perlStringLiteral(d)
  // A JS boolean value, held as a JSON boolean (#3824 step 5).
  if (typeof d === 'boolean') return d ? 'bf->boolean(1)' : 'bf->boolean(0)'
  return String(d)
}

/**
 * Emit one `% my $<local> = bf->use_context(...)` seed line per context
 * consumer so the template body's bare `$<local>` resolves to the active
 * provider value (or the `createContext` default). (#1297)
 */
export function generateContextConsumerSeed(ir: ComponentIR): string {
  return contextConsumerSeed(
    ir.metadata,
    c => `% my $${c.localName} = bf->use_context('${c.contextName}', ${contextDefaultPerl(c)});`,
  )
}

/**
 * Lower the plan's derived expressions in dependency order. Static values
 * arrive in the stash; an empty lowering emits no assignment.
 */
export function generateDerivedMemoSeed(ctx: MojoMemoContext, ir: ComponentIR, settlements: ServerValueSettlements): string {
  // Package G attached this to metadata at compile time; the `??` fallback
  // only covers hand-built metadata in older tests that predate the attached
  // plan — same shared function, so there's no divergence from the compiler.
  const plan = ir.metadata.ssrSeedPlan ?? computeSsrSeedPlan(ir.metadata)
  const lines: string[] = []
  for (const step of plan.steps) {
    if (step.kind !== 'derived') continue
    const errorsBefore = ctx.errors.length
    // `'value'` — this RHS is an assignment, not a render (#2696 review).
    const perl = ctx.convertExpressionToPerl(step.expr, step.parsed, 'value')
    const accepted = settlements.recordLowering(ir.metadata.componentName, step, perl, ctx.errors, errorsBefore)
    if (accepted === '') continue
    lines.push(`% my $${step.name} = ${perl};`)
  }
  return lines.length > 0 ? lines.join('\n') + '\n' : ''
}
