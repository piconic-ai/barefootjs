/**
 * Rows of a filtered or sliced memo, checked on the `types` file `compileJSX`
 * returns: that is what a build writes. The render harness calls
 * `generateTypes` on the original IR, so it cannot see a constructor that
 * differs on the build path.
 */

import { describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'

const PACKAGE_DIR = resolve(import.meta.dir, '../..')
const hasGo = Bun.which('go') !== null

type Parts = {
  type?: string
  row?: string
  setup?: string
  memo?: string
  cell?: string
  props?: string
}

function compile({
  type = '{ id: string; amount: number }',
  row = "{ id: 'o1', amount: 3 }",
  setup = '',
  memo = 'data.filter(o => !!o)',
  cell = '{r.amount}',
  props = 'rows?: Row[]; name?: string',
}: Parts) {
  const result = compileJSX(`
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
type Row = ${type}
const data: Row[] = [${row}]
export function C(props: { ${props} }) {
  ${setup}
  const shown = createMemo(() => ${memo})
  return <ul>{shown().map(r => <li key={r.id}>${cell}</li>)}</ul>
}
`, 'C.tsx', { adapter: new GoTemplateAdapter() })
  expect(result.errors).toEqual([])
  const file = (kind: string) => result.files.find(f => f.type === kind)!.content
  return { types: file('types'), template: file('markedTemplate') }
}

/** Build the emitted files with `go` and render the component built from `input`. */
async function render({ types, template }: ReturnType<typeof compile>, input = ''): Promise<string> {
  await mkdir(resolve(PACKAGE_DIR, '.render-temp'), { recursive: true })
  const dir = await mkdtemp(resolve(PACKAGE_DIR, '.render-temp/rows-'))
  try {
    await Bun.write(resolve(dir, 'go.mod'), `module rows

go 1.25.6

require github.com/barefootjs/runtime/bf v0.0.0

replace github.com/barefootjs/runtime/bf => ${resolve(PACKAGE_DIR, 'runtime')}
`)
    await Bun.write(resolve(dir, 'types.go'), types.replace(/^package \w+/, 'package main'))
    await Bun.write(resolve(dir, 'template.tmpl'), template)
    await Bun.write(resolve(dir, 'main.go'), `package main

import (
	"html/template"
	"math"
	"os"

	bf "github.com/barefootjs/runtime/bf"
)

var _ = math.NaN

func main() {
	root := template.New("").Funcs(bf.FuncMap())
	root = root.Funcs(bf.TemplateFuncMap(root))
	tmpl := template.Must(root.ParseFiles("template.tmpl"))
	if err := tmpl.ExecuteTemplate(os.Stdout, "C", NewCProps(CInput{${input}})); err != nil {
		panic(err)
	}
}
`)
    const env = { ...process.env, GOTOOLCHAIN: process.env.GOTOOLCHAIN ?? 'local' }
    const run = async (cmd: string[]) => {
      const proc = Bun.spawn(cmd, { cwd: dir, stdout: 'pipe', stderr: 'pipe', env })
      const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()])
      expect(err).toBe('')
      return out
    }
    // Not `go run`, which keeps every linked executable in GOCACHE.
    await run(['go', 'build', '-o', resolve(dir, 'rows'), '.'])
    return (await run([resolve(dir, 'rows')])).replace(/<!--.*?-->/g, '')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const rowsOf = (html: string) => [...html.matchAll(/<li data-key="([^"]*)"[^>]*>([^<]*)<\/li>/g)].map(m => [m[1], m[2]])

const signal = (seed: string, type = '<Row[]>') => ({
  setup: `const [list] = createSignal${type}(${seed})`,
  memo: 'list().slice(0)',
})

// A test here runs `go run`, on a cold build cache the first time.
describe.skipIf(!hasGo)('rows of a filtered memo, from the emitted types file', () => {
  test.each<[string, Parts]>([
    ['a filtered module array', {}],
    ['a sliced module array', { memo: 'data.slice(0)' }],
    ['a signal holding literals', signal("[{ id: 'o1', amount: 3 }]")],
    ['a typed signal seeded from a const', signal('data')],
    ['an inferred signal seeded from a const', signal('data', '')],
    ['a predicate reading a row field', { memo: 'data.filter(o => o.amount > 0)' }],
  ])('%s keeps its fields', async (_, parts) => {
    expect(rowsOf(await render(compile(parts)))).toEqual([['o1', '3']])
  }, 120_000)

  test.each(['props.rows ?? []', 'props.rows ?? data'])("a caller's NaN and Infinity do not panic (%s)", async source => {
    const parts = { ...signal(source), type: '{ id: string; amount: number }' }
    const html = await render(compile(parts), 'Rows: bf.OptOf[[]Row]([]Row{{ID: "a", Amount: math.Inf(1)}})')
    expect(rowsOf(html)).toEqual([['a', 'Infinity']])
  }, 120_000)

  test('a read by a run-time key still matches the source key exactly', async () => {
    const parts = { cell: '{r[props.name as keyof Row] ?? "none"}' }
    expect(rowsOf(await render(compile(parts), 'Name: bf.OptOf[string]("ID")'))).toEqual([['', 'none']])
  }, 120_000)

  // On a struct row these failed the render or read another field.
  test.each([
    '{Object.entries(r).map(([k, v]) => <b key={k}>{v}</b>)}',
    '{Object.keys(r).map(k => <b key={k}>{k}</b>)}',
    '{Object.values(shown()[0]).map((v, i) => <b key={i}>{v}</b>)}',
    '{(r as any).nope}',
    '{(r as any).Amount}',
  ])('%s renders as it did over map rows', async cell => {
    expect(await render(compile({ cell }))).toContain('<li')
  }, 120_000)

  // No type names the rows of an inline untyped signal: its struct is synthesized.
  const inline = (rows: string, method: string): Parts => ({
    setup: `const [list] = createSignal(${rows})`,
    memo: `list().${method}`,
  })
  test.each(['filter(o => o.amount > 0)', 'slice(0)'])('an inline untyped signal keeps its fields through .%s', async method => {
    const parts = inline("[{ id: 'o1', amount: 3 }]", method)
    expect(rowsOf(await render(compile(parts)))).toEqual([['o1', '3']])
  }, 120_000)

  test.each([
    "[{ id: 'o1', amount: 3 }, { amount: 4, id: 'o2' }]",
    "[{ id: 'o1', amount: 3 }, { id: 'o2' }]",
    "[{ id: 'o1', amount: 3 }, { id: 'o2', amount: 'x' }]",
  ])('an inline untyped signal with mixed rows (%s) stays as maps', rows => {
    for (const method of ['filter(o => !!o)', 'slice(0)']) {
      const result = compileJSX(`
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function C() {
  const [list] = createSignal(${rows})
  const shown = createMemo(() => list().${method})
  return <ul>{shown().map(r => <li key={r.id}>{r.amount}</li>)}</ul>
}
`, 'C.tsx', { adapter: new GoTemplateAdapter() })
      expect(result.files.find(f => f.type === 'types')!.content).not.toContain('bf.ToSlice(bf.Coerce(')
    }
  })

  test("a spread of the caller's props still converts", async () => {
    const built = compile({ cell: '{r.amount}<b {...props}>x</b>' })
    expect(built.types).toContain('bf.Coerce([]Row{}')
    expect(await render(built)).toContain('data-key="o1"')
  }, 120_000)

  test('field reads in attributes and conditions, and a count, still convert', async () => {
    const parts = { cell: '{r.amount > 0 ? r.id : null}<b title={`n${r.amount}/${shown().length}`}>{r.amount}</b>' }
    expect(await render(compile(parts))).toContain('data-key="o1"')
  }, 120_000)
})

describe('rows of a filtered memo left as they are', () => {
  const converted = (parts: Parts) => compile(parts).types.includes('bf.Coerce([]Row{}')

  test('the baseline shape is converted', () => {
    expect(converted({})).toBe(true)
  })

  test.each<[string, Parts]>([
    ["a '-' key", { type: "{ id: string; '-': string }", row: "{ id: 'a', '-': 'b' }" }],
    ["an 'a,b' key", { type: "{ id: string; 'a,b': string }", row: "{ id: 'a', 'a,b': 'b' }" }],
    ['an initialism spelled in capitals', { type: '{ id: string; URL: string }', row: "{ id: 'a', URL: 'b' }" }],
    ['keys out of the type order', { row: "{ amount: 3, id: 'o1' }" }],
    ['a value that is not a literal', { row: "{ id: 'o1', amount: -3 }" }],
    ["a caller's rows", signal('props.rows ?? []')],
    ['Object.entries of a row', { cell: '{Object.entries(r).map(([k, v]) => <b key={k}>{v}</b>)}' }],
    ['Object.keys of a row', { cell: '{Object.keys(r).map(k => <b key={k}>{k}</b>)}' }],
    ['Object.values of a row by index', { cell: '{Object.values(shown()[0]).map((v, i) => <b key={i}>{v}</b>)}' }],
    ['an undeclared field read through a cast', { cell: '{(r as any).nope}' }],
    ['another spelling read through a cast', { cell: '{(r as any).Amount}' }],
    ['a read off a field through a cast', { cell: '{(r.id as any).nope}' }],
    ['a row passed whole to a function', { cell: '{String(r)}' }],
    ['a spread of a row', { cell: '<b {...r}>x</b>' }],
    ['another memo over the rows', { setup: 'const other = createMemo(() => data.length)', cell: '{JSON.stringify(shown())}' }],
  ])('%s', (_, parts) => {
    expect(converted(parts)).toBe(false)
  })
})
