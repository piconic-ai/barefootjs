/**
 * Reads of a component value no template can compute, where the server render
 * needs it (#4159).
 *
 * The shared substitution (`inlineComputedConsts`) gives every read it can a
 * value and leaves the rest as written, which renders empty. This refuses
 * what is left at the positions and declarations the server reads: the check
 * sink's, which already leave out a `/* @client *\/` position, an event
 * handler and a child input the child does not read.
 *
 * A value handed on whole to a receiver this file cannot see (a context
 * provider, an imported component) is left alone: whether it is read on the
 * server is unknown, and a function among it is only ever called in the
 * browser.
 */
import { walkEvaluated, evaluatedWalkContext, type EvaluatedAt } from '../evaluated-expr-walk.ts'
import type { ParsedExpr } from '../expression-parser.ts'
import { readStaticRecordEntry } from '../augment-inherited-props.ts'
import { BindingScope } from '../scope/binding-scope.ts'
import { staticIndexKey } from '../static-const-member.ts'
import type { ComponentIR } from '../types.ts'
import { computedConstContext, inlineComputedConsts, unreadableConstRead, type ComputedConstContext } from './computed-const.ts'
import { recordSeedRefusal, type SeedRefusalCheck } from './seed-refusal-check.ts'

interface ReadSite {
  source: Parameters<typeof recordSeedRefusal>[1]
  /** Handed on to a receiver whose server reads this file cannot see. */
  handedOn: boolean
  /** Passed to a child or a provider, where a function stays a browser-only value. */
  passed: boolean
  /** The value is printed as text, where JavaScript shows nothing for a function. */
  text: boolean
  loopArray: boolean
}

export function checkUnreadableReads(ir: ComponentIR, check: SeedRefusalCheck): void {
  if (!ir.metadata.localConstants?.some(c => c.parsed?.kind === 'unsupported' || c.containsArrow)) return
  const imported = new Set(ir.metadata.imports.flatMap(entry => entry.specifiers.map(s => s.alias || s.name)))
  const module = BindingScope.EMPTY
  const component = BindingScope.forComponent(ir.metadata.propsObjectName ?? null)
  const walk = evaluatedWalkContext(ir.metadata, { component, module })

  const contexts = new Map<BindingScope, ComputedConstContext>()
  const context = (scope: BindingScope): ComputedConstContext => {
    let found = contexts.get(scope)
    if (!found) contexts.set(scope, found = computedConstContext(ir.metadata, name => scope.isBound(name)))
    return found
  }

  const refuse = (expr: ParsedExpr, at: EvaluatedAt, site: ReadSite): void => {
    const inlined = inlineComputedConsts(expr, context(at.scope))
    walkEvaluated(inlined, at, { ...walk, entered: new Set() }, (e, eAt, _use, parent) => {
      // Read as it stands: the whole position, or an entry of a literal it builds.
      const whole = parent === undefined || parent.kind === 'object-literal' || parent.kind === 'array-literal'
      const ctx = context(eAt.scope)
      if (e.kind === 'identifier') {
        if (eAt.scope.isBound(e.name) || unreadableConstRead(e.name, ctx) !== 'value') return
        // A loop over such a const has the adapter's own refusal.
        if (whole && (site.handedOn || (site.loopArray && parent === undefined))) return
        record(e.name, site)
        return
      }
      if (e.kind !== 'member' && e.kind !== 'index-access' && e.kind !== 'array-method') return
      const { name, keys } = memberRoot(e)
      if (name === null || eAt.scope.isBound(name) || unreadableConstRead(name, ctx) !== 'members') return
      if (whole && (site.passed || site.text) && keys &&
        readStaticRecordEntry(name, keys, ctx.constants, n => eAt.scope.isBound(n)) === 'function') return
      record(name, site)
    })
  }

  const record = (name: string, { source }: ReadSite): void => {
    const advice = `Compute the value on the server and pass it as a prop`
    recordSeedRefusal(check, source,
      `'${name}' is read where no template can compute it: it holds a callback with no template form, or an object literal ` +
      `with a method, a getter, a setter, a computed key or a BigInt. The server render would show the value empty where JS computes it.`,
      `${advice}.`, `${advice}, or defer the read with /* @client */.`)
  }

  for (const position of check.positions) {
    const call = position.childCall
    if (call && check.readsSiblingInput && !check.readsSiblingInput(position, ir.metadata.propsObjectName)) continue
    refuse(position.expr, { scope: position.scope, from: 'component' }, {
      source: position.loc,
      handedOn: !!position.childProp && (!call || imported.has(call.name)),
      passed: !!position.childProp,
      text: position.role === 'text',
      loopArray: position.role === 'loop-array',
    })
  }
  for (const read of check.reads) {
    // A literal is read through its members, which the positions check.
    if (!read.expr || read.expr.kind === 'object-literal' || read.expr.kind === 'array-literal') continue
    refuse(read.expr, { scope: walk.scopes[read.scope], from: read.scope }, { source: read, handedOn: false, passed: false, text: false, loopArray: false })
  }
}

/** The identifier a member chain reads from, and the keys it reads when all are static. */
function memberRoot(expr: ParsedExpr): { name: string | null; keys: string[] | null } {
  let keys: string[] | null = []
  let current = expr
  while (current.kind === 'member' || current.kind === 'index-access' || current.kind === 'array-method') {
    const key: string | null = current.kind === 'member' ? current.property : current.kind === 'index-access' ? staticIndexKey(current.index) : current.method
    if (key === null) keys = null
    else keys?.unshift(key)
    current = current.object
  }
  return { name: current.kind === 'identifier' ? current.name : null, keys }
}
