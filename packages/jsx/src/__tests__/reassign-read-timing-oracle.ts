import { expect } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { HonoAdapter } from '../../../adapter-hono/src/adapter'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render'
import { compileJSX } from '../compiler'
import { evaluateModule } from './module-reference-oracle'

type TimingCase = {
  name: string
  body: string
  reads: string[]
  target?: 'click'
  diagnostic?: { line: number; column: number }
  mustRender?: boolean
  mustRefuse?: boolean
  parameter?: boolean
  serverOnly?: boolean
  makeProps?: () => Record<string, unknown>
}

function row(name: string, body: string, reads: string[], options: Partial<TimingCase> = {}): TimingCase {
  return { name, body, reads, ...options }
}

const local = 'let x = 1'
const prop = 'let { x: x = 1 } = props'
const snapshots = 'const before = x; x = 2; const after = x'
const componentHead = 'export function Timing(props: { x?: number }) { '
const inlineMutationPrefix = `${local}; ${snapshots}; const wrong = []; `

export const timingCases = [
  row('instance field read on click', `${local}; const Box = class { value = x }; x = 2`, ['new Box().value'], { target: 'click' }),
  row('setter before write and later seed', `${prop}; const before = x; const [v, setV] = createSignal(0); setV(3); x = 2; const [after] = createSignal(v() + x)`, ['before', 'after()'], { target: 'click', mustRefuse: true }),
  row('original mutation location', `${local}; ${snapshots}; const keep = after; const wrong = []
  wrong.push(1)`, ['before', 'keep', 'wrong.length'], { diagnostic: { line: 4, column: 2 } }),
  row('original column after same-line edits', `${inlineMutationPrefix}wrong.push(1)`, ['before', 'after', 'wrong.length'], {
    diagnostic: { line: 3, column: componentHead.length + inlineMutationPrefix.length },
  }),
  row('original line after inlining a multiline closure', `let x = [1]
  const read = () => x
    .length
  const before = read()
  x = [1, 2]
  const after = read()
  const wrong = []
  wrong.push(1)`, ['before', 'after', 'wrong.length'], { diagnostic: { line: 10, column: 2 } }),
  row('local constants', `${local}; ${snapshots}`, ['before', 'after'], { mustRender: true }),
  row('prop constants', `${prop}; ${snapshots}`, ['before', 'after'], { mustRender: true }),
  row('two writes', `${local}; const a = x; x = 2; const b = x; x = 3; const c = x`, ['a', 'b', 'c'], { mustRender: true }),
  row('compound write', `${prop}; const a = x; x += 2; const b = x`, ['a', 'b']),
  row('logical write', `let x = 0; const a = x; x ||= 4; const b = x`, ['a', 'b']),
  row('write from another versioned binding', `let x = 1; let y = 2; const a = x; x = y; y = 3; const b = x + y`, ['a', 'b']),
  row('signal seeds', `${prop}; const [a] = createSignal(x); x = 2; const [b] = createSignal(x)`, ['a()', 'b()'], { mustRender: true }),
  row('signal seeds between writes', `${prop}; const [a] = createSignal(x); x = 2; const [b] = createSignal(x); x = 3; const [c] = createSignal(x)`, ['a()', 'b()', 'c()']),
  row('memo snapshots', `${prop}; const a = createMemo(() => x); x = 2; const b = createMemo(() => x)`, ['a()', 'b()'], { mustRender: true }),
  row('memo with expression', `${prop}; const a = createMemo(() => x + 1); x = 2; const b = createMemo(() => x + 1)`, ['a()', 'b()']),
  row('memo with block', `${prop}; const a = createMemo(() => { return x }); x = 2; const b = createMemo(() => { return x })`, ['a()', 'b()']),
  row('signal and memo interleaved', `${prop}; const a = createMemo(() => x); const [b] = createSignal(x); x = 2; const [c] = createSignal(x); const d = createMemo(() => x)`, ['a()', 'b()', 'c()', 'd()'], { mustRender: true }),
  row('closure called early and late', `${local}; const read = () => x; const a = read(); x = 2; const b = read()`, ['a', 'b'], { mustRender: true }),
  row('closure called only late', `${local}; const read = () => x; x = 2; const b = read()`, ['b']),
  row('aliased closure', `${local}; const read = () => x; const alias = read; const a = alias(); x = 2; const b = alias()`, ['a', 'b'], { mustRender: true }),
  row('aliased closure in object', `${local}; const holder = { read: () => x }; const alias = holder; const a = alias.read(); x = 2; const b = alias.read()`, ['a', 'b'], { mustRender: true }),
  row('closure used by handler', `${local}; const read = () => x; const a = read(); x = 2`, ['a', 'read()'], { target: 'click' }),
  row('function expression closure', `${local}; const read = function () { return x }; const a = read(); x = 2; const b = read()`, ['a', 'b']),
  row('nested function', `${local}; function read() { function inner() { return x } return inner() }; const a = read(); x = 2; const b = read()`, ['a', 'b']),
  row('instance fields on both sides', `${local}; const Box = class { value = x }; const a = new Box().value; x = 2; const b = new Box().value`, ['a', 'b'], { target: 'click' }),
  row('class declaration with late field read', `${prop}; class Box { value = x }; x = 2`, ['new Box().value'], { target: 'click' }),
  row('static field', `${local}; const Box = class { static value = x }; x = 2; const b = Box.value`, ['b'], { target: 'click', mustRender: true }),
  row('static block', `${local}; const Box = class { static value; static { this.value = x } }; x = 2; const b = Box.value`, ['b'], { target: 'click' }),
  row('eager read in a static block', `${local}; const Box = class { static { const read = x } static value = x }; x = 2; const b = Box.value`, ['b'], { target: 'click', mustRender: true }),
  row('computed instance key', `${local}; const Box = class { [x] = 4 }; x = 2`, ['new Box()[1]'], { target: 'click', mustRender: true }),
  row('computed method key', `${prop}; const Box = class { [x]() { return 4 } }; x = 2`, ['new Box()[props.x]()'], { target: 'click', mustRender: true }),
  row('class method', `${local}; const Box = class { read() { return x } }; x = 2`, ['new Box().read()'], { target: 'click' }),
  row('constructor body', `${local}; const Box = class { constructor() { this.value = x } }; x = 2`, ['new Box().value'], { target: 'click' }),
  row('object getter', `${local}; const obj = { get value() { return x } }; const a = obj.value; x = 2; const b = obj.value`, ['a', 'b']),
  row('object setter', `${local}; const obj = { set value(n) { this.result = n + x } }; x = 2; obj.value = 3`, ['obj.result'], { target: 'click' }),
  row('setter between seeds', `${prop}; const [v, setV] = createSignal(x); x = 2; setV(3); const [b] = createSignal(v() + x)`, ['v()', 'b()'], { target: 'click' }),
  row('setter between memos', `${prop}; const [v, setV] = createSignal(0); const a = createMemo(() => x); x = 2; setV(3); const b = createMemo(() => v() + x)`, ['a()', 'b()'], { target: 'click' }),
  row('setter before later const', `${prop}; const [v, setV] = createSignal(0); const a = x; setV(3); x = 2; const b = v() + x`, ['a', 'b'], { target: 'click' }),
  row('indirect setter before later seed', `${prop}; const a = x; const [v, setV] = createSignal(0); const update = () => setV(3); update(); x = 2; const [b] = createSignal(v() + x)`, ['a', 'b()'], { target: 'click' }),
  row('mutation before later seed', `${prop}; const a = x; const box = [0]; box[0] = 3; x = 2; const [b] = createSignal(box[0] + x)`, ['a', 'b()'], { target: 'click' }),
  row('mutation hidden in a declaration', `${prop}; const a = x; const [v, setV] = createSignal(0); const ignored = setV(3); x = 2; const [b] = createSignal(v() + x)`, ['a', 'b()'], { target: 'click' }),
  row('setter crosses a seed independent of the reassigned binding', `${prop}; const a = x; const [v, setV] = createSignal(0); setV(3); x = 2; const [b] = createSignal(v())`, ['a', 'b()', 'x'], { target: 'click' }),
  row('getter changes a later seed', `${prop}; const a = x; const [v, setV] = createSignal(0); const box = { get bump() { setV(3) } }; const ignored = box.bump; x = 2; const [b] = createSignal(v() + x)`, ['a', 'b()'], { target: 'click' }),
  row('construction between writes', `${prop}; const Box = class { value = x }; x = 2; const a = new Box().value; x = 3`, ['a', 'new Box().value'], { target: 'click' }),
  row('IIFE', `${local}; const a = (() => x)(); x = 2; const b = (() => x)()`, ['a', 'b']),
  row('tagged template', `${local}; const tag = () => x; const a = tag\`\`; x = 2; const b = tag\`\``, ['a', 'b']),
  row('spread snapshot', `let x = [1]; const a = [...x]; x = [2]; const b = [...x]`, ['a[0]', 'b[0]']),
  row('shorthand snapshot', `${prop}; const a = { x }; x = 2; const b = { x }`, ['a.x', 'b.x']),
  row('shadowed argument', `${prop}; const a = x; const shadowed = (x) => x; x = 2; const b = x`, ['a', 'shadowed(42)', 'b'], { target: 'click' }),
  row('shadowed nested function', `${local}; const a = x; const read = () => { const x = 42; return () => x }; x = 2; const b = x`, ['a', 'read()()', 'b'], { target: 'click' }),
  row('read in a template literal', `${prop}; const a = \`x=\${x}\`; x = 2; const b = \`x=\${x}\``, ['a', 'b']),
  row('prop with direct late read', `${prop}; const a = x; x = 2`, ['a', 'x']),
]

const operators = [
  ['=', '3'], ['+=', '3'], ['-=', '3'], ['*=', '3'], ['/=', '3'], ['%=', '3'],
  ['**=', '3'], ['<<=', '3'], ['>>=', '2'], ['>>>=', '2'],
  ['&=', '3'], ['|=', '8'], ['^=', '3'], ['&&=', '3'], ['||=', '3'], ['??=', '3'],
] as const

for (const [operator, rhs] of operators) {
  timingCases.push(
    row(`body destructure ${operator}`, `${prop}; const before = x; x ${operator} ${rhs}`, ['before', 'x'], { mustRender: true }),
    row(`parameter destructure ${operator}`, `const before = x; x ${operator} ${rhs}`, ['before', 'x'], { parameter: true, mustRender: true }),
  )
}

for (const [operator, bypass, take] of [['||=', '1', '0'], ['&&=', '0', '1'], ['??=', '0', 'null']]) {
  for (const initial of [bypass, take]) {
    timingCases.push(row(`short circuit ${operator} from ${initial} with a counter`, `
      const [count, setCount] = createSignal(0)
      const bump = () => { setCount(count() + 1); return 9 }
      let x = ${initial}
      const before = x
      x ${operator} bump()
    `, ['before', 'x', 'count()'], { target: 'click' }))
  }
}

const countingProps = () => {
  const trace: string[] = []
  return { x: 7, get v() { trace.push('v'); return trace.length }, trace }
}

timingCases.push(
  row('unsigned shift converts a negative operand', 'let x = -7; const before = x; x >>>= 1', ['before', 'x'], { mustRender: true }),
  row('plus preserves string coercion', 'let x = "7"; const before = x; x += 3', ['before', 'x'], { mustRender: true }),
  row('bitwise compound converts a string to a number', 'let x = "7"; const before = x; x &= 3', ['before', 'x'], { mustRender: true }),
  row('plain let mixes legacy and extended operators', 'let x = 3; x += 1; x <<= 2', ['x'], { mustRender: true }),
  row('double getter read after a plain initialized let', 'let b = 0; b = props.v + props.v', ['b', 'props.trace.join(",")'], { makeProps: countingProps, target: 'click' }),
  row('uninitialized let assigned a literal', 'let x; x = 1', ['x'], { mustRender: true }),
  row('uninitialized let assigned a prop on the server', 'let x; x = props.x', ['x'], { serverOnly: true, mustRender: true }),
  row('server assignment reads a prop getter once', 'let x; x = props.v', ['x'], { makeProps: countingProps, serverOnly: true, mustRender: true }),
  row('client assignment refuses a prop read that CSR would repeat', 'let x; x = props.v', ['x'], { makeProps: countingProps, mustRefuse: true }),
  row('uninitialized let with an early read', 'let x; const before = x; x = 2', ['before', 'x'], { mustRender: true }),
  row('shadowed undefined cannot stand in for version zero', 'const undefined = 9; let x; x ??= 2', ['x'], { mustRefuse: true }),
  row('uninitialized let with a logical write', 'let x; x ??= 2', ['x'], { mustRender: true }),
  row('uninitialized let with an arithmetic write', 'let x; x += 2', ['x'], { mustRender: true }),
  row('double getter read after a body destructure', `${prop}; x = props.v + props.v`, ['x', 'props.trace.join(",")'], { makeProps: countingProps, target: 'click' }),
  row('double getter read in an assignment', 'let b; b = props.v + props.v', ['b', 'props.trace.join(",")'], { makeProps: countingProps, target: 'click' }),
  row('getter reads across independent assignments', 'let b; let c; b = props.v; c = props.v', ['b', 'c', 'props.trace.join(",")'], { makeProps: countingProps, target: 'click' }),
  row('double getter read after a prop initializer', 'let b = props.x; b = props.v + props.v', ['b', 'props.trace.join(",")'], { makeProps: countingProps, target: 'click' }),
  row('mutation through an alias of an initialized version', 'let x; x = [1]; const alias = x; alias.push(2)', ['x.length'], { target: 'click', mustRefuse: true }),
  row('two versions read the getter in source order', 'let b; b = props.v; const before = b; b = props.v', ['before', 'b', 'props.trace.join(",")'], { makeProps: countingProps, target: 'click' }),
  row('signal getter in a later seed', `let { x } = props; const [a] = createSignal(x); x = 2; const [b] = createSignal(a() + x); const [c] = createSignal(x)`, ['a()', 'b()', 'c()'], { mustRender: true }),
  row('memo accessor in a later seed', `${prop}; const a = createMemo(() => x); x = 2; const [b] = createSignal(a() + x); const [c] = createSignal(x)`, ['a()', 'b()', 'c()'], { mustRender: true }),
  row('setter ahead of a seed using the getter', `${prop}; const [a, setA] = createSignal(x); x = 2; setA(8); const [b] = createSignal(a() + x); const [c] = createSignal(x)`, ['a()', 'b()', 'c()'], { target: 'click', mustRefuse: true }),
  row('shadowed getter name is an unknown call', `${prop}; const [a] = createSignal(x); x = 2; const [b] = createSignal((() => { const a = () => 3; return a() })() + x); const [c] = createSignal(x)`, ['a()', 'b()', 'c()'], { target: 'click', mustRefuse: true }),
)

const runtime = fileURLToPath(new URL('../../../client/src/runtime/index.ts', import.meta.url))

async function runClient(client: string, props: Record<string, unknown>): Promise<unknown> {
  const file = ts.createSourceFile('client.js', client, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const statements = file.statements.map(statement => {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) &&
        statement.moduleSpecifier.text === '@barefootjs/client/runtime') {
      return client.slice(statement.getStart(file), statement.moduleSpecifier.getStart(file)) + JSON.stringify(runtime)
    }
    return statement.getText(file)
  })
  const dir = await mkdtemp(join(tmpdir(), 'bf-timing-'))
  const modulePath = join(dir, 'client.mjs')
  try {
    await writeFile(modulePath, `export const clicks = []; const console = { log: (...values) => clicks.push(values) };
${statements.join('\n')}`)
    const { Timing, clicks } = await import(modulePath)
    const button = Timing(props) as HTMLButtonElement
    document.body.append(button)
    try {
      button.click()
      return clicks[0]
    } finally {
      button.remove()
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export async function checkTiming(row: TimingCase): Promise<void> {
  const { body, reads, target, diagnostic, mustRender, mustRefuse, parameter, makeProps, serverOnly } = row
  const props = makeProps ?? (() => ({ x: 7 }))
  const values = reads.join(', ')
  const truth = await evaluateModule(`
    const props = (${makeProps ? makeProps.toString() : '() => ({ x: 7 })'})()
    ${parameter ? 'let { x } = props' : ''}
    const createSignal = (seed) => {
      let value = seed
      return [() => value, (next) => { value = next }]
    }
    const createMemo = (compute) => {
      const value = compute()
      return () => value
    }
    ${body}
  `, `[${values}]`)
  const content = target === 'click' ? 'read' : reads.map(read => `{${read}}`).join('|')
  const source = `${serverOnly ? '' : "'use client'\nimport { createMemo, createSignal } from '@barefootjs/client'"}
${parameter ? 'export function Timing({ x }: { x: number }) { ' : componentHead}${body}
  return <button${serverOnly ? '' : ` onClick={() => console.log(${values})}`}>${content}</button>
}`
  const result = compileJSX(source, 'Timing.tsx', { adapter: new HonoAdapter() })
  const errors = result.errors.filter(error => error.severity === 'error')
  if (diagnostic) {
    expect(errors).toContainEqual(expect.objectContaining({
      code: 'BF101',
      message: expect.stringContaining(`(line ${diagnostic.line})`),
      loc: expect.objectContaining({ start: diagnostic }),
    }))
  }
  if (errors.length || mustRefuse) {
    expect(errors.map(error => error.code)).toContain('BF101')
    expect(mustRender).not.toBe(true)
    return
  }
  if (!serverOnly) expect(await runClient(result.files.find(file => file.type === 'clientJs')!.content, props())).toEqual(truth)
  const html = await renderHonoComponent({ source, adapter: new HonoAdapter(), props: props(), componentName: 'Timing' })
  const text = /<button(?:\s[^>]*)?>([\s\S]*?)<\/button>/.exec(html)?.[1]?.replace(/<!--[\s\S]*?-->/g, '')
  expect(text).toBe(target === 'click' ? 'read' : (truth as unknown[]).join('|'))
}
