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
    ['a run-time key anywhere in the component', { memo: 'data.filter(o => !!o[props.name as keyof Row])' }],
  ])('%s', (_, parts) => {
    expect(converted(parts)).toBe(false)
  })
})
