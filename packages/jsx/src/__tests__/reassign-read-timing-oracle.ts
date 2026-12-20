import { expect } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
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
  clientText?: string
  markup?: string
  attribute?: readonly [name: string, value: string]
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

const pureProps = () => ({ x: 7, get v() { return 2 } })
const propsWithBump = () => {
  const props = { n: 5, bump: () => { props.n = 8; return 1 } }
  return props
}

timingCases.push(
  row('initialized let adds a direct prop', 'let x = props.x; x += props.offset', ['x'], {
    makeProps: () => ({ x: 5, offset: 2 }), mustRender: true, clientText: '7',
  }),
  row('shorthand destructure preserves both versions with a pure getter', 'let { v } = props; const before = v; v += 1',
    ['before', 'v'], { makeProps: pureProps, mustRender: true, clientText: '2|3' }),
  row('compound write combines repeated reads of a pure getter', 'let x = 0; x += props.v + props.v', ['x'],
    { makeProps: pureProps, mustRender: true, clientText: '4' }),
  row('compound write and markup read the same pure getter', 'let x = 0; x += props.v', ['x', 'props.v'],
    { makeProps: pureProps, mustRender: true, clientText: '2|2' }),
  row('unsigned shift converts a negative operand', 'let x = -7; const before = x; x >>>= 1', ['before', 'x'], { mustRender: true }),
  row('plus preserves string coercion', 'let x = "7"; const before = x; x += 3', ['before', 'x'], { mustRender: true }),
  row('bitwise compound converts a string to a number', 'let x = "7"; const before = x; x &= 3', ['before', 'x'], { mustRender: true }),
  row('plain let mixes legacy and extended operators', 'let x = 3; x += 1; x <<= 2', ['x'], { mustRender: true }),
  row('double getter read after a plain initialized let', 'let b = 0; b = props.v + props.v', ['b'], { makeProps: pureProps, target: 'click', mustRender: true }),
  row('uninitialized let assigned a literal', 'let x; x = 1', ['x'], { mustRender: true }),
  row('uninitialized let assigned a prop on the server', 'let x; x = props.x', ['x'], { serverOnly: true, mustRender: true }),
  row('assignment to an uninitialized let reads a pure getter', 'let x; x = props.v', ['x'],
    { makeProps: pureProps, mustRender: true, clientText: '2' }),
  row('a call after a plain assignment cannot change the captured prop',
    'let n; n = props.n; props.bump()', ['n'], {
      makeProps: propsWithBump, target: 'click', mustRender: true,
    }),
  row('a mutation after a plain assignment cannot change the captured prop',
    'let n; n = props.n; props.n = 8', ['n'], {
      makeProps: () => ({ n: 5 }), target: 'click', mustRender: true,
    }),
  row('a child prop cannot read an assignment that has to stay in init',
    'let n; n = props.n; props.bump()', ['n'], {
      makeProps: propsWithBump, markup: '<Child value={n} />', mustRefuse: true,
    }),
  row('a declaration after a plain assignment cannot mutate its captured prop early',
    'let n; n = props.n; const result = props.bump()', ['n', 'result'], {
      makeProps: propsWithBump, target: 'click', mustRefuse: true,
    }),
  row('uninitialized let with an early read', 'let x; const before = x; x = 2', ['before', 'x'], { mustRender: true }),
  row('shadowed undefined cannot stand in for version zero', 'const undefined = 9; let x; x ??= 2', ['x'], { mustRefuse: true }),
  row('uninitialized let with a logical write', 'let x; x ??= 2', ['x'], { mustRender: true }),
  row('uninitialized let with an arithmetic write', 'let x; x += 2', ['x'], { mustRender: true }),
  row('double getter read after a body destructure', `${prop}; x = props.v + props.v`, ['x'], { makeProps: pureProps, target: 'click', mustRender: true }),
  row('double getter read in an assignment', 'let b; b = props.v + props.v', ['b'], { makeProps: pureProps, target: 'click', mustRender: true }),
  row('pure getter values across independent assignments', 'let b; let c; b = props.v; c = props.v', ['b', 'c'], { makeProps: pureProps, target: 'click', mustRender: true }),
  row('double getter read after a prop initializer', 'let b = props.x; b = props.v + props.v', ['b'], { makeProps: pureProps, target: 'click', mustRender: true }),
  row('mutation through an alias of an initialized version', 'let x; x = [1]; const alias = x; alias.push(2)', ['x.length'], { target: 'click', mustRefuse: true }),
  row('two versions use the pure getter value', 'let b; b = props.v; const before = b; b = props.v', ['before', 'b'], { makeProps: pureProps, target: 'click', mustRender: true }),
  row('signal getter in a later seed', `let { x } = props; const [a] = createSignal(x); x = 2; const [b] = createSignal(a() + x); const [c] = createSignal(x)`, ['a()', 'b()', 'c()'], { mustRender: true }),
  row('memo accessor in a later seed', `${prop}; const a = createMemo(() => x); x = 2; const [b] = createSignal(a() + x); const [c] = createSignal(x)`, ['a()', 'b()', 'c()'], { mustRender: true }),
  row('setter ahead of a seed using the getter', `${prop}; const [a, setA] = createSignal(x); x = 2; setA(8); const [b] = createSignal(a() + x); const [c] = createSignal(x)`, ['a()', 'b()', 'c()'], { target: 'click', mustRefuse: true }),
  row('shadowed getter name is an unknown call', `${prop}; const [a] = createSignal(x); x = 2; const [b] = createSignal((() => { const a = () => 3; return a() })() + x); const [c] = createSignal(x)`, ['a()', 'b()', 'c()'], { target: 'click', mustRefuse: true }),
)

for (const [name, before] of [
  ['folded', 'props.bump(); let x = 5'],
  ['versioned', 'let { x } = props; props.bump()'],
]) {
  timingCases.push(row(`a ${name} member read cannot move before an effect`, `${before}; x += props.v`, ['x'], {
    makeProps: () => {
      let value = 1
      return { x: 5, get v() { return value }, bump() { value++ } }
    },
    mustRefuse: true,
  }))
}

for (const [operator] of operators) {
  timingCases.push(row(`direct pure getter with ${operator}`, `let x = props.x; x ${operator} props.v`, ['x'], {
    makeProps: pureProps, mustRender: true,
  }))
}

for (const [operator, skipped, taken] of [['||=', '1', '0'], ['&&=', '0', '1'], ['??=', '0', 'null']]) {
  for (const seed of [skipped, taken]) {
    timingCases.push(row(`direct getter under ${operator} with initial ${seed}`,
      `let x = ${seed}; x ${operator} props.v`, ['x'], {
        makeProps: pureProps, mustRender: true,
      }))
  }
}

export const compoundPositionCases = [
  row('P1-a: folded compound value in a CSR spread', 'let x = 0; x += props.v', ['x'], {
    makeProps: () => ({ v: 2 }), markup: '<button {...{ title: x }}>read</button>',
    attribute: ['title', '2'], clientText: 'read', mustRender: true,
  }),
  row('versioned compound value in a Hono spread',
    'let { x } = props; const before = x; x += props.v', ['before', 'x'], {
      makeProps: () => ({ x: 1, v: 2 }), markup: '<button {...{ title: x }}>{before}/{x}</button>',
      attribute: ['title', '3'], clientText: '1/3', serverOnly: true, mustRender: true,
    }),
  row('folded compound value in a CSR attribute', 'let x = 0; x += props.v', ['x'], {
    makeProps: () => ({ v: 2 }), markup: '<button title={x}>read</button>',
    attribute: ['title', '2'], clientText: 'read', mustRender: true,
  }),
  row('folded compound value in a CSR handler', 'let x = 0; x += props.v', ['x'], {
    makeProps: () => ({ v: 2 }), target: 'click', mustRender: true,
  }),
  row('P1-b: signal accessor before a folded compound write',
    'const [count] = createSignal(1); const before = count(); let n = props.n; n += props.offset', ['n', 'before'], {
      makeProps: () => ({ n: 5, offset: 2 }), markup: '<button>{n}/{before}</button>',
      clientText: '7/1', mustRender: true,
    }),
  row('memo accessor before a folded compound write',
    'const count = createMemo(() => 1); const before = count(); let n = props.n; n += props.offset', ['n', 'before'], {
      makeProps: () => ({ n: 5, offset: 2 }), clientText: '7|1', mustRender: true,
    }),
  row('setter before a folded compound write',
    'const [count, setCount] = createSignal(1); setCount(2); let n = props.n; n += props.offset', ['n', 'count()'], {
      makeProps: () => ({ n: 5, offset: 2 }), mustRefuse: true,
    }),
  row('unknown call before a folded compound write', 'props.bump(); let n = props.n; n += props.offset', ['n'], {
    makeProps: () => ({ n: 5, offset: 2, bump() {} }), mustRefuse: true,
  }),
  row('prop mutation between a folded compound write and markup',
    'let n = props.n; n += props.offset; props.offset = 8', ['n'], {
      makeProps: () => ({ n: 5, offset: 2 }), mustRefuse: true,
    }),
  row('prop mutation between a versioned compound write and markup',
    'let { n } = props; const before = n; n += props.offset; props.offset = 8', ['before', 'n'], {
      makeProps: () => ({ n: 5, offset: 2 }), mustRefuse: true,
    }),
  row('signal accessor after a folded compound write',
    'const [count] = createSignal(1); let n = props.n; n += props.offset; const after = count()', ['n', 'after'], {
      makeProps: () => ({ n: 5, offset: 2 }), clientText: '7|1', mustRender: true,
    }),
]

const propFold = 'let n = props.n; n += props.offset'
const localFold = 'let m = 0; m += 1'
const secondPropFold = 'let p = props.offset; p += props.n'
const foldProps = () => ({ n: 5, offset: 2 })

export const foldOrderingCases = [
  row('fold ordering: independent local write after a prop fold', `${propFold}; ${localFold}`, ['n', 'm'], {
    makeProps: foldProps, mustRender: true,
  }),
  row('fold ordering: independent local write before a prop fold', `${localFold}; ${propFold}`, ['n', 'm'], {
    makeProps: foldProps, mustRender: true,
  }),
  row('fold ordering: independent local write between prop folds', `${propFold}; ${localFold}; ${secondPropFold}`, ['n', 'm', 'p'], {
    makeProps: foldProps, mustRender: true,
  }),
  row('fold ordering: consecutive prop folds', `${propFold}; ${secondPropFold}`, ['n', 'p'], {
    makeProps: foldProps, mustRender: true,
  }),
  row('fold ordering: a candidate with an unknown call stays a barrier', `${propFold}; let m = 0; m += props.bump()`, ['n', 'm'], {
    makeProps: () => ({ n: 5, offset: 2, bump: () => 1 }), mustRefuse: true,
  }),
  row('fold ordering: a setter between candidates refuses the prop folds',
    `const [count, setCount] = createSignal(0); ${propFold}; setCount(1); ${secondPropFold}`,
    ['n', 'p', 'count()'], { makeProps: foldProps, mustRefuse: true }),
  row('fold ordering: a prop mutation refuses both otherwise foldable candidates',
    `${propFold}; ${secondPropFold}; props.offset = 8`, ['n', 'p'], { makeProps: foldProps, mustRefuse: true }),
  row('fold ordering: a later write to a local input stays a barrier', 'let m = 0; let n = props.n; n += m; m += 1', ['n', 'm'], {
    makeProps: foldProps, mustRefuse: true,
  }),
]

const runtime = fileURLToPath(new URL('../../../client/src/runtime/index.ts', import.meta.url))

async function runClient(client: string, props: Record<string, unknown>): Promise<{ logged: unknown[] | undefined; button: HTMLButtonElement }> {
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
      return { logged: clicks[0], button }
    } finally {
      button.remove()
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export async function checkIndependentFoldsMount(): Promise<void> {
  const source = `'use client'
export function Timing(props: { n: number; offset: number }) {
  ${propFold}; ${localFold}; return <button>{n}/{m}</button>
}`
  const result = compileJSX(source, 'Timing.tsx', { adapter: new HonoAdapter() })
  expect(result.errors).toEqual([])
  const { button } = await runClient(result.files.find(file => file.type === 'clientJs')!.content, foldProps())
  expect(button.textContent).toBe('7/1')
}

export async function checkTiming(row: TimingCase): Promise<void> {
  const { body, reads, target, diagnostic, mustRender, mustRefuse, parameter, makeProps, serverOnly, clientText, markup, attribute } = row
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
  return ${markup ?? `<button${serverOnly ? '' : ` onClick={() => console.log(${values})}`}>${content}</button>`}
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
  if (!serverOnly) {
    const mounted = await runClient(result.files.find(file => file.type === 'clientJs')!.content, props())
    if (!markup) expect(mounted.logged).toEqual(truth)
    if (clientText !== undefined) expect(mounted.button.textContent).toBe(clientText)
    if (attribute) expect(mounted.button.getAttribute(attribute[0])).toBe(attribute[1])
  }
  const html = await renderHonoComponent({ source, adapter: new HonoAdapter(), props: props(), componentName: 'Timing' })
  const container = document.createElement('div')
  container.innerHTML = html
  const button = container.querySelector('button')
  expect(button?.textContent).toBe(markup ? clientText : target === 'click' ? 'read' : (truth as unknown[]).join('|'))
  if (attribute) expect(button?.getAttribute(attribute[0])).toBe(attribute[1])
}

const rhsKinds = [
  ['literal', '2'],
  ['local const', 'value'],
  ['direct prop', 'props.x'],
  ['distinct props', 'props.x + props.y'],
  ['repeated prop', 'props.x + props.x'],
  ['member chain', 'props.o.p'],
  ['call', 'f(props.x)'],
  ['template literal', '`v${value}`'],
  ['conditional', 'value > 0 ? value : 1'],
] as const

const targets = [
  ['prop initializer', 'props: Props', 'let n = props.n'],
  ['literal initializer', 'props: Props', 'let n = 1'],
  ['body destructure', 'props: Props', 'let { n } = props'],
  ['parameter destructure', '{ n, ...props }: Props', ''],
] as const

const readPositions = [
  ['text', '', '<button>{n}</button>', 'String(n)'],
  ['attribute', '', '<button data-value={n}>read</button>', 'String(n)'],
  ['condition', '', '<button>{n ? <b>{n}</b> : <i>{n}</i>}</button>', '(n ? "B:" : "I:") + n'],
  ['memo', 'const read = createMemo(() => n)', '<button>{read()}</button>', 'String(read())'],
  ['signal seed', 'const [read] = createSignal(n)', '<button>{read()}</button>', 'String(read())'],
  ['handler', '', '<button onClick={() => console.log(n)}>read</button>', 'n'],
] as const

const matrixProps = { n: 5, x: 2, y: 3, o: { p: 4 } }
const matrixImports = 'import { createMemo, createSignal } from "@barefootjs/client"'
const matrixSetup = 'const value = 2; const f = (x: number) => x + 1'
const baseFoldOperators = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&&=', '||=', '??='])

export const legacyTimingCases = operators.flatMap(([operator]) => rhsKinds.flatMap(([rhsKind, rhs]) =>
  targets.flatMap(([target, parameter, declaration]) => readPositions.map(([position, setup, jsx, read]) => {
    const client = position === 'memo' || position === 'signal seed' || position === 'handler'
    const init = `${matrixSetup}\n${declaration}\nn ${operator} ${rhs}\n${setup}`
    return {
      name: `legacy | ${operator} | ${rhsKind} | ${target} | ${position}`,
      // The detached baseline renders every handler and all pure writes using
      // the original operators. Keep that floor in ordinary runs without a checkout.
      mustRender: position === 'handler' || (baseFoldOperators.has(operator) && rhsKind !== 'call'),
      position,
      read,
      init: parameter.startsWith('{') ? `let { n, ...props } = ${JSON.stringify(matrixProps)}\n${init}`
        : `const props = ${JSON.stringify(matrixProps)}\n${init}`,
      source: `${client ? `"use client"\n${matrixImports}` : ''}
type Props = { n: number; x: number; y: number; o: { p: number } }
export function Timing(${parameter}) {
  ${init}
  return ${jsx}
}`,
    }
  }))))

type LegacyTimingCase = typeof legacyTimingCases[number]
const honoTemp = fileURLToPath(new URL('../../../adapter-hono/.render-temp', import.meta.url))

// Execute the already compiled Hono template so each compiler runs once per row.
async function renderCompiledHono(template: string): Promise<string> {
  await mkdir(honoTemp, { recursive: true })
  const path = join(honoTemp, `timing-${crypto.randomUUID()}.tsx`)
  try {
    await writeFile(path, `/** @jsxImportSource hono/jsx */\n${template}`)
    const { Timing } = await import(path)
    return String(await Timing({ ...matrixProps, __instanceId: 'test', __bfChild: false }))
  } finally {
    await rm(path, { force: true })
  }
}

type MatrixOutcome =
  | { errors: string[] }
  | { html: string; value: unknown }

async function compileLegacyRow(
  row: LegacyTimingCase, compile: typeof compileJSX, adapter: HonoAdapter,
): Promise<MatrixOutcome> {
  const result = compile(row.source, 'Timing.tsx', { adapter })
  const errors = result.errors.filter(error => error.severity === 'error').map(error => error.code)
  if (errors.length) return { errors }
  const html = await renderCompiledHono(result.files.find(file => file.type === 'markedTemplate')!.content)
  const container = document.createElement('div')
  container.innerHTML = html
  const button = container.querySelector('button')!
  // Hydration transport can change when init needs a different set of props.
  button.removeAttribute('bf-p')
  if (row.position === 'handler') {
    const { logged } = await runClient(result.files.find(file => file.type === 'clientJs')!.content, matrixProps)
    return { html: container.innerHTML, value: logged?.[0] }
  }
  const value = row.position === 'attribute' ? button.getAttribute('data-value')
    : row.position === 'condition' ? `${button.firstElementChild?.tagName}:${button.textContent}`
      : button.textContent
  return { html: container.innerHTML, value }
}

async function loadLegacyCompiler() {
  const base = process.env.BF_REASSIGN_ORACLE_BASE
  if (!base) return
  const { compileJSX } = await import(join(base, 'packages/jsx/src/compiler.ts'))
  const { HonoAdapter } = await import(join(base, 'packages/adapter-hono/src/adapter/index.ts'))
  return { compileJSX, HonoAdapter }
}

const legacyCompiler = loadLegacyCompiler()

export async function checkLegacyTiming(row: LegacyTimingCase): Promise<void> {
  const expected = await evaluateModule(`
    const createMemo = (read) => { const value = read(); return () => value }
    const createSignal = (value) => [() => value]
    ${row.init}
  `, row.read)
  const current = await compileLegacyRow(row, compileJSX, new HonoAdapter())
  const base = await legacyCompiler
  if (base) {
    const original = await compileLegacyRow(row, base.compileJSX, new base.HonoAdapter())
    const baseRendered = 'value' in original && Object.is(original.value, expected)
    expect(baseRendered).toBe(row.mustRender)
    if (baseRendered) {
      expect(current).toEqual(original)
      return
    }
  }
  if ('errors' in current) {
    expect(row.mustRender).toBe(false)
    expect(current.errors).toContain('BF101')
  }
  else expect(current.value).toEqual(expected)
}
