/**
 * In-template memo / context seeding for the ERB template adapter.
 *
 * Ported from the Mojolicious adapter's `memo/seed.ts` (issue #2018 track D
 * lineage). Free functions taking an `ErbMemoContext` (built by the
 * adapter's `memoCtx` getter) so the cluster depends only on the recursive
 * expression entry, not the whole adapter class. These emit `<% v[:x] =
 * ...; %>` seed lines that let the template body's `v[:x]` resolve to a
 * derived signal/memo value or an active context value at SSR time. Mirror
 * of the Go adapter's `memo/*`, retargeted to the vars-Hash variable model.
 */

import {
  type ComponentIR,
  type ContextConsumer,
  contextConsumerSeed,
  emitDerivedSeedAssignments,
  type ServerValueSettlements,
} from '@barefootjs/jsx'

import type { ErbMemoContext } from '../emit-context.ts'
import { rubyStringLiteral } from '../lib/ruby-naming.ts'

/** Ruby literal for a context-consumer's `createContext` default. */
export function contextDefaultRuby(c: ContextConsumer): string {
  const d = c.defaultValue
  if (d === undefined) return 'bf.undefined'
  if (d === null) return 'nil'
  if (typeof d === 'string') return rubyStringLiteral(d)
  if (typeof d === 'boolean') return d ? 'true' : 'false'
  return String(d)
}

/**
 * Emit one `<% v[:<local>] = bf.use_context(...) %>` seed line per context
 * consumer so the template body's `v[:<local>]` resolves to the active
 * provider value (or the `createContext` default).
 */
export function generateContextConsumerSeed(ir: ComponentIR): string {
  return contextConsumerSeed(
    ir.metadata,
    c => `<% v[:${c.localName}] = bf.use_context('${c.contextName}', ${contextDefaultRuby(c)}) %>`,
  )
}

/**
 * Lower the plan's derived expressions in dependency order. Static values
 * arrive in the stash; an empty lowering emits no assignment.
 */
export function generateDerivedMemoSeed(ctx: ErbMemoContext, ir: ComponentIR, settlements: ServerValueSettlements): string {
  return emitDerivedSeedAssignments(
    ir, settlements, ctx.errors,
    step => ({ text: ctx.convertExpressionToRuby(step.expr, step.parsed, 'value') }),
    (name, { text }) => `<% v[:${name}] = ${text} %>`,
  )
}
