/**
 * A function declared inside an early-return `if` block has the branch's
 * locals inlined into its body. Only value references to a local are
 * replaced; the same word in a string, template text, regex, comment, key,
 * property name or shadowing binding stays as written.
 */
import { describe, expect, test } from 'bun:test'
import ts from 'typescript'
import { compileJSX } from '../compiler.ts'
import { TestAdapter } from '../adapters/test-adapter.ts'

const adapter = new TestAdapter()

function compile(body: string, locals = `const size = 'box-size'`) {
  const source = `
    'use client'
    interface Props { mode: 'a' | 'b' }
    export function C(props: Props) {
      if (props.mode === 'a') {
        ${locals}
        function attach(el: any) {
          ${body}
        }
        return <div ref={attach}>A</div>
      }
      return <div>B</div>
    }
  `
  const result = compileJSX(source, 'C.tsx', { adapter })
  expect(result.errors.filter(e => e.code === 'BF021')).toEqual([])
  return result.files.filter(f => f.type === 'clientJs' || f.type === 'markedTemplate').map(f => f.content)
}

/** The body of the hoisted `attach`, as emitted. */
function emitted(content: string): string {
  const sf = ts.createSourceFile('out.tsx', content, ts.ScriptTarget.Latest, true)
  let found: string | undefined
  const visit = (n: ts.Node): void => {
    if (ts.isFunctionLike(n) && 'body' in n && n.body && n.parameters[0]?.name.getText(sf) === 'el') {
      found ??= (n.body as ts.Node).getText(sf)
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return found!.replace(/\s+/g, ' ')
}

describe('branch locals in a hoisted function body', () => {
  test.each([
    ['string literal', `el.a = 'a size b'; el.b = size`, `el.a = 'a size b'; el.b = ('box-size')`],
    ['template text', 'el.a = `size ${size} size`', "el.a = `size ${('box-size')} size`"],
    ['regex literal', `el.a = /size/.test(size)`, `el.a = /size/.test(('box-size'))`],
    ['comments', `/* size */ el.a = size // size`, `/* size */ el.a = ('box-size') // size`],
    ['object keys', `el.a = { size: 1, b: { size } }`, `el.a = { size: 1, b: { size: ('box-size') } }`],
    ['property names', `el.size = el.a?.size + size`, `el.size = el.a?.size + ('box-size')`],
    ['spread', `el.a = [...size]`, `el.a = [...('box-size')]`],
    ['the name in `import.meta`', `el.a = import.meta.url + size`, `el.a = import.meta.url + ('box-size')`],
    ['shadowing callback param', `el.a = [1].map((size) => size)`, `el.a = [1].map((size) => size)`],
    ['shadowing declaration', `{ const size = 2; el.a = size }`, `{ const size = 2; el.a = size }`],
  ])('%s', (_name, body, expected) => {
    for (const content of compile(body)) expect(emitted(content)).toContain(expected)
  })

  test.each([
    ['meta', `el.a = import.meta.url + meta`, `el.a = import.meta.url + ('doc')`],
    ['target', `el.a = new.target?.name + target`, `el.a = new.target?.name + ('doc')`],
  ])('a local named like a meta property: %s', (name, body, expected) => {
    for (const content of compile(body, `const ${name} = 'doc'`)) expect(emitted(content)).toContain(expected)
  })

  test('a local built from an earlier local', () => {
    const locals = `const size = 'box-size'\n const cls = size + ' size'`
    for (const content of compile(`el.a = cls`, locals)) {
      expect(emitted(content)).toContain(`el.a = (('box-size') + ' size')`)
    }
  })

  test('a local whose initializer repeats its own name in a string', () => {
    for (const content of compile(`el.a = value`, `const value = 'string-value'`)) {
      expect(emitted(content)).toContain(`el.a = ('string-value')`)
    }
  })

  test('async and generator bodies', () => {
    const source = `
      'use client'
      interface Props { mode: 'a' | 'b' }
      export function C(props: Props) {
        if (props.mode === 'a') {
          const size = 'box-size'
          async function attach(el: any) { await el.ready; el.a = 'size' + size }
          function* walk(el: any) { yield 'size' + size }
          return <div ref={attach} data-w={String(walk)}>A</div>
        }
        return <div>B</div>
      }
    `
    const js = compileJSX(source, 'C.tsx', { adapter }).files.find(f => f.type === 'clientJs')!.content
    expect(js).toContain(`'size' + ('box-size')`)
    expect(js).not.toContain(`'box-('box-size')'`)
    expect(js).not.toContain(`+ size`)
  })
})

// A name inside a local's initializer means what it meant where the local was
// declared, whatever binds that name where the local is read.
describe('names inside an initializer resolve where the local is declared', () => {
  test.each([
    ['a string local', `const k = size + '!'`, `<li key={size} title={k}>{k}</li>`, `('box')`],
    ['a JSX local', `const icon = <b title={size}>{size}</b>`, `<li key={size}>{icon}</li>`, `'box'`],
  ])('read in a row whose param has the same name: %s', (_name, local, row, value) => {
    const source = `
      'use client'
      interface Props { mode: 'a' | 'b'; items: string[] }
      export function C(props: Props) {
        if (props.mode === 'a') {
          const size = 'box'
          ${local}
          return <ul>{props.items.map(size => ${row})}</ul>
        }
        return <div>B</div>
      }
    `
    const result = compileJSX(source, 'C.tsx', { adapter })
    expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
    const js = result.files.find(f => f.type === 'clientJs')!.content
    expect(js).toContain(`escapeText(${value}`)
    expect(js).not.toContain(`escapeText(size`)
    expect(js).not.toContain(`(size) + '!'`)
  })

  test('read in a function body under a callback param of the same name', () => {
    const locals = `const size = 'box'\n const k = size + '!'`
    for (const content of compile(`el.a = [1].map((size) => k + size)`, locals)) {
      expect(emitted(content)).toContain(`el.a = [1].map((size) => (('box') + '!') + size)`)
    }
  })

  test('read in a function whose own param has the same name', () => {
    const source = `
      'use client'
      interface Props { mode: 'a' | 'b' }
      export function C(props: Props) {
        if (props.mode === 'a') {
          const size = 'box'
          const k = size + '!'
          function attach(size: any) { size.a = k }
          return <div ref={attach}>A</div>
        }
        return <div>B</div>
      }
    `
    const js = compileJSX(source, 'C.tsx', { adapter }).files.find(f => f.type === 'clientJs')!.content
    expect(js).toContain(`size.a = (('box') + '!')`)
  })
})
