/**
 * `checkStatementWrites` (#3719, BF101): a binding a component-body statement
 * writes after its declaration (`local.push('z')`, `label = other()`,
 * `config[k] = v` in a loop) is refused where the compiled output would read
 * the value it had before the statement ran while JavaScript reads the
 * written one. Uniform across every adapter, Hono included.
 *
 * A template renders a binding from its declaration: the server templates,
 * the reference adapter's server function and the client template all carry
 * the component body's declarations, never the statements between them. The
 * client's init does run the statements, but after every signal, memo and
 * constant is declared. So a read is wrong exactly where JavaScript
 * evaluates it AFTER the write:
 *
 *   - **A server read after the write.** The markup is evaluated last, so a
 *     template position (text, an element attribute, a condition, a loop
 *     array) that reads the written binding itself, or through a function it
 *     calls, observes the write. So does a signal seed, memo or constant the
 *     server render reads when it is declared after the statement. One
 *     declared BEFORE the statement was computed from the binding as
 *     declared in JavaScript too, and compiles when what it took from the
 *     binding cannot change afterwards: a primitive (`local.length`), or a
 *     copy of an array or object whose own slots are what the statement
 *     changes (`[...local]` before `local.push('z')`). It is refused when
 *     the write is in place and it may hold the written object itself
 *     (`const alias = local`), or a copy that shares the object written
 *     (`[...rows]` before `rows[0].done = true`): the markup then reads the
 *     written object through it. Deferring a position to the client with
 *     `/* @client *\/` skips it: the client evaluates the position after the
 *     statements ran.
 *   - **An init-time read after the write.** In a client component, a signal
 *     seed, a memo or a constant declared after the statement computes
 *     something from the binding when it is created, directly or through a
 *     function it calls. Init creates it before the statement runs, whoever
 *     reads it later, so `/* @client *\/` is no way out. A declaration that
 *     only captures the binding in a function it creates
 *     (`{ read: () => local.length }`), or stores a function without calling
 *     it, reads nothing yet and compiles; so does one that only holds an
 *     object a statement changes in place (`const alias = local`), which is
 *     the same object once the statement ran.
 *
 * Which of these a declaration does with each name is a Phase 1 fact
 * (`valueUses`, `value-uses.ts`). A declaration also uses what the other
 * signals, memos, constants and functions it uses hold or read, transitively
 * (`usesThroughOthers`): `box.read()` after `const box = { read: () =>
 * local.length }` runs the closure where it stands, and `alias.length` after
 * `const alias = local` reads `local`, wherever `box` and `alias` are
 * declared. What such a declaration took BEFORE the write keeps what it
 * took: `copy.length` after `const copy = [...local]` and `local.push('z')`
 * reads a copy the push does not change (a write to an element the copy
 * shares, `rows[0].done = true`, does show through it), but a closure the
 * copy keeps (`{ ...{ read: () => local.length } }`) reads `local` when it
 * is called. The differential audit
 * (`packages/client/__tests__/runtime/issue-3719-write-audit.test.ts`)
 * mounts every program of a small grammar of these shapes it accepts and
 * compares it with JS.
 *
 * A write to one member of the props object (`props.items.push('z')`) is
 * observed only by a read of that member: `props.title` beside it compiles.
 * A write to the props object as a whole, or to a member no name stands for
 * (`props[key] = v`), is observed by every read of it
 * (`InitStatementInfo.mutatedMembers`).
 *
 * A child input is a server read when the receiver may read it during SSR.
 * A write inside a function the statement only defines (an event listener, a
 * timer callback) is not a write here: it runs later, where every reader
 * sees it. A callback the statement runs where it stands
 * (`xs.forEach(x => out.push(x))`) is one.
 *
 * A pure `let` reassignment directly after its declaration never reaches
 * this check: `foldRenderReassignmentsInSource` folds it into the
 * initializer, and no statement is left.
 */

import { mapParsedExpr, type ParsedExpr } from './expression-parser.ts'
import type { AnalyzerContext } from './analyzer-context.ts'
import { childInputReadFilter } from './child-server-reads.ts'
import { localBindings, type LocalBindingResolver } from './local-call-body.ts'
import { isServerComponent } from './server-component.ts'
import { walkServerReads, type ServerReadWalkOptions } from './server-read-walk.ts'
import type { ClientInitDeclaration, CompilerError, ComponentIR, DestructureDefaultWrite, InitStatementInfo, IRMetadata, SourceLocation, TypeInfo } from './types.ts'
import type { ValueUse } from './value-uses.ts'

/** What the body's statements write to one binding. */
interface Writer {
  /** The first statement that writes it. */
  statement: { loc: SourceLocation }
  fromDefault?: true
  bodyPatternStart?: SourceLocation
  /** The members written, when every write names one; `null` for a write to the whole binding. */
  members: Set<string> | null
  /** Whether a statement changes the value in place. */
  inPlace: boolean
  /** Whether a statement rebinds the name. */
  reassigned: boolean
  /** Whether an in-place write changes an object the value holds, not the value's own slots. */
  deep: boolean
}

/** A declaration init evaluates where it stands, with the names its expression reads. */
interface EagerDeclaration {
  name: string
  subject: string
  loc: SourceLocation
  reads: ReadonlySet<string> | undefined
  /** How evaluating it uses each name; unset when Phase 1 recorded none. */
  uses: ReadonlyMap<string, ReadonlySet<ValueUse>> | undefined
  expr: ParsedExpr | undefined
  type: TypeInfo | null | undefined
}

/** The members of a binding one expression reads; `null` for the whole binding, or an expression with no tree. */
type MembersRead = ReadonlySet<string> | null

/** What the three passes of {@link checkStatementWrites} share. */
interface Check {
  ir: ComponentIR
  resolve: LocalBindingResolver
  writers: ReadonlyMap<string, Writer>
  eager: readonly EagerDeclaration[]
  mapLocation: (loc: SourceLocation) => SourceLocation
  defaults: boolean
  walkOptions: ServerReadWalkOptions
  /** The written bindings a declaration reads and whether emission preserves each read. */
  writtenReads: (declaration: EagerDeclaration) => WrittenRead[]
  /** Record one error per written binding. */
  refuse: (name: string, error: CompilerError) => void
}

interface WrittenRead {
  name: string
  writer: Writer
  /** Whether a read is affected by reorder or by splitting the binding's default. */
  affected: boolean
  /** How evaluating the declaration uses the binding. */
  uses: ReadonlySet<ValueUse>
}

interface DefaultWriteInit {
  order: ReadonlyMap<string, number>
  usedNames: ReadonlySet<string>
  declarations: ReadonlyMap<string, ClientInitDeclaration>
}

/** Record BF101 when a read depends on a write that emission cannot preserve. */
export function checkStatementWrites(
  ir: ComponentIR, errors: CompilerError[], timing?: AnalyzerContext['reassignmentDiagnostics'],
  readsChildInput?: ServerReadWalkOptions['readsChildInput'],
  emitsTemplates = true,
): void {
  const firstError = errors.length
  // A mount runs the body statements before passing props to its children.
  const walkOptions: ServerReadWalkOptions = emitsTemplates ? {
    startsAt: position => position.role !== 'prop' || position.childCall !== undefined,
    readsChildInput: readsChildInput ?? childInputReadFilter(() => undefined),
  } : {
    startsAt: position => position.role !== 'prop',
  }
  checkWrites(ir, errors, timing?.mapLocation ?? (loc => loc), walkOptions)
  for (const error of timing?.refusals ?? []) {
    if (!errors.slice(firstError).some(existing => sameWriteLocation(existing.loc, error.loc))) errors.push(error)
  }
}

function sameWriteLocation(a: SourceLocation | undefined, b: SourceLocation | undefined): boolean {
  return !!a && !!b && a.file === b.file && a.start.line === b.start.line && a.start.column === b.start.column
}

function checkWrites(
  ir: ComponentIR, errors: CompilerError[], mapLocation: Check['mapLocation'],
  walkOptions: ServerReadWalkOptions,
): void {
  const resolve = localBindings({ ...ir.metadata, localConstants: ir.metadata.localConstants ?? [] })
  checkWriters(ir, errors, mapLocation, resolve, statementWriters(ir.metadata.initStatements ?? [], resolve), false, walkOptions)
  const defaults = ir.metadata.destructureDefaultWrites
  // Defaults run where declared, and their writes can also feed child props.
  // Keep them separate from the body-statement check's timing and escapes.
  if (defaults?.length) checkWriters(ir, errors, mapLocation, resolve, defaultWriters(defaults), true, {})
}

function checkWriters(
  ir: ComponentIR, errors: CompilerError[], mapLocation: Check['mapLocation'],
  resolve: LocalBindingResolver, writers: Check['writers'], defaults: boolean, walkOptions: ServerReadWalkOptions,
): void {
  if (writers.size === 0) return
  const refused = new Set<string>()
  const eager = eagerDeclarations(ir.metadata, defaults)
  const others: Others = {
    holders: new Map(eager.map(d => [d.name, { uses: d.uses instanceof Map ? d.uses : opaqueUses(d.reads), loc: d.loc }])),
    functions: lazyReads(ir.metadata),
  }
  const check: Check = {
    ir,
    resolve,
    writers,
    eager,
    mapLocation,
    defaults,
    walkOptions,
    writtenReads: declaration => writtenReadsOf(declaration, writers, others, ir.metadata.propsObjectName ?? null),
    refuse: (name, error) => {
      if (refused.has(name)) return
      refused.add(name)
      errors.push(error)
    },
  }
  if (!isServerComponent(ir)) {
    if (defaults) refuseDisorderedDefaultReads(check, others)
    else refuseInitReadsAfterWrite(check)
  }
  refuseMarkupReads(check)
  refuseServerReadDeclarations(check)
}

/** In a client component: a signal seed, memo or constant declared after the write, which init computes before it. */
function refuseInitReadsAfterWrite({ eager, writtenReads, refuse, mapLocation }: Check): void {
  for (const declaration of eager) {
    for (const { name, writer, affected, uses } of writtenReads(declaration)) {
      if (!affected || !computedTooEarly(writer, uses)) continue
      refuse(name, initReadError(name, declaration, mapLocation(writer.statement.loc)))
    }
  }
}

/**
 * Defaults can already run in init's declaration phase. Compare the order
 * that phase actually emits with source order, including writers dropped
 * from init or left in a prop fallback that is evaluated at its use site.
 */
function refuseDisorderedDefaultReads(check: Check, others: Others): void {
  const { ir, eager, refuse, mapLocation } = check
  const init = ir.metadata.clientAnalysis?.defaultWriteInit
  if (!init) return
  const positions = { ...init, order: new Map(init.order.map((name, index) => [name, index])) }
  for (const write of ir.metadata.destructureDefaultWrites ?? []) {
    if (disordersDefaultRead(write, eager, positions, others, ir.metadata.propsObjectName ?? null)) {
      refuse(write.name, defaultWriteError(write.name, mapLocation(write.loc)))
    }
  }
}

function disordersDefaultRead(
  write: DestructureDefaultWrite,
  eager: readonly EagerDeclaration[],
  init: DefaultWriteInit,
  others: Others,
  propsObject: string | null,
): boolean {
  const { order, usedNames } = init
  const writerIndex = order.get(write.initializerName)
  if (defaultWriteCannotRun(write, writerIndex, init)) return true
  const writers = defaultWriters([write])
  for (const declaration of eager) {
    if (sameWriteLocation(declaration.loc, write.loc)) continue
    const index = order.get(declaration.name)
    // A parameter default inlined at a use site runs after the eager locals.
    if (index === undefined && (propsObject !== null || !usedNames.has(declaration.name))) continue
    const observesWrite = writerIndex !== undefined && (index ?? Infinity) > writerIndex
    if (isAfter(declaration.loc, write.loc) === observesWrite) continue
    if (writtenReadsOf(declaration, writers, others, propsObject).some(read => computedTooEarly(read.writer, read.uses))) return true
  }
  return false
}

function defaultWriteCannotRun(
  write: DestructureDefaultWrite,
  writerIndex: number | undefined,
  init: DefaultWriteInit,
): boolean {
  const { order, usedNames } = init
  if (writerIndex === undefined) {
    // The target can be read directly after init, or the assigning default
    // can run as an inline fallback against a binding init never declared.
    return usedNames.has(write.name) || usedNames.has(write.initializerName)
  }
  const targetIndex = order.get(write.name)
  if (targetIndex === undefined || targetIndex >= writerIndex) return true
  return hasLateDefaultHelper(write, writerIndex, init)
}

/** Follow the init plan's dependencies, including helpers held by other locals. */
function hasLateDefaultHelper(write: DestructureDefaultWrite, writerIndex: number, { order, declarations }: DefaultWriteInit): boolean {
  const pending = new Set([write.initializerName])
  for (const name of pending) {
    const declaration = declarations.get(name)
    if (!declaration) continue
    for (const reference of declaration.references) {
      if (name === write.initializerName && !hasAny(write.initializerUses.get(reference) ?? new Set(), EAGER_USES)) continue
      // An alias can read the helper before the default calls the alias.
      const useIndex = declaration.eagerReferences?.has(reference) ? (order.get(name) ?? writerIndex) : writerIndex
      const helperIndex = order.get(reference)
      if (declarations.get(reference)?.callable && helperIndex !== undefined && helperIndex >= Math.min(useIndex, writerIndex)) return true
      pending.add(reference)
    }
  }
  return false
}

/** The template's reads, including child SSR inputs and called functions. */
function refuseMarkupReads({ ir, resolve, writers, refuse, mapLocation, walkOptions }: Check): void {
  const propsObject = ir.metadata.propsObjectName ?? null
  walkServerReads(
    ir,
    (read) => {
      const writer = writers.get(read.name)
      // A module const the component hides under the same name is not the binding the statement writes.
      if (writer && resolve(read.name, 'component')?.scope === read.scope) refuse(read.name, writeReadError(read.name, writer, mapLocation))
    },
    {
      visitProp: (name, expr) => {
        const writer = writers.get(name)
        if (writer && overlaps(writer, name === propsObject ? membersRead(expr, name) : null)) refuse(name, writeReadError(name, writer, mapLocation))
      },
      ...walkOptions,
      followsThrough: read => read.kind === 'function',
    },
  )
}

/** The signal seeds, memos and constants the server render reads: each evaluated where it is declared. */
function refuseServerReadDeclarations({ ir, eager, writtenReads, refuse, mapLocation, defaults, walkOptions }: Check): void {
  const serverRead = new Set<string>()
  const visitProp = defaults ? (name: string) => serverRead.add(name) : undefined
  walkServerReads(ir, (read) => {
    if (read.scope === 'component' && read.kind !== 'function') serverRead.add(read.name)
  }, { ...walkOptions, visitProp })
  for (const declaration of eager) {
    if (!serverRead.has(declaration.name)) continue
    for (const { name, writer, affected, uses } of writtenReads(declaration)) {
      // A declaration that took the object before the write can also observe
      // an in-place mutation to it.
      if (affected || mayHoldWrittenObject(declaration, writer, uses)) refuse(name, writeReadError(name, writer, mapLocation))
    }
  }
}

/** Every eager use: the declaration computes something from the name where it stands. */
const EAGER_USES: readonly ValueUse[] = ['alias', 'copy', 'read', 'call', 'opaque']
/** The uses whose result does not follow a later in-place write: a value computed, or copied, from the object. */
const SNAPSHOT_USES: readonly ValueUse[] = ['copy', 'read', 'call', 'opaque']
/** The uses that may leave the declaration holding the object itself, or one it holds. */
const HOLDING_USES: readonly ValueUse[] = ['alias', 'opaque', 'deferred']

function hasAny(uses: ReadonlySet<ValueUse>, kinds: readonly ValueUse[]): boolean {
  return kinds.some(kind => uses.has(kind))
}

/**
 * In a client component, whether a declaration created before the statement
 * runs (init's order) differs from one created after it (JS's): it computed
 * something from a name the statement rebinds, or a snapshot of an object
 * the statement changes in place.
 */
function computedTooEarly(writer: Writer, uses: ReadonlySet<ValueUse>): boolean {
  if (writer.reassigned && hasAny(uses, EAGER_USES)) return true
  return writer.inPlace && hasAny(uses, SNAPSHOT_USES)
}

/**
 * Whether a declaration made before an in-place write may show that write
 * to a later reader: it holds the written object, a function that reads it,
 * or a shallow copy that shares the object written.
 */
function mayHoldWrittenObject(declaration: EagerDeclaration, writer: Writer, uses: ReadonlySet<ValueUse>): boolean {
  if (!writer.inPlace || declaration.type?.kind === 'primitive') return false
  return hasAny(uses, HOLDING_USES) || (writer.deep && uses.has('copy'))
}

function writtenReadsOf(
  declaration: EagerDeclaration,
  writers: ReadonlyMap<string, Writer>,
  others: Others,
  propsObject: string | null,
): WrittenRead[] {
  const found: WrittenRead[] = []
  for (const [name, writer] of writers) {
    const uses = new Set(usesOf(declaration, name))
    const through = usesThroughOthers(declaration, others, name, writer)
    for (const use of through) uses.add(use)
    if (uses.size === 0) continue
    // A member read is told apart only on the props object, and only when
    // the declaration's own expression is all that reads it.
    const members = name === propsObject && through.size === 0 ? membersRead(declaration.expr, name) : null
    if (overlaps(writer, members)) found.push({ name, writer, affected: affectedByWrite(declaration.loc, writer), uses })
  }
  return found
}

/** How evaluating `declaration` uses `name`: Phase 1's answer, or an opaque use of every name it mentions. */
function usesOf(declaration: EagerDeclaration, name: string): Iterable<ValueUse> {
  if (declaration.uses instanceof Map) return declaration.uses.get(name) ?? []
  return declaration.reads instanceof Set && declaration.reads.has(name) ? ['opaque'] : []
}

/** The component's other declarations a declaration can reach a written binding through. */
interface Others {
  /** Each signal, memo and constant init evaluates in place: the names it uses, with how (`usesOf`), and where it is declared. */
  holders: ReadonlyMap<string, { uses: ReadonlyMap<string, ReadonlySet<ValueUse>>; loc: SourceLocation }>
  /** The names each of the component's functions reads, by the function's name. */
  functions: ReadonlyMap<string, ReadonlySet<string> | undefined>
}

/**
 * How a declaration reaches what another one holds, from its own use of
 * that one: it holds it (`alias`), keeps it in a function it does not call
 * (`deferred`), computes only a primitive from it or from what calling it
 * returns (`read`), or does anything else with it (`opaque`: a member read,
 * a spread, a call whose result it keeps may read or call whatever it holds).
 */
type Reach = 'alias' | 'deferred' | 'read' | 'opaque'

/**
 * Which writes to the written binding a path through other declarations
 * observes. Only the LAST step of the path decides it, the one that reaches
 * the binding itself: every step above it reaches a value that holds what
 * that step holds (an alias or a copy of a holder shares the objects the
 * holder keeps), and a function on the path reads its names when it is
 * called. The last step observes any write (`0`) when it is a function that
 * reads the binding or a declaration declared after the write; only an
 * in-place write (`1`) when a declaration declared before the write took the
 * object (a reassignment leaves it the object it took); only an in-place
 * write to an object the binding holds (`2`) when it took a shallow copy
 * before the write (the copy's own slots are its own).
 */
type Observes = 0 | 1 | 2

/** One step of a path: a name a declaration reaches, and how. */
interface Step {
  name: string
  reach: Reach
}

/**
 * What `declaration` does with `target`, which `writer` writes, through the
 * other declarations it uses: what it uses ITSELF is `usesOf`'s, but a name
 * another declaration holds is used too when `declaration` uses that one
 * (`const box = { read: () => local.length }` then `box.read()`, or
 * `const alias = local` then `alias.length`), transitively. A signal, memo
 * or constant holds what its own value keeps of a name (an `alias`, a
 * `copy`, an `opaque` or a `deferred` use of it), not a primitive it
 * computed from it; a function reads every name it mentions when it runs.
 * What a declaration took before the write keeps what it took
 * ({@link Observes}): `copy.length` after `const copy = [...local]` and
 * `local.push('z')` reads the copy, which the push does not change.
 */
function usesThroughOthers(declaration: EagerDeclaration, others: Others, target: string, writer: Writer): Set<ValueUse> {
  const found = new Set<ValueUse>()
  const seen = new Set<string>()
  const pending: Step[] = []
  const enter = (step: Step): void => {
    const key = `${step.reach} ${step.name}`
    if (step.name === declaration.name || seen.has(key)) return
    seen.add(key)
    pending.push(step)
  }
  const own = declaration.uses instanceof Map ? declaration.uses : opaqueUses(declaration.reads)
  for (const [name, uses] of own) {
    for (const reach of reachesOf(uses, others.functions.has(name))) enter({ name, reach })
  }
  for (let step = pending.pop(); step; step = pending.pop()) {
    for (const edge of heldBy(step, others, writer)) {
      if (edge.name === target && observed(writer, edge.observes)) found.add(edge.use)
      for (const reach of reachesOf(new Set([edge.use]), false)) enter({ name: edge.name, reach })
    }
  }
  return found
}

function observed(writer: Writer, observes: Observes): boolean {
  if (observes === 0) return true
  return writer.inPlace && (observes === 1 || writer.deep)
}

function opaqueUses(reads: ReadonlySet<string> | undefined): Map<string, ReadonlySet<ValueUse>> {
  const uses = new Map<string, ReadonlySet<ValueUse>>()
  if (reads instanceof Set) for (const name of reads) uses.set(name, new Set<ValueUse>(['opaque']))
  return uses
}

/**
 * How a use of another declaration reaches into it. A function is reached
 * only when it is called, or may be (`opaque`), or held: reading it, or
 * coercing it, runs nothing of its own.
 */
function reachesOf(uses: ReadonlySet<ValueUse>, isFunction: boolean): Reach[] {
  const reaches: Reach[] = []
  if (uses.has('alias')) reaches.push('alias')
  if (uses.has('deferred')) reaches.push('deferred')
  if (uses.has('opaque') || uses.has('copy')) reaches.push('opaque')
  else if (uses.has('call') || (uses.has('read') && !isFunction)) reaches.push('read')
  return reaches
}

/** A name a reached declaration holds or reads: the use the reaching declaration then makes of it, and which writes that step observes. */
interface Edge {
  name: string
  use: ValueUse
  observes: Observes
}

/**
 * The names `step.name` holds or reads. Held, a name is held as the holder
 * holds it; anything else done to the holder is done to what it keeps. A
 * function held is a function kept uncalled; one called reads every name it
 * mentions as it stands then.
 */
function heldBy(step: Step, others: Others, writer: Writer): Edge[] {
  const edges: Edge[] = []
  const holder = others.holders.get(step.name)
  if (holder) {
    const before = !affectedByWrite(holder.loc, writer)
    for (const [name, uses] of holder.uses) {
      for (const kept of uses) {
        if (!KEPT_USES.includes(kept)) continue
        edges.push({ name, use: step.reach === 'alias' ? kept : step.reach, observes: before ? keptObserves(kept) : 0 })
      }
    }
  }
  const reads = others.functions.get(step.name)
  if (reads instanceof Set) {
    const use: ValueUse = step.reach === 'alias' || step.reach === 'deferred' ? 'deferred' : step.reach
    for (const name of reads) edges.push({ name, use, observes: 0 })
  }
  return edges
}

/** What a declaration's value keeps of a name it uses: not a primitive it computed from it. */
const KEPT_USES: readonly ValueUse[] = ['alias', 'opaque', 'deferred', 'copy']

/**
 * Which writes what a declaration took BEFORE the write observes: the object
 * itself or something taken from it (`alias`, `opaque`) only in-place writes;
 * a shallow copy only in-place writes to an object it shares; a function it
 * keeps reads the binding when it is called, so every write.
 */
function keptObserves(kept: ValueUse): Observes {
  if (kept === 'deferred') return 0
  return kept === 'copy' ? 2 : 1
}

/**
 * What the body's statements write to each binding the component or its
 * module declares: a constant (`const` or `let`), a prop, the props object.
 * Signals, memos and functions hold no value a statement's write changes for
 * a reader.
 */
function statementWriters(statements: readonly InitStatementInfo[], resolve: LocalBindingResolver): Map<string, Writer> {
  const writers = new Map<string, Writer>()
  const record = (name: string, statement: InitStatementInfo, write: Omit<Writer, 'statement'>): void => {
    const kind = resolve(name, 'component')?.kind
    if (kind !== 'const' && kind !== 'opaque') return
    const known = writers.get(name)
    if (!known) {
      writers.set(name, { statement, ...write, members: write.members && new Set(write.members) })
      return
    }
    known.inPlace ||= write.inPlace
    known.reassigned ||= write.reassigned
    known.deep ||= write.deep
    if (write.members === null || known.members === null) known.members = null
    else for (const member of write.members) known.members.add(member)
  }
  for (const statement of statements) {
    // An IR that went through JSON holds no `Set` / `Map`: nothing to read there.
    if (statement.assignedIdentifiers instanceof Set) {
      for (const name of statement.assignedIdentifiers) record(name, statement, { members: null, inPlace: false, reassigned: true, deep: false })
    }
    if (statement.mutatedIdentifiers instanceof Set) {
      const members = statement.mutatedMembers instanceof Map ? statement.mutatedMembers : undefined
      // Without the fact, an in-place write may be to an object the binding holds.
      const deep = statement.deeplyMutatedIdentifiers instanceof Set ? statement.deeplyMutatedIdentifiers : undefined
      for (const name of statement.mutatedIdentifiers) {
        record(name, statement, { members: members?.get(name) ?? null, inPlace: true, reassigned: false, deep: deep?.has(name) ?? true })
      }
    }
  }
  return writers
}

function defaultWriters(defaults: readonly DestructureDefaultWrite[]): Map<string, Writer> {
  const writers = new Map<string, Writer>()
  for (const statement of defaults) {
    if (writers.has(statement.name)) continue
    writers.set(statement.name, {
      statement, fromDefault: true, members: null, inPlace: false, reassigned: true, deep: false,
      bodyPatternStart: statement.bodyPatternStart,
    })
  }
  return writers
}

/** Whether a read of `members` of a binding observes what `writer` writes to it. */
function overlaps(writer: Writer, members: MembersRead): boolean {
  if (writer.members === null || members === null) return true
  for (const member of members) if (writer.members.has(member)) return true
  return false
}

/**
 * The members of `name` that `expr` reads (`props.title` → `title`): `null`
 * when it reads the binding as a whole, through a computed member, or has no
 * analyzable tree. A name an enclosing arrow binds is not the binding.
 */
function membersRead(expr: ParsedExpr | undefined, name: string): MembersRead {
  if (!expr) return null
  const members = new Set<string>()
  let whole = false
  mapParsedExpr(expr, (e, enclosing) => {
    if (enclosing.has(name)) return null
    if (e.kind === 'member' && e.object.kind === 'identifier' && e.object.name === name) {
      if (e.computed) whole = true
      else members.add(e.property)
      return e
    }
    if (e.kind === 'identifier' && e.name === name) whole = true
    return null
  }, undefined, 'preserve')
  return whole ? null : members
}

/** The component's declarations init evaluates in place: constants that are not functions, signal seeds, memos. */
function eagerDeclarations(metadata: IRMetadata, defaults: boolean): EagerDeclaration[] {
  const declarations = eagerConstants(metadata, defaults)
  for (const s of metadata.signals) {
    if (s.isModule || s.envReader) continue
    declarations.push({ name: s.getter, subject: `Signal '${s.getter}'`, loc: s.loc, reads: s.initialFreeIdentifiers, uses: s.valueUses, expr: s.parsed, type: s.type })
  }
  for (const m of metadata.memos) {
    if (m.isModule) continue
    declarations.push({ name: m.name, subject: `Memo '${m.name}'`, loc: m.loc, reads: m.computationFreeIdentifiers, uses: m.valueUses, expr: m.parsed, type: m.type })
  }
  return declarations
}

function eagerConstants(metadata: IRMetadata, defaults: boolean): EagerDeclaration[] {
  const declarations: EagerDeclaration[] = []
  const parameterDefaults = defaults ? destructuredParameters(metadata) : new Map<string, EagerDeclaration>()
  for (const c of metadata.localConstants ?? []) {
    if (c.isModule || isLazyConstant(c)) continue
    // Body bindings share the whole declaration's loc. The default's loc
    // recovers the order of individual elements, even on one line.
    const loc = (c.propsDestructure ? parameterDefaults.get(c.name)?.loc : undefined) ?? c.loc
    parameterDefaults.delete(c.name)
    declarations.push({ name: c.name, subject: `'${c.name}'`, loc, reads: c.freeIdentifiers, uses: c.valueUses, expr: c.parsed, type: c.type })
  }
  return [...declarations, ...parameterDefaults.values()]
}

function destructuredParameters(metadata: IRMetadata): Map<string, EagerDeclaration> {
  const declarations = new Map<string, EagerDeclaration>()
  for (const p of metadata.propsParams) {
    if (!p.defaultLoc) continue
    declarations.set(p.name, {
      name: p.name, subject: `Default for '${p.name}'`, loc: p.defaultLoc,
      reads: p.defaultFreeIdentifiers && new Set(p.defaultFreeIdentifiers), uses: undefined, expr: p.parsed, type: p.type,
    })
  }
  return declarations
}

/** A constant whose value is a function or JSX: its body runs when it is called or rendered, not where it is declared. */
function isLazyConstant(c: IRMetadata['localConstants'][number]): boolean {
  return Boolean(c.isFunctionValue || c.isJsx || c.isJsxFunction || c.parsed?.kind === 'arrow')
}

/** The names each of the component's functions reads, by the function's name. */
function lazyReads(metadata: IRMetadata): Map<string, ReadonlySet<string> | undefined> {
  const lazy = new Map<string, ReadonlySet<string> | undefined>()
  for (const f of metadata.localFunctions) lazy.set(f.name, f.freeIdentifiers)
  for (const c of metadata.localConstants ?? []) {
    if (!c.isModule && isLazyConstant(c)) lazy.set(c.name, c.freeIdentifiers)
  }
  return lazy
}

function isAfter(a: SourceLocation, b: SourceLocation): boolean {
  return a.start.line > b.start.line || (a.start.line === b.start.line && a.start.column > b.start.column)
}

function affectedByWrite(loc: SourceLocation, writer: Writer): boolean {
  // Splitting a body pattern can drop the written binding's original default
  // even for a preceding element that reads the binding before the assignment.
  if (writer.bodyPatternStart && isAfter(loc, writer.bodyPatternStart)) return true
  // A default's result may depend on the assignment that it evaluates itself.
  return isAfter(loc, writer.statement.loc) || (writer.fromDefault === true && sameWriteLocation(loc, writer.statement.loc))
}

const REWRITE = (name: string): string =>
  `Give '${name}' its final value where it is declared (build the array, object or string in one expression)`

function writeReadError(name: string, writer: Writer, mapLocation: Check['mapLocation']): CompilerError {
  const loc = mapLocation(writer.statement.loc)
  return writer.fromDefault ? defaultWriteError(name, loc) : serverReadError(name, loc)
}

function defaultWriteError(name: string, loc: SourceLocation): CompilerError {
  return {
    code: 'BF101',
    severity: 'error',
    message: `A destructuring default writes '${name}' (line ${loc.start.line}). The compiler cannot preserve that write for reads that depend on it.`,
    loc,
    suggestion: {
      message: `Compute the final value of '${name}' in a separate initializer or pass it as a prop.`,
      escape: [{ kind: 'rewrite' }],
    },
  }
}

function serverReadError(name: string, loc: SourceLocation): CompilerError {
  return {
    code: 'BF101',
    severity: 'error',
    message:
      `'${name}' is written by a statement in the component body (line ${loc.start.line}) and read by the server render. ` +
      `A template renders a binding from its declaration and does not run the statements after it, so the server would ` +
      `render '${name}' as it was declared where JS renders what the statement wrote.`,
    loc,
    suggestion: {
      message: `${REWRITE(name)}, or defer the reads of '${name}' to the client with /* @client */.`,
      escape: [{ kind: 'rewrite' }, { kind: 'client-directive' }],
    },
  }
}

function initReadError(name: string, declaration: EagerDeclaration, loc: SourceLocation): CompilerError {
  return {
    code: 'BF101',
    severity: 'error',
    message:
      `${declaration.subject} reads '${name}' after a statement in the component body writes it (line ${loc.start.line}). ` +
      `The client's init declares the component's signals, memos and constants before it runs the body's statements, so ` +
      `${declaration.subject} would be computed from '${name}' as it was declared where JS computes it from what the statement wrote.`,
    loc,
    suggestion: {
      message: `${REWRITE(name)}.`,
      escape: [{ kind: 'rewrite' }],
    },
  }
}
