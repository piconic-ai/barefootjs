/**
 * An object a parent passes to a child (`user={{ name: 'lit' }}`,
 * `user={props.cur}`) reads in the child as it does in JS: the types a build
 * emits (`compileJSX`, not the render harness's) compile, and `user.name`
 * renders, whether the child names the type or leaves it `any`.
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'
import { combineGoTypes } from '../go-types'

const GO_AVAILABLE = Bun.which('go') !== null
const TEMP_DIR = resolve(import.meta.dir, '../../.render-temp')
const RUNTIME_DIR = resolve(import.meta.dir, '../../runtime')

/** The text of every `<p>` of `Page`, built and run the way an app builds it. */
async function buildAndRender(source: string, props: Record<string, unknown>): Promise<string[]> {
  const result = compileJSX(source, 'Page.tsx', { adapter: new GoTemplateAdapter() })
  expect(result.errors).toEqual([])
  const contents = (type: string) => result.files.filter(f => f.type === type).map(f => f.content).join('\n')

  const dir = resolve(TEMP_DIR, `child-object-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  await mkdir(dir, { recursive: true })
  try {
    await Bun.write(resolve(dir, 'go.mod'), `module p

go 1.25.6

require github.com/barefootjs/runtime/bf v0.0.0

replace github.com/barefootjs/runtime/bf => ${RUNTIME_DIR}
`)
    await Bun.write(resolve(dir, 'types.go'), combineGoTypes({ types: new Map([['Page', contents('types')]]), packageName: 'main' }))
    await Bun.write(resolve(dir, 'page.tmpl'), contents('markedTemplate'))
    await Bun.write(resolve(dir, 'main.go'), `package main

import (
	"encoding/json"
	"html/template"
	"os"

	bf "github.com/barefootjs/runtime/bf"
)

func main() {
	var in PageInput
	if err := json.Unmarshal([]byte(${JSON.stringify(JSON.stringify(props))}), &in); err != nil {
		panic(err)
	}
	root := template.New("").Funcs(bf.FuncMap())
	root = root.Funcs(bf.TemplateFuncMap(root))
	tmpl := template.Must(root.ParseFiles("page.tmpl"))
	if err := tmpl.ExecuteTemplate(os.Stdout, "Page", NewPageProps(in)); err != nil {
		panic(err)
	}
}
`)
    const build = Bun.spawnSync(['go', 'build', '-ldflags=-s -w', '-o', 'page', '.'], {
      cwd: dir,
      env: { ...process.env, GOTOOLCHAIN: process.env.GOTOOLCHAIN ?? 'local' },
    })
    expect(build.stderr.toString()).toBe('')
    const run = Bun.spawnSync([resolve(dir, 'page')], { cwd: dir })
    expect(run.stderr.toString()).toBe('')

    const text: string[] = []
    await new HTMLRewriter().on('p', {
      element() { text.push('') },
      text(chunk) { text[text.length - 1] += chunk.text },
    }).transform(new Response(run.stdout.toString())).text()
    return text
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** `Page` passes `Child` the literal, then its own `cur` prop. */
function page(pre: string, param: string, read: string, literal: string, curType: string): string {
  return `${pre}
function Child(${param}) {
  return <p>{${read}}</p>
}
export function Page(props: { cur: ${curType} }) {
  return <div><Child user={${literal}} /><Child user={props.cur} /></div>
}
`
}

const flat = { literal: `{ name: 'lit' }`, props: { cur: { name: 'fwd' } } }
const nested = { literal: `{ a: { name: 'lit' } }`, props: { cur: { a: { name: 'fwd' } } } }
const list = { literal: `[{ name: 'lit' }]`, props: { cur: [{ name: 'fwd' }] } }

const cases = [
  { name: 'a type alias', source: page('type User = { name: string }', 'props: { user: User }', 'props.user.name', flat.literal, 'User'), ...flat },
  { name: 'an interface, destructured', source: page('interface User { name: string }', '{ user }: { user: User }', 'user.name', flat.literal, 'User'), ...flat },
  { name: 'a named type forwarded from an inline one', source: page('type User = { name: string }', 'props: { user: User }', 'props.user.name', flat.literal, '{ name: string }'), ...flat },
  { name: 'a named type with a nested field', source: page('type User = { a: { name: string } }', 'props: { user: User }', 'props.user.a.name', nested.literal, 'User'), ...nested },
  { name: 'an inline type with a nested field', source: page('', 'props: { user: { a: { name: string } } }', 'props.user.a.name', nested.literal, '{ a: { name: string } }'), ...nested },
  { name: 'an array of a named type', source: page('type User = { name: string }', 'props: { user: User[] }', 'props.user[0].name', list.literal, 'User[]'), ...list },
  { name: 'any', source: page('', 'props: { user: any }', 'props.user.name', flat.literal, 'any'), ...flat },
  { name: 'any, destructured', source: page('', '{ user }: { user: any }', 'user.name', flat.literal, 'any'), ...flat },
  { name: 'a Record', source: page('', 'props: { user: Record<string, string> }', 'props.user.name', flat.literal, 'Record<string, string>'), ...flat },
]

describe.skipIf(!GO_AVAILABLE)('an object passed to a child component reads its fields', () => {
  for (const entry of cases) {
    test(entry.name, async () => {
      expect(await buildAndRender(entry.source, entry.props)).toEqual(['lit', 'fwd'])
    }, 120_000)
  }
})

describe.skipIf(!GO_AVAILABLE)('a child tests a key of a passed object', () => {
  test('a condition reads the same key as the text does', async () => {
    const source = `
export function Child(props: { user: any }) {
  return <div><p>{props.user.name ? 'yes' : 'no'}</p><p>{props.user.name === 'Ada' ? 'same' : 'other'}</p></div>
}
export function Page(props: { cur: any }) {
  return <div><Child user={{ name: 'Ada' }} /><Child user={props.cur} /></div>
}
`
    expect(await buildAndRender(source, { cur: { name: 'Ada' } })).toEqual(['yes', 'same', 'yes', 'same'])
  }, 180_000)
})
