/**
 * The one answer to "which Input/Props field holds a child-component loop's
 * rows?" — shared by the adapter's struct, constructor and template
 * emitters and by the conformance harness's route-handler seeding, so the
 * four can never name it differently.
 */

import type { BindingScope, IRComponent, IRLoop, IRMetadata, ParsedExpr, TypeInfo } from '@barefootjs/jsx'
import type { CompileState } from './compile-state.ts'
import { capitalizeFieldName } from './go-naming.ts'

/**
 * Whether a loop's rows are a slice the constructor builds into one
 * Input/Props field (`<Name>s`): its body is a single child component and no
 * other loop's row encloses it (`enclosing`, the scope the loop itself sits
 * in). A child-component loop inside another loop's row has no such field:
 * its rows differ per enclosing row, and the constructor builds one slice
 * per loop site. It ranges over its own array instead, and its row
 * component renders like one nested in an element row, through the
 * once-built slot instance with the row's props and key applied per row.
 */
export function isRowsFieldLoop(loop: { readonly childComponent?: unknown }, enclosing: BindingScope): boolean {
  return loop.childComponent !== undefined && !enclosing.insideLoopRow()
}

/** What the adapter knows of a row component, from its own compile. */
export interface RowChildFacts {
  /** It renders components of its own, built under its scope id. */
  readonly rendersComponents: boolean
  /** A per-row value of this prop can't reach what its constructor derives from it. */
  staleWhenOverridden(propName: string): boolean
}

/**
 * The one decision whether a rows-field loop over a record also walks the map
 * itself (`Object.entries/keys/values(record).map(…)`), for a caller that
 * left the field empty. It does only when every row can be built that way:
 * the constructor computes each prop, or the row re-applies it. Otherwise the
 * loop renders its rows field alone, with no slot instance and no diagnostic
 * of its own. Only a source declared as a `Record` counts.
 */
export function rangesOverRecord(loop: IRLoop, row: IRComponent, state: CompileState, child: RowChildFacts): boolean {
  if (!loop.childComponent || !loop.objectIteration || loop.clientOnly || child.rendersComponents) return false
  const type = loop.arrayParsed && sourceType(loop.arrayParsed, state)
  if (!type || !isRecordType(type, state.currentTypeDefinitions, new Set())) return false
  const rowNames = new Set([loop.param, loop.index ?? '', ...(loop.paramBindings ?? []).map(b => b.name)])
  return rowBuildable(row, rowNames, state, child)
}

function rowBuildable(
  { props, children }: IRComponent,
  rowNames: ReadonlySet<string>,
  state: CompileState,
  child: RowChildFacts,
): boolean {
  const computable = (value: ParsedExpr | undefined): boolean =>
    !!value && (value.kind === 'literal'
      || !!loopDrivingProp(value, state.currentPropsParams, state.propsObjectName)
      || readsRow(value, rowNames, state))
  const propOk = (prop: (typeof props)[number]): boolean => {
    if (prop.value.kind === 'literal' || prop.value.kind === 'boolean-shorthand') return true
    return prop.value.kind === 'expression' && computable(prop.value.parsed)
      && (prop.name === 'key' || !child.staleWhenOverridden(prop.name))
  }
  const childOk = (node: (typeof children)[number]): boolean =>
    node.type === 'text' || (node.type === 'expression' && computable(node.parsed))
  return props.every(propOk)
    && children.every(childOk)
    && (children.length === 0 || !child.staleWhenOverridden('children'))
}

/** A row binding, or a member or index read that reaches one (`record[k]`, `v.name`). */
function readsRow(value: ParsedExpr, rowNames: ReadonlySet<string>, state: CompileState): boolean {
  if (value.kind === 'identifier') return rowNames.has(value.name)
  const isProp = (e: ParsedExpr) => !!loopDrivingProp(e, state.currentPropsParams, state.propsObjectName)
  const part = (e: ParsedExpr) => e.kind === 'literal' || isProp(e) || readsRow(e, rowNames, state)
  if (value.kind === 'member') return readsRow(value.object, rowNames, state)
  if (value.kind === 'index-access') {
    return part(value.object) && part(value.index) && (readsRow(value.object, rowNames, state) || readsRow(value.index, rowNames, state))
  }
  return false
}

/** The declared type of a prop read, or of a signal or memo getter call. */
function sourceType(source: ParsedExpr, state: CompileState): TypeInfo | undefined {
  if (source.kind === 'call') {
    if (source.callee.kind !== 'identifier' || source.args.length > 0) return undefined
    const name = source.callee.name
    return state.currentSignals.find(s => s.getter === name)?.type
      ?? state.currentMemos.find(m => m.name === name)?.type
  }
  const prop = loopDrivingProp(source, state.currentPropsParams, state.propsObjectName)
  return prop?.declaredType ?? prop?.type
}

/** `Record<K, V>`, directly, as the one non-nullish union arm, or through a type alias. */
function isRecordType(type: TypeInfo, definitions: IRMetadata['typeDefinitions'], seen: Set<string>): boolean {
  if (type.kind === 'union') {
    const arms = (type.unionTypes ?? []).filter(t => t.primitive !== 'null' && t.primitive !== 'undefined')
    return arms.length === 1 && isRecordType(arms[0], definitions, seen)
  }
  if (type.kind !== 'interface') return false
  const [name] = type.raw.split('<', 1)
  if (name === 'Record') return true
  const alias = definitions.find(d => d.name === name)?.aliasType
  if (!alias || seen.has(name)) return false
  return isRecordType(alias, definitions, seen.add(name))
}

interface PropsParamLike {
  readonly name: string
  readonly sourceName?: string
}

/**
 * The props param a loop's array reads directly — a destructured prop
 * binding (`items.map(…)`) or a member of the whole props object
 * (`props.items.map(…)`) — or undefined for any other array source. With a
 * whole `props` object a bare identifier is a local alias, not a prop.
 */
export function loopDrivingProp<P extends PropsParamLike>(
  arr: ParsedExpr | undefined,
  propsParams: readonly P[],
  propsObjectName: string | null | undefined,
): P | undefined {
  if (!arr) return undefined
  if (arr.kind === 'identifier') {
    if (propsObjectName) return undefined
    return propsParams.find(p => p.name === arr.name)
  }
  if (arr.kind === 'member' && !arr.computed && arr.object.kind === 'identifier' && arr.object.name === propsObjectName) {
    return propsParams.find(p => (p.sourceName ?? p.name) === arr.property)
  }
  return undefined
}

function propFieldNames(p: PropsParamLike): string[] {
  return [capitalizeFieldName(p.name), capitalizeFieldName(p.sourceName ?? p.name)]
}

/**
 * The component's other generated Props fields a renamed rows field must
 * not land on: every child-component loop's plain plural (`<ItemRow>` →
 * `ItemRows`) and every signal / memo field. Computed once per component
 * from the same IR by the adapter and the conformance harness.
 */
export function reservedRowsFieldNames(
  loopChildNames: Iterable<string>,
  stateFieldNames: Iterable<string>,
): Set<string> {
  return new Set([
    ...[...loopChildNames].map(name => `${name}s`),
    ...[...stateFieldNames].map(name => capitalizeFieldName(name)),
  ])
}

/**
 * The rows field of a loop over `<childName>`: the plural (`Items` for
 * `<Item>`), unless a props param already claims that Go field name — then
 * `<childName>Rows`, numbered when a prop or another generated field
 * (`reserved`, `reservedRowsFieldNames`) already has that name. A loop that
 * ranges over the very prop owning the plural (`tags.map(t => <Tag …/>)`)
 * is renamed too, whether its row forwards children (#3603) or not (#3616):
 * the constructor builds the rows FROM the prop (`propArrayLoopRowSource`),
 * so the prop keeps its own field and type, and the rows go to `TagRows`.
 */
export function nestedRowsFieldName(
  childName: string,
  propsParams: readonly PropsParamLike[],
  reserved: ReadonlySet<string> = new Set(),
): string {
  const plural = `${childName}s`
  if (!propsParams.some(p => propFieldNames(p).includes(plural))) return plural
  return numberedRowsField(childName, new Set([...propsParams.flatMap(propFieldNames), ...reserved]))
}

/** `<childName>Rows`, numbered past every name in `taken`. */
function numberedRowsField(childName: string, taken: ReadonlySet<string>): string {
  let name = `${childName}Rows`
  for (let n = 2; taken.has(name); n++) name = `${childName}Rows${n}`
  return name
}

/** One child-component loop site, as `findNestedComponents` reports it. */
export interface RowsFieldSite {
  readonly name: string
  readonly loopMarkerId?: string
}

/** A loop site's rows field and the constructor local that builds it. */
export interface RowsFieldAllocation {
  readonly field: string
  readonly varName: string
}

/** The key `allocateRowsFields` files a loop site under. */
export function rowsFieldSiteKey(site: Pick<RowsFieldSite, 'name' | 'loopMarkerId'>): string {
  return site.loopMarkerId ?? site.name
}

function lowerFirst(name: string): string {
  return `${name.charAt(0).toLowerCase()}${name.slice(1)}`
}

/**
 * The rows field of every child-component loop site in one component,
 * decided once and read by the struct, constructor and template emitters
 * and by the conformance harness (#3599). Each loop site gets its own
 * field: the first loop over `<Chip>` keeps `nestedRowsFieldName`'s name
 * (`Chips`), and a later loop over the same component — which ranges over
 * other data and forwards other children — takes `ChipRows` (numbered past
 * every prop, state and already-allocated field). The constructor local
 * follows the field (`chips`, `chipRows`).
 */
export function allocateRowsFields(
  sites: readonly RowsFieldSite[],
  propsParams: readonly PropsParamLike[],
  stateFieldNames: Iterable<string>,
): Map<string, RowsFieldAllocation> {
  const reserved = reservedRowsFieldNames(
    sites.map(s => s.name),
    stateFieldNames,
  )
  const taken = new Set([...propsParams.flatMap(propFieldNames), ...reserved])
  const allocated = new Map<string, RowsFieldAllocation>()
  const seenChildren = new Set<string>()
  for (const site of sites) {
    const key = rowsFieldSiteKey(site)
    if (allocated.has(key)) continue
    const first = !seenChildren.has(site.name)
    seenChildren.add(site.name)
    const field = first
      ? nestedRowsFieldName(site.name, propsParams, reserved)
      : numberedRowsField(site.name, taken)
    taken.add(field)
    allocated.set(key, { field, varName: first ? lowerFirst(`${site.name}s`) : lowerFirst(field) })
  }
  return allocated
}
