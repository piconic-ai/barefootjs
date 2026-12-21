import { expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { createComponent } from '@barefootjs/client/runtime'
import { GoTemplateAdapter } from '@barefootjs/go-template/adapter'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { renderHonoComponent } from '@barefootjs/hono/test-render'
import { JinjaAdapter } from '@barefootjs/jinja/adapter'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { CSRAdapter } from '../../../client/src/csr-adapter'
import { fixture as identityFixture } from '../../fixtures/component-const-render-direct-identity'
import { fixture as identityClientFixture } from '../../fixtures/component-const-render-direct-identity-client'
import { fixture as handlerFixture } from '../../fixtures/component-const-render-handler-identity'
import { fixture as memoIdentityFixture } from '../../fixtures/component-const-render-reference-identity'
import { fixture as importedHelperFixture } from '../../fixtures/server-value/server-value-component-const-imported-helper'
import { renderCsrComponent, renderMountedCsrComponent } from '../csr-render'
import { DSL_ADAPTERS } from '../dsl-helper-calls'
import { compileFixtureJSX } from '../harness-program'

const effect = `
'use client'
import { createEffect as effect } from '@barefootjs/client'
export function EffectReferenceChild() {
  const values = [1, 2].map(x => x + '')
  effect(() => console.log(Object.is(values, values)))
  return <p>{values.length}</p>
}
`

async function mountRegistration(source: string, name: string, adapter: HonoAdapter | CSRAdapter): Promise<string | null> {
  const result = compileFixtureJSX(source, name + '.tsx', { adapter })
  const errors = result.errors.filter(error => error.severity === 'error')
  if (errors.length > 0) return errors.map(error => error.code).join(', ')
  const js = result.files.find(file => file.type === 'clientJs')!
  const dir = await mkdtemp(join(import.meta.dir, '.render-reference-'))
  const registerDom = typeof document === 'undefined'
  if (registerDom) GlobalRegistrator.register()
  const host = document.createElement('div')
  document.body.append(host)
  try {
    const modulePath = join(dir, 'child.mjs')
    await Bun.write(modulePath, js.content)
    await import(modulePath)
    host.append(createComponent(name, {}))
    return host.textContent
  } finally {
    host.remove()
    await rm(dir, { recursive: true, force: true })
    if (registerDom) await GlobalRegistrator.unregister()
  }
}

test('production CSR imports and calls the component const helper', () => {
  const result = compileFixtureJSX(importedHelperFixture.source, 'C.tsx', { adapter: new CSRAdapter() })
  expect(result.errors).toEqual([])
  const client = result.files.find(file => file.type === 'clientJs')?.content
  expect(client).toContain("import { initialValue } from './values'")
  expect(client).toContain('initialValue()')
})

test('production CSR keeps unresolved date fields in single- and multi-component files', () => {
  const source = `
    'use client'
    export function C(props: { day: number }) {
      const currentMonth = new Date().getMonth()
      const day = new Date(2020, 1, props.day).getDate() ?? 3
      return <p>{currentMonth}:{day}</p>
    }
  `
  const sibling = 'export function Sibling() { return <p /> }'
  for (const input of [source, source + sibling]) {
    const result = compileFixtureJSX(input, 'C.tsx', { adapter: new CSRAdapter() })
    expect(result.errors).toEqual([])
    const client = result.files.find(file => file.type === 'clientJs')?.content
    expect(client).toContain('new Date().getMonth()')
    expect(client).toContain('.getDate() ?? 3')
  }
})

const templateAdapters = [...DSL_ADAPTERS, { name: 'go-template', make: () => new GoTemplateAdapter() }]

test.each([
  { placement: 'nullish fallback', expression: 'initialValue() ?? 3', value: '9' },
  { placement: 'or fallback', expression: 'initialValue() || 3', value: '9' },
  { placement: 'and expression', expression: 'initialValue() && 3', value: '3' },
  { placement: 'conditional', expression: 'initialValue() ? 3 : 4', value: '3' },
  { placement: 'template literal', expression: '`v:${initialValue()}`', value: 'v:9' },
  { placement: 'member read', expression: 'initialValue().value', value: '9', initialValue: '({ value: 9 })' },
  { placement: 'call argument', expression: 'String(initialValue())', value: '9' },
  { placement: 'array literal', expression: '[initialValue()][0]', value: '9' },
  { placement: 'object literal', expression: '({ value: initialValue() }).value', value: '9' },
  { placement: 'shadowed builtin call', expression: 'Number()', value: '9', alias: 'Number' },
  { placement: 'shadowed builtin value', expression: 'Number', value: '0', alias: 'Number', valuesSource: 'export const initialValue = 0' },
  { placement: 'shadowed builtin receiver', expression: 'Object.keys({ a: 1 }).length', value: '2', alias: 'Object', valuesSource: "export const initialValue = { keys: () => ['a', 'b'] }" },
  { placement: 'shadowed builtin constructor', expression: 'new Number().value', value: '9', alias: 'Number', valuesSource: 'export const initialValue = class { value = 9 }' },
  { placement: 'shadowed builtin fallback', expression: 'Number() ?? 3', value: '9', alias: 'Number' },
  { placement: 'shadowed builtin method', expression: 'Math.max(1, 2)', value: '9', alias: 'Math', valuesSource: 'export const initialValue = { max: () => 9 }' },
])('reports unavailable imports only for template SSR ($placement)', async ({
  expression, value, initialValue = '9', alias, valuesSource,
}) => {
  const importName = alias ? `initialValue as ${alias}` : 'initialValue'
  const source = importedHelperFixture.source
    .replace('import { initialValue }', `import { ${importName} }`)
    .replace('const v = initialValue()', `const v = ${expression}`)
  const components = valuesSource
    ? { './values.tsx': `${valuesSource}\nexport function Value() { return <p /> }` }
    : Object.fromEntries(Object.entries(importedHelperFixture.components ?? {}).map(
      ([filename, content]) => [filename, content.replace('() => 9', `() => ${initialValue}`)],
    ))
  const escaped = source.replace('{v}', '{/* @client */ v}')
  for (const { name, make } of templateAdapters) {
    const result = compileFixtureJSX(source, 'C.tsx', { adapter: make() })
    expect(result.errors, name).toContainEqual(expect.objectContaining({
      code: 'BF101',
      message: "The initializer of 'v' has no provable static value",
    }))
    expect(compileFixtureJSX(escaped, 'C.tsx', { adapter: make() }).errors, name).toEqual([])
  }
  const csrHtml = await renderMountedCsrComponent({ source, components })
  expect(csrHtml.replace(/<!--.*?-->/g, '')).toContain(`>${value}</p>`)
  expect(await renderHonoComponent({
    source, components, adapter: new HonoAdapter(),
  })).toContain(`>${value}</p>`)
})

test.each([
  { expression: "Number('7')", helper: 'to_number', value: '7' },
  { expression: "Number('7') ?? 3", helper: 'to_number', value: '7' },
  { expression: 'Math.max(1, 2)', helper: 'max', value: '2' },
])('preserves the unshadowed builtin in $expression', async ({ expression, helper, value }) => {
  const source = `'use client'
    export function C() {
      const v = ${expression}
      return <p>{v}</p>
    }
  `
  for (const { name, make } of templateAdapters) {
    const result = compileFixtureJSX(source, 'C.tsx', { adapter: make() })
    expect(result.errors, name).toEqual([])
    expect(result.files.find(file => file.type === 'markedTemplate')?.content, name).toContain(helper)
  }
  expect(await renderMountedCsrComponent({ source })).toContain(`>${value}</p>`)
  expect(await renderHonoComponent({ source, adapter: new HonoAdapter() })).toContain(`>${value}</p>`)
})

test('Hono child registration preserves a render comparison or refuses with BF101', async () => {
  expect(['yes', 'BF101']).toContain(await mountRegistration(identityFixture.source, 'RenderReferenceChild', new HonoAdapter()))
})

test('Hono can compare the original references when there is no client registration', async () => {
  const source = identityFixture.source.replace("'use client'", '')
  expect(await renderHonoComponent({ source, adapter: new HonoAdapter() })).toMatch(/>yes<\/p>/)
})

test('Hono client initialization can compare the original array with the client directive', async () => {
  expect(await mountRegistration(identityClientFixture.source, 'RenderReferenceChild', new HonoAdapter())).toBe('yes')
})

test('Hono child initialization preserves the reference comparison in a memo', async () => {
  expect(await mountRegistration(memoIdentityFixture.source, 'Demo', new HonoAdapter())).toBe('yes')
})

test('Jinja accepts the scalar render read when only the handler compares the reference', () => {
  const result = compileFixtureJSX(handlerFixture.source, 'HandlerReferenceChild.tsx', { adapter: new JinjaAdapter() })
  expect(result.errors.filter(error => error.severity === 'error')).toEqual([])
})

test('CSR preserves a scalar render read when only the handler compares the reference', async () => {
  expect(await renderCsrComponent({ source: handlerFixture.source })).toMatch(/>2<\/button>/)
  expect(await mountRegistration(handlerFixture.source, 'HandlerReferenceChild', new CSRAdapter())).toBe('2')
})

test('CSR preserves a scalar render read when only the effect compares the reference', async () => {
  expect(await renderCsrComponent({ source: effect })).toMatch(/>2<\/p>/)
})
