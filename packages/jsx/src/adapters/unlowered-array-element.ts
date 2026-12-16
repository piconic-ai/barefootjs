/**
 * An array spread can be built inline or in a const/function reached by the
 * template. Those reads have no seed step to carry the refusal.
 */
import { evaluatedWalkContext, walkEvaluated, type EvaluatedAt, type EvaluatedWalkContext } from '../evaluated-expr-walk.ts'
import type { ParsedExpr } from '../expression-parser.ts'
import { BindingScope } from '../scope/binding-scope.ts'
import type { ComponentIR } from '../types.ts'
import { recordSeedRefusal, seedSubject, type SeedRefusalCheck } from './seed-refusal-check.ts'

const advice = 'List the elements without a spread'

export function checkArrayElements(ir: ComponentIR, check: SeedRefusalCheck): void {
  const ctx = evaluatedWalkContext(ir.metadata, { component: BindingScope.EMPTY, module: BindingScope.EMPTY })
  for (const { expr, loc, role, scope } of check.positions) {
    if (!holdsUnloweredArrayElement(expr, { scope, from: 'component' }, ctx)) continue
    const message =
      'This expression builds an array literal with an element no template lowers (a spread, `[...xs, y]`), ' +
      'in place or in a function it calls. The server render would show it empty where JS shows the computed value.'
    recordSeedRefusal(check, loc, message, advice + '.', role === 'prop' ? undefined : escape('the read'))
  }
  for (const read of check.reads) {
    // Module spreads are handled where the template reads them.
    if (read.scope === 'module' || !read.expr) continue
    if (!holdsUnloweredArrayElement(read.expr, { scope: BindingScope.EMPTY, from: read.scope }, ctx)) continue
    const { kind, name } = read
    const message =
      `${seedSubject[kind](name)} an array literal with an element no template lowers (a spread, \`[...xs, y]\`). ` +
      `The server render would show '${name}' empty where JS shows the computed array.`
    recordSeedRefusal(check, read, message, advice + '.', check.readByChild(read) ? undefined : escape(`the reads of '${name}'`))
  }
}

function escape(read: string): string {
  return `${advice}, or defer ${read} to the client with /* @client */.`
}

function holdsUnloweredArrayElement(expr: ParsedExpr, at: EvaluatedAt, ctx: EvaluatedWalkContext): boolean {
  let found = false
  walkEvaluated(expr, at, { ...ctx, entered: new Set() }, (e) => {
    if (e.kind === 'array-literal' && e.elements.some(el => el.kind === 'unsupported')) found = true
  })
  return found
}
