import { evaluatedWalkContext, throughAliases, type EvaluatedAt, type EvaluatedWalkContext } from './evaluated-expr-walk.ts'
import type { ParsedExpr } from './expression-parser.ts'
import { localCall } from './local-call-body.ts'
import { BindingScope } from './scope/binding-scope.ts'
import { staticConstValue } from './static-const-member.ts'
import type { IRMetadata, IRProp } from './types.ts'

/** Function values are determined in the caller's lexical scope. */
export function childInputIsFunction(
  expr: ParsedExpr,
  metadata: IRMetadata,
  ctx: EvaluatedWalkContext,
  at: EvaluatedAt,
  seen = new Set<ParsedExpr>(),
): boolean {
  if (seen.has(expr)) return false
  seen.add(expr)
  if (expr.kind === 'arrow' || (expr.kind === 'unsupported' && expr.callable)) return true
  if (expr.kind === 'identifier') return nameIsFunction(expr.name, metadata, ctx, at, seen)
  if (expr.kind === 'call') return callReturnsFunction(expr, metadata, ctx, at, seen)
  if (expr.kind === 'conditional') {
    return childInputIsFunction(expr.consequent, metadata, ctx, at, new Set(seen)) &&
      childInputIsFunction(expr.alternate, metadata, ctx, at, seen)
  }
  const shadowed = (name: string) => at.scope.isBound(name)
  const constants = ctx.constants[at.from]
  return staticConstValue(throughAliases(expr, constants, shadowed), constants, shadowed)?.kind === 'arrow'
}

function nameIsFunction(
  name: string,
  metadata: IRMetadata,
  ctx: EvaluatedWalkContext,
  at: EvaluatedAt,
  seen: Set<ParsedExpr>,
): boolean {
  if (at.scope.isBound(name)) return false
  const binding = ctx.resolve(name, at.from)
  if (binding?.kind === 'function') return true
  if (binding?.kind === 'const') {
    const value = binding.info.parsed
    return value
      ? childInputIsFunction(value, metadata, ctx, { scope: BindingScope.EMPTY, from: binding.scope }, seen)
      : binding.info.type?.kind === 'function'
  }
  if (binding?.kind !== 'opaque') return false
  return metadata.signals.some(s => s.setter === name && (s.isModule ? 'module' : 'component') === binding.scope) ||
    metadata.propsParams.some(p => p.name === name && p.type.kind === 'function')
}

function callReturnsFunction(
  expr: Extract<ParsedExpr, { kind: 'call' }>,
  metadata: IRMetadata,
  ctx: EvaluatedWalkContext,
  at: EvaluatedAt,
  seen: Set<ParsedExpr>,
): boolean {
  const { callee } = expr
  if (callee.kind === 'arrow' && !callee.callKind) {
    return childInputIsFunction(callee.body, metadata, ctx, { ...at, scope: at.scope.enterCallback(callee.params) }, seen)
  }
  if (callee.kind !== 'identifier' || at.scope.isBound(callee.name)) return false
  const binding = ctx.resolve(callee.name, at.from)
  if (!binding) return false
  if (binding.kind === 'signal' || binding.kind === 'memo') {
    if (binding.info.type.kind === 'function') return true
    const seed = binding.info.parsed
    return !!seed && childInputIsFunction(seed, metadata, ctx, { scope: BindingScope.EMPTY, from: binding.scope }, seen)
  }
  const call = localCall(binding)
  return call?.kind === 'inline' &&
    childInputIsFunction(call.body, metadata, ctx, { scope: BindingScope.EMPTY, from: binding.scope }, seen)
}

export function childPropIsFunction(prop: IRProp, metadata: IRMetadata, scope = BindingScope.EMPTY): boolean {
  if (prop.value.kind !== 'expression') return false
  const expr = prop.value.parsed
  if (!expr) return false
  const ctx = evaluatedWalkContext(metadata, { component: BindingScope.EMPTY, module: BindingScope.EMPTY })
  return childInputIsFunction(expr, metadata, ctx, { scope, from: 'component' })
}
