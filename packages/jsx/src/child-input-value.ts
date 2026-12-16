import { declaredValueType, declaredValueTypes } from './adapters/loop-row-type.ts'
import { evaluatedWalkContext, throughAliases, type EvaluatedAt, type EvaluatedWalkContext } from './evaluated-expr-walk.ts'
import { isEventHandlerName } from './event-handler-name.ts'
import type { ParsedExpr } from './expression-parser.ts'
import { localCall } from './local-call-body.ts'
import { BindingScope } from './scope/binding-scope.ts'
import { staticConstValue, staticIndexKey } from './static-const-member.ts'
import { decodeUndefinedMembers } from './ssr-defaults.ts'
import type { AttrValue, IRMetadata } from './types.ts'

/** Function values are determined in the caller's lexical scope. */
function functionValue(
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
  if (expr.kind === 'member' && expr.object.kind === 'identifier' &&
      expr.object.name === metadata.propsObjectName && !at.scope.isBound(expr.object.name)) {
    return metadata.propsParams.some(p => (p.sourceName ?? p.name) === expr.property && p.type.kind === 'function')
  }
  if (expr.kind === 'call') return callReturnsFunction(expr, metadata, ctx, at, seen)
  if (expr.kind === 'conditional') {
    return functionValue(expr.consequent, metadata, ctx, at, new Set(seen)) &&
      functionValue(expr.alternate, metadata, ctx, at, seen)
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
      ? functionValue(value, metadata, ctx, { scope: BindingScope.EMPTY, from: binding.scope }, seen)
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
    return functionValue(callee.body, metadata, ctx, { ...at, scope: at.scope.enterCallback(callee.params) }, seen)
  }
  if (callee.kind !== 'identifier' || at.scope.isBound(callee.name)) return false
  const binding = ctx.resolve(callee.name, at.from)
  if (!binding) return false
  if (binding.kind === 'signal' || binding.kind === 'memo') {
    if (binding.info.type.kind === 'function') return true
    const seed = binding.info.parsed
    return !!seed && functionValue(seed, metadata, ctx, { scope: BindingScope.EMPTY, from: binding.scope }, seen)
  }
  const call = localCall(binding)
  return call?.kind === 'inline' &&
    functionValue(call.body, metadata, ctx, { scope: BindingScope.EMPTY, from: binding.scope }, seen)
}

export function childInputIsFunction(
  expr: ParsedExpr | undefined,
  metadata: IRMetadata,
  scope = BindingScope.EMPTY,
  ctx = evaluatedWalkContext(metadata, { component: BindingScope.EMPTY, module: BindingScope.EMPTY }),
): boolean {
  return !!expr && functionValue(expr, metadata, ctx, { scope, from: 'component' })
}

/** Event-named child inputs go to the client. Provable data needs a diagnostic at the call site. */
export function classifyEventNamedChildInput(
  name: string | undefined,
  input: ParsedExpr | AttrValue | undefined,
  metadata: IRMetadata,
  scope = BindingScope.EMPTY,
): 'handler' | 'data' | undefined {
  if (name === undefined || !isEventHandlerName(name)) return undefined
  return isProvablyData(input, call => dataGetter(call, metadata, scope)) ? 'data' : 'handler'
}

const DATA_BINARY_OPERATORS = new Set([
  '+', '-', '*', '/', '%', '**', '<<', '>>', '>>>', '&', '|', '^',
  '<', '<=', '>', '>=', '==', '!=', '===', '!==', 'in', 'instanceof',
])

type GetterCall = Extract<ParsedExpr, { kind: 'call' }>

function isProvablyData(
  expr: ParsedExpr | AttrValue | undefined,
  getterIsData: (call: GetterCall) => boolean,
): boolean {
  switch (expr?.kind) {
    case 'expression':
      return !!expr.parts || isProvablyData(expr.parsed, getterIsData)
    case 'literal':
      return expr.value !== null
    case 'template':
    case 'template-literal':
    case 'object-literal':
    case 'array-literal':
    case 'boolean-attr':
    case 'boolean-shorthand':
      return true
    case 'unsupported':
      return expr.dataLiteral === true
    case 'unary':
      return ['!', '+', '-', '~'].includes(expr.op)
    case 'binary':
      return DATA_BINARY_OPERATORS.has(expr.op)
    case 'logical':
      return isProvablyData(expr.left, getterIsData) && isProvablyData(expr.right, getterIsData)
    case 'conditional':
      return isProvablyData(expr.consequent, getterIsData) && isProvablyData(expr.alternate, getterIsData)
    case 'call':
      return getterIsData(expr)
    default:
      return false
  }
}

function dataGetter(
  { callee, args }: GetterCall,
  metadata: IRMetadata,
  scope: BindingScope,
  seen: ReadonlySet<string> = new Set(),
): boolean {
  if (callee.kind !== 'identifier' || args.length || scope.isBound(callee.name) || seen.has(callee.name)) return false
  const { name } = callee
  const signal = metadata.signals.find(signal => signal.getter === name && !signal.isModule)
  if (!signal && !metadata.memos.some(memo => memo.name === name && !memo.isModule)) return false
  const step = metadata.ssrSeedPlan?.steps.find(step =>
    step.name === name && step.kind !== 'env-reader' && step.origin === (signal ? 'signal' : 'memo'))
  if (step?.kind === 'static') return (step.encoding ? decodeUndefinedMembers(step.value) : step.value) !== undefined
  const next = new Set([...seen, name])
  const seedScope = BindingScope.forComponent(metadata.propsObjectName ?? null)
  const getterIsData = (call: GetterCall) => dataGetter(call, metadata, seedScope, next)
  if (step?.kind === 'derived' && isDataSeed(step.parsed, metadata, seedScope, getterIsData)) return true
  return !!signal && isDataSeed(signal.parsed, metadata, seedScope, getterIsData)
}

function isDataSeed(
  expr: ParsedExpr | undefined,
  metadata: IRMetadata,
  scope: BindingScope,
  getterIsData: (call: GetterCall) => boolean,
): boolean {
  if (!expr) return false
  if (expr.kind === 'literal' || isProvablyData(expr, getterIsData)) return true
  // Follow other getters through the seed plan. Inferred types can describe
  // an expression inside a function initializer instead of the function.
  const types = { ...declaredValueTypes({ metadata }), signals: [], memos: [] }
  const type = declaredValueType(types, expr, scope)
  if (type?.kind === 'primitive' && type.primitive !== undefined && type.primitive !== 'undefined') return true
  if (type?.kind === 'array') return true

  // The parsed method name alone does not establish String.prototype.split.
  const receiver = stringSplitIndexReceiver(expr)
  if (!receiver) return false
  if (receiver.kind === 'literal') return receiver.literalType === 'string'
  return declaredValueType(types, receiver, scope)?.primitive === 'string'
}

function stringSplitIndexReceiver(expr: ParsedExpr): ParsedExpr | undefined {
  if (expr.kind !== 'member' && expr.kind !== 'index-access') return undefined
  const { object } = expr
  if (object.kind !== 'array-method' || object.method !== 'split') return undefined
  const key = expr.kind === 'index-access' ? staticIndexKey(expr.index) : expr.property
  const index = Number(key)
  if (!Number.isInteger(index) || index < 0 || index >= 2 ** 32 - 1 || String(index) !== key) return undefined
  return object.object
}
