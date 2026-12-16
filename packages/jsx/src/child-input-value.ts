import { declaredValueType, declaredValueTypes } from './adapters/loop-row-type.ts'
import { evaluatedWalkContext, throughAliases, type EvaluatedAt, type EvaluatedWalkContext } from './evaluated-expr-walk.ts'
import { isEventHandlerName } from './event-handler-name.ts'
import type { ParsedExpr } from './expression-parser.ts'
import { localCall } from './local-call-body.ts'
import { BindingScope, type LoopValueType } from './scope/binding-scope.ts'
import { staticConstValue, staticIndexKey } from './static-const-member.ts'
import { decodeUndefinedMembers } from './ssr-defaults.ts'
import type { AttrValue, IRMetadata, TypeDefinition } from './types.ts'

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
  return isProvablyData(input, dataEvidence(metadata, scope)) ? 'data' : 'handler'
}

const DATA_BINARY_OPERATORS = new Set([
  '+', '-', '*', '/', '%', '**', '<<', '>>', '>>>', '&', '|', '^',
  '<', '<=', '>', '>=', '==', '!=', '===', '!==', 'in', 'instanceof',
])

type GetterCall = Extract<ParsedExpr, { kind: 'call' }>
type DataType = 'value' | 'primitive-receiver' | 'string-receiver' | 'seed'

interface DataEvidence {
  declared: (expr: ParsedExpr, requirement?: DataType) => boolean
  getter: (call: GetterCall) => boolean
}

function dataEvidence(metadata: IRMetadata, scope: BindingScope, seen?: ReadonlySet<string>): DataEvidence {
  const types = {
    ...declaredValueTypes({ metadata }),
    declaredReads: 'props' as const,
    signals: [],
    memos: [],
    constants: metadata.localConstants
      .filter(constant => constant.typeAnnotation)
      .map(constant => ({ name: constant.name, type: constant.type })),
    propAliases: new Map(metadata.localConstants.flatMap(constant =>
      constant.propsDestructure ? [[constant.name, constant.propsDestructure.sourceKey] as const] : [])),
  }
  return {
    declared: (expr, requirement = 'value') =>
      isDeclaredDataType(declaredValueType(types, expr, scope), metadata.typeDefinitions, requirement),
    getter: call => dataGetter(call, metadata, scope, seen),
  }
}

/** Check every declared alternative without treating a missing type as an empty object. */
function isDeclaredDataType(
  type: LoopValueType | null,
  definitions: readonly TypeDefinition[],
  requirement: DataType,
  seen: ReadonlySet<string> = new Set(),
): boolean {
  if (requirement === 'seed') {
    return type?.kind === 'array' ||
      (type?.kind === 'primitive' && type.primitive !== undefined && type.primitive !== 'undefined')
  }
  if (type?.kind === 'union') {
    return !!type.unionTypes?.length && type.unionTypes.every(member => isDeclaredDataType(member, definitions, requirement, seen))
  }
  if (type?.kind === 'interface') return namedDataType(type.raw, definitions, requirement, seen)
  if (type?.kind === 'primitive') return primitiveDataType(type.primitive, requirement)
  if (requirement !== 'value') return false
  return type?.kind === 'array' || (type?.kind === 'object' && type.properties !== undefined && !type.hasCallSignatures)
}

function primitiveDataType(primitive: string | undefined, requirement: DataType): boolean {
  if (requirement === 'string-receiver') return primitive === 'string'
  if (requirement === 'value') return primitive !== undefined
  return primitive === 'string' || primitive === 'number' || primitive === 'boolean'
}

function namedDataType(
  name: string | undefined,
  definitions: readonly TypeDefinition[],
  requirement: DataType,
  seen: ReadonlySet<string>,
): boolean {
  if (!name || name === 'Function' || seen.has(name)) return false
  const matches = definitions.filter(definition => definition.name === name)
  const next = new Set(seen).add(name)
  const accepts = (type: LoopValueType) => isDeclaredDataType(type, definitions, requirement, next)
  return matches.length > 0 && matches.every(definition => acceptsDefinition(definition, requirement, accepts))
}

function acceptsDefinition(
  definition: TypeDefinition,
  requirement: DataType,
  accepts: (type: LoopValueType) => boolean,
): boolean {
  if (definition.generic || definition.hasCallSignatures) return false
  if (definition.aliasType) return accepts(definition.aliasType)
  return requirement === 'value' && definition.properties !== undefined && (definition.inherits?.every(accepts) ?? true)
}

function isProvablyData(expr: ParsedExpr | AttrValue | undefined, evidence: DataEvidence): boolean {
  switch (expr?.kind) {
    case 'expression':
      return !!expr.parts || isProvablyData(expr.parsed, evidence)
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
      return expr.dataLiteral === true || isProvablyData(expr.wrappedValue, evidence)
    case 'unary':
      return ['!', '+', '-', '~'].includes(expr.op)
    case 'binary':
      return DATA_BINARY_OPERATORS.has(expr.op)
    case 'logical':
      return isProvablyData(expr.left, evidence) && isProvablyData(expr.right, evidence)
    case 'conditional':
      return isProvablyData(expr.consequent, evidence) && isProvablyData(expr.alternate, evidence)
    default:
      return !!expr && isDataRead(expr, evidence)
  }
}

function isDataRead(expr: ParsedExpr | AttrValue, evidence: DataEvidence): boolean {
  switch (expr.kind) {
    case 'identifier':
      return evidence.declared(expr)
    case 'member':
      return evidence.declared(expr) || isStringSplitIndex(expr, evidence)
    case 'index-access':
      return isStringSplitIndex(expr, evidence)
    case 'call':
      return evidence.getter(expr) ||
        (expr.callee.kind === 'member' && evidence.declared(expr.callee.object, 'primitive-receiver'))
    case 'array-method':
      return evidence.declared(expr.object, 'primitive-receiver')
    default:
      return false
  }
}

function isStringSplitIndex(
  expr: Extract<ParsedExpr, { kind: 'member' | 'index-access' }>,
  evidence: DataEvidence,
): boolean {
  const { object } = expr
  if (object.kind !== 'array-method' || object.method !== 'split') return false
  const key = expr.kind === 'index-access' ? staticIndexKey(expr.index) : expr.property
  const index = Number(key)
  if (!Number.isInteger(index) || index < 0 || index >= 2 ** 32 - 1 || String(index) !== key) return false
  const receiver = object.object
  return receiver.kind === 'literal' ? receiver.literalType === 'string' : evidence.declared(receiver, 'string-receiver')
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
  const seedScope = BindingScope.forComponent(metadata.propsObjectName ?? null)
  const evidence = dataEvidence(metadata, seedScope, new Set(seen).add(name))
  if (step?.kind === 'derived' && isDataSeed(step.parsed, metadata, seedScope, evidence)) return true
  return isDataSeed(signal?.parsed, metadata, seedScope, evidence)
}

function isDataSeed(
  expr: ParsedExpr | undefined, metadata: IRMetadata, scope: BindingScope, evidence: DataEvidence,
): boolean {
  if (!expr) return false
  if (expr.kind === 'literal' || isProvablyData(expr, evidence)) return true
  // Other getter calls are followed through the seed plan. Inferred getter
  // types can describe a value read inside a function initializer.
  const types = { ...declaredValueTypes({ metadata }), signals: [], memos: [] }
  return isDeclaredDataType(declaredValueType(types, expr, scope), metadata.typeDefinitions, 'seed')
}
