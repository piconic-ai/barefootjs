/**
 * Reads of inherited or unresolved literal members also occur in template
 * positions and ordinary declarations, which have no seed step of their own.
 */
import { evaluatedWalkContext, throughAliases, walkEvaluated, type EvaluatedAt, type EvaluatedUse, type EvaluatedWalkContext } from '../evaluated-expr-walk.ts'
import type { ParsedExpr, ParsedStatement } from '../expression-parser.ts'
import { BindingScope } from '../scope/binding-scope.ts'
import { refuseComputedConstRead, spellStaticConstMember, staticIndexKey, type InheritedReadPlace, type StaticConstMemberSink } from '../static-const-member.ts'
import type { SeedRefusalCheck } from './seed-refusal-check.ts'
import type { ComponentIR } from '../types.ts'


/** Record BF101 for each inherited literal-const read the server render of `ir` performs. */
export function checkLiteralConstReads(ir: ComponentIR, sink: SeedRefusalCheck): void {
  const constants = ir.metadata.localConstants ?? []
  if (constants.length === 0) return
  const component = BindingScope.forComponent(ir.metadata.propsObjectName ?? null)
  const shared: Omit<Check, 'place'> = { ...evaluatedWalkContext(ir.metadata, { component, module: BindingScope.EMPTY }), sink }
  for (const { expr, scope, loc, role } of sink.positions) {
    // A component renders on the server whatever directive its prop carries.
    const place = { loc, deferrable: role !== 'prop' }
    refuseReads(expr, { scope, from: 'component' }, { ...shared, place }, 'value')
  }
  for (const read of sink.reads) {
    const check = { ...shared, place: { loc: read.loc } }
    const outer = shared.scopes[read.scope]
    if (read.expr) refuseReads(read.expr, { scope: outer, from: read.scope }, check, 'value')
    else if (read.block) {
      const parts = blockParts(read.block)
      const at = { scope: outer.enterCallback(parts.locals), from: read.scope }
      for (const expr of parts.exprs) refuseReads(expr, at, check, 'value')
    }
  }
}

/** The expressions parsed statements evaluate and the names they declare, nested `if` blocks included. */
function blockParts(statements: readonly ParsedStatement[], into: { exprs: ParsedExpr[]; locals: string[] } = { exprs: [], locals: [] }) {
  for (const s of statements) {
    if (s.kind === 'var-decl') {
      into.locals.push(s.name)
      into.exprs.push(s.init)
    } else if (s.kind === 'return') into.exprs.push(s.value)
    else {
      into.exprs.push(s.condition)
      blockParts(s.consequent, into)
      if (s.alternate) blockParts(s.alternate, into)
    }
  }
  return into
}

interface Check extends EvaluatedWalkContext {
  sink: StaticConstMemberSink
  place: InheritedReadPlace
}

function refuseReads(expr: ParsedExpr, at: EvaluatedAt, check: Check, use: EvaluatedUse): void {
  walkEvaluated(expr, at, check, (e, eAt, eUse) => {
    if (eUse === 'callee' || (e.kind !== 'member' && e.kind !== 'index-access')) return
    const key = e.kind === 'member' ? e.property : staticIndexKey(e.index)
    const isShadowed = (name: string): boolean => eAt.scope.isBound(name)
    const object = throughAliases(e.object, check.constants[eAt.from], isShadowed)
    if (key !== null) spellStaticConstMember(object, key, check.constants[eAt.from], isShadowed, check.sink, check.place)
    else if (e.kind === 'index-access') refuseComputedConstRead(object, check.constants[eAt.from], isShadowed, check.sink, check.place)
  }, use)
}
