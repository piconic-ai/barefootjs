/**
 * #4008: shapes html/template could not parse, or changed, because it reads
 * the text of the template to decide how to escape what follows. Each case
 * renders through the real Go html/template (`renderGoTemplateComponent`). A
 * value escaped by context is compared with the output html/template gives
 * the same value after the same literal text.
 */
import { describe, test, expect, setDefaultTimeout } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { renderGoTemplateComponent } from '@barefootjs/go-template/test-render'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'

// A test here runs `go build` several times, on a cold build cache the first time.
setDefaultTimeout(120_000)

const HOSTILE = 'javascript:alert(1)'
const QUERY = 'a&b=c"<'

/** The `href` values of `elements`, rendered in one component. */
async function hrefs(elements: readonly string[], props: Record<string, unknown>): Promise<string[]> {
  const html = await renderGoTemplateComponent({
    source: `
const BASE: Record<string, string> = { path: '/x/', query: '/q?a=' }
const QUERY = '/q?a='
export function T({ a, on, off, kind }: { a: string; on: boolean; off: boolean; kind: string }) {
  const own = a
  return <div>${elements.join('')}</div>
}
`,
    adapter: new GoTemplateAdapter(),
    props: { on: true, off: false, kind: 'path', ...props },
  })
  const values = [...html.matchAll(/ (?:href|image-url|action)="([^"]*)"/g)].map(m => m[1])
  expect(values).toHaveLength(elements.length)
  return values
}

describe('GoTemplateAdapter - a value after a branch in a URL is escaped as after the text of the taken arm', () => {
  // [with the branch, the same URL written without it]
  const PAIRS: [string, string][] = [
    ["<a href={`${off ? '/x' : ''}${a}`} />", '<a href={`${a}`} />'],
    ["<a href={`${on ? '/x' : ''}${a}`} />", '<a href={`/x${a}`} />'],
    ["<a href={`${on ? '' : '/x'}${a}`} />", '<a href={`${a}`} />'],
    ["<a href={`/p${on ? '?q=' : ''}${a}`} />", '<a href={`/p?q=${a}`} />'],
    ["<a href={`/p${off ? '?q=' : ''}${a}`} />", '<a href={`/p${a}`} />'],
    ["<a href={`/p${on ? '#' : '/'}${a}`} />", '<a href={`/p#${a}`} />'],
    ["<a href={`${off ? ' /x' : ' '}${a}`} />", '<a href={` ${a}`} />'],
    ["<a href={`${off ? '/x' : ''}${off ? '?q=' : ''}${a}`} />", '<a href={`${a}`} />'],
    ["<a href={`${off ? '/x' : ''}${on ? '?q=' : ''}${a}`} />", '<a href={`?q=${a}`} />'],
    ["<a href={`${off ? '/x' : ''}${a}${on ? '?q=' : ''}${a}`} />", '<a href={`${a}?q=${a}`} />'],
    ['<a href={`${BASE[kind]}${a}`} />', '<a href={`/x/${a}`} />'],
    ["<my-el image-url={`${off ? '/x' : ''}${a}`} />", '<my-el image-url={`${a}`} />'],
    ["<form action={`${off ? '/x' : ''}${a}`} />", '<form action={`${a}`} />'],
    ["<a href={`${off ? '/x' : ''}${`${a}`}`} />", '<a href={`${a}`} />'],
    ["<a href={`${off ? '/x' : ''}{{${a}`} />", '<a href={`{{${a}`} />'],
  ]
  for (const a of [HOSTILE, QUERY]) {
    test(a, async () => {
      expect(await hrefs(PAIRS.map(([branch]) => branch), { a })).toEqual(await hrefs(PAIRS.map(([, plain]) => plain), { a }))
    })
  }

  test('a `javascript:` value that starts the URL is filtered', async () => {
    expect(await hrefs([PAIRS[0][0], '<a href={`${BASE[kind]}${a}`} />', '<a href={on ? `${a}` : undefined} />'], { a: HOSTILE, kind: 'none' }))
      .toEqual(['#ZgotmplZ', '#ZgotmplZ', '#ZgotmplZ'])
  })

  test('a template literal in an omitting ternary is escaped as one that is not in a ternary', async () => {
    for (const a of [HOSTILE, QUERY]) {
      expect(await hrefs(['<a href={on ? `/p/${a}` : undefined} />', '<a href={on ? `/p?q=${a}` : null} />'], { a }))
        .toEqual(await hrefs(['<a href={`/p/${a}`} />', '<a href={`/p?q=${a}`} />'], { a }))
    }
  })

  describe('a template literal inside an omitting ternary', () => {
    test('escapes its plain values as the same literal does outside one', async () => {
      const LITERALS = [
        '`/p/${a}`',
        '`/p?q=${a}`',
        '`${a}/${a}`',
        '`${QUERY}${a}`',
        "`/p/${a ?? ''}?n=${a.length * 2}#${a.toUpperCase()}`",
        '`/p/${own}?q=${own}`',
        '`${`/p?q=${a}`}${a}`',
      ]
      const elements = (wrap: (literal: string) => string) => LITERALS.map(literal => `<a href={${wrap(literal)}} />`)
      for (const a of [HOSTILE, QUERY, 'x&admin=1#f']) {
        expect(await hrefs(elements(literal => `on ? ${literal} : undefined`), { a }), a)
          .toEqual(await hrefs(elements(literal => literal), { a }))
      }
    })

    test('is refused where an interpolation may be text that decides the escape', () => {
      const compile = (attribute: string): string[] => {
        const source = `
const BASE: Record<string, string> = { path: '/x/', query: '/q?a=' }
export function T({ a, on, kind }: { a: string; on: boolean; kind: string }) {
  const choice = on ? '/p?q=' : ''
  const nested = \`\${choice}\`
  return <a ${attribute} />
}
`
        const { errors } = compileJSX(source, 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
        return errors.map(e => e.code)
      }
      const LITERALS = [
        "`/p${on ? '?q=' : ''}${a}`",
        '`${BASE[kind]}${a}`',
        "`${BASE['query']}${a}`",
        '`${choice}${a}`',
        '`${nested}${a}`',
        "`/p${`${on ? '?q=' : ''}`}${a}`",
        "`/p${kind || '?q='}${a}`",
        "`/p${on && '?q='}${a}`",
      ]
      for (const name of ['href', 'image-url', 'style', 'onclick', 'srcSet']) {
        for (const literal of LITERALS) {
          expect(compile(`${name}={on ? ${literal} : undefined}`), `${name} ${literal}`).toEqual(['BF101'])
        }
      }
    })

    test('keeps every interpolation where the place of a value does not matter', async () => {
      const html = await renderGoTemplateComponent({
        source: `
const W: Record<number, string> = { 1: 'one', 2: 'two' }
export function T({ n, on }: { n: number; on: boolean }) {
  const choice = on ? 'x' : 'y'
  return <p title={on ? \`\${W[n]} items\` : undefined} class={on ? \`a \${on ? 'b' : 'c'} \${choice}\` : undefined} data-src={on ? \`\${on ? '?q=' : ''}&\` : null} />
}
`,
        adapter: new GoTemplateAdapter(),
        props: { n: 1, on: true },
      })
      expect(html).toContain('title="one items"')
      expect(html).toContain('class="a b x"')
      expect(html).toContain('data-src="?q=&amp;"')
    })
  })

  test('the branch keeps its own block when no value reads the mixed position', () => {
    const template = (value: string): string => {
      const source = `export function T({ a, on }: { a: string; on: boolean }) { return <a href={${value}} /> }`
      const { files } = compileJSX(source, 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
      return files.find(f => f.type === 'markedTemplate')?.content ?? ''
    }
    expect(template("`${on ? '/x' : ''}?q=${a}`")).toContain('"{{if .On}}/x{{else}}{{end}}?q={{.A}}"')
    expect(template("`${on ? '/x' : '/y'}${a}`")).toContain('"{{if .On}}/x{{else}}/y{{end}}{{.A}}"')
    expect(template("`${on ? '/x' : ''}/z`")).toContain('"{{if .On}}/x{{else}}{{end}}/z"')
  })

  describe('the size of the template is bounded', () => {
    const compile = (value: string) => {
      const source = `
const M: Record<string, string> = { p: '', q: '', r: '', s: '', t: '/', u: '/u', v: '?v=' }
export function T({ a, k, on }: { a: string; k: string; on: boolean }) { return <a href={${value}} /> }`
      const { errors, files } = compileJSX(source, 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
      return { codes: errors.map(e => e.code), size: (files.find(f => f.type === 'markedTemplate')?.content ?? '').length }
    }
    const lookups = (n: number) => `\`${'${M[k]}'.repeat(n)}\${a}\``

    test('arms that reach the same part of the URL share one copy of the rest', () => {
      const { codes, size } = compile(lookups(4))
      expect(codes).toEqual([])
      expect(size).toBeLessThan(16_000)
    })

    test('a URL that needs too many copies is refused', () => {
      const ternaries = Array.from({ length: 40 }, (_, i) => "${on ? '" + (i % 2 ? '?' : '/') + "' : ''}${a}").join('')
      for (const value of [lookups(40), `\`${ternaries}\``]) {
        const { codes, size } = compile(value)
        expect(codes).toEqual(['BF101'])
        expect(size).toBeLessThan(1_000)
      }
    })
  })
})

describe('GoTemplateAdapter - a number beside a branch in a template literal', () => {
  test('is a number in a handler, and spelled as JS spells it elsewhere', async () => {
    const html = await renderGoTemplateComponent({
      source: `
const KIND: Record<'row' | 'cell', string> = { row: 'selectRow', cell: 'selectCell' }
export function T({ n, big, m, on, kind }: { n: number; big: number; m?: number; on: boolean; kind: 'row' | 'cell' }) {
  return <p
    onclick={\`selectRow(\${on ? 'true' : 'false'}, \${n}, \${n + 1}, \${m}, \${big}, '\${big}')\`}
    onfocus={\`\${KIND[kind]}(\${n})\`}
    style={\`--a:\${on ? '1' : '2'};--b:\${big};left:\${n * -1.5}px\`}
    title={\`\${on ? 'n' : ''} \${big} \${n}\`}
  />
}
`,
      adapter: new GoTemplateAdapter(),
      props: { n: 42, big: 1234567890, m: 7, on: true, kind: 'row' },
    })
    const attribute = (name: string) => html.match(new RegExp(` ${name}="([^"]*)"`))?.[1].replaceAll('&#39;', "'").replaceAll(/\s+/g, ' ')
    expect(attribute('onclick')).toBe("selectRow(true, 42 , 43 , 7 , 1234567890 , '1234567890')")
    expect(attribute('onfocus')).toBe('selectRow( 42 )')
    expect(attribute('style')).toBe('--a:1;--b:1234567890;left:-63px')
    expect(attribute('title')).toBe('n 1234567890 42')
  })
})

describe('GoTemplateAdapter - a value in a handler inside an omitting ternary', () => {
  const handler = async (literal: string, props: Record<string, unknown>): Promise<string> => {
    const html = await renderGoTemplateComponent({
      source: `
export function T({ a, n, big, on }: { a: string; n: number; big: number; on: boolean }) {
  return <p onclick={on ? ${literal} : undefined} />
}
`,
      adapter: new GoTemplateAdapter(),
      props: { a: 'x', n: 42, big: 1234567890, on: true, ...props },
    })
    const value = html.match(/ onclick="([^"]*)"/)?.[1] ?? ''
    return value.replaceAll('&#34;', '"').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&').replaceAll(/\s+/g, ' ')
  }

  test('a number and a boolean keep their type in code', async () => {
    expect(await handler('`f(${n}, ${n + 1}, ${on}, ${big})`', {})).toBe('f( 42 , 43 , true , 1234567890 )')
  })

  test('a number in a string is spelled as JS spells it', async () => {
    expect(await handler("`f('/x/${big}', \"${n}\", ${n})`", {})).toBe("f('/x/1234567890', \"42\", 42 )")
    expect(await handler("`f('it\\\\'s ${big}', ${n})`", {})).toBe("f('it\\'s 1234567890', 42 )")
  })

  test('a hostile string stays inert in code and in a string', async () => {
    const a = `'");alert(1)//</script>`
    const code = await handler('`f(${a})`', { a })
    expect(code).toBe(String.raw`f("'\");alert(1)//\u003c/script\u003e")`)
    const inString = await handler("`f('${a}')`", { a })
    expect(inString).toBe(String.raw`f('\u0027\u0022);alert(1)\/\/\u003c\/script\u003e')`)
  })
})

describe('GoTemplateAdapter - literal raw text prints as written wherever it stands', () => {
  const STYLE = '<style>.a &#123; --u: https://example.test &#125; /* note */ .b &#123; color: red &#125;</style>'
  const SCRIPT = '<script id="s">f(1) // done</script>'
  const WRITTEN = ['<style>.a { --u: https://example.test } /* note */ .b { color: red }</style>', '<script id="s">f(1) // done</script>']

  const render = (body: string) => renderGoTemplateComponent({
    source: `
import { Card } from './card'
export function T({ a, on }: { a: string; on: boolean }) {
  return <div>${body}</div>
}
`,
    components: {
      './card.tsx': `
export function Card({ children, header }: { children?: any; header?: any }) {
  return <section><header>{header}</header>{children}</section>
}
`,
    },
    adapter: new GoTemplateAdapter(),
    props: { a: 'x', on: true },
  })

  const PLACES: Record<string, string> = {
    'in the element': `${STYLE}${SCRIPT}`,
    'under a condition': `{on ? <p>${STYLE}${SCRIPT}</p> : null}`,
    'in static children': `<Card>${STYLE}${SCRIPT}</Card>`,
    'in children beside a value': `<Card>${STYLE}${SCRIPT}<b>{a}</b></Card>`,
    'in a static named slot': `<Card header={<p>${STYLE}${SCRIPT}</p>} />`,
    'in a named slot beside a value': `<Card header={<p>${STYLE}${SCRIPT}{a}</p>} />`,
  }
  for (const [name, body] of Object.entries(PLACES)) {
    test(name, async () => {
      const html = await render(body)
      for (const element of WRITTEN) expect(html).toContain(element)
      expect(html).not.toContain('bf_raw_text_literal')
    })
  }

  test('a refusal inside a portal is reported once, whatever raw text stands beside it', () => {
    const compile = (body: string): string[] => {
      const source = `
'use client'
import { createSignal } from '@barefootjs/client'
import { Portal } from './portal'
function Head({ header }: { header: any }) { return <div>{header}</div> }
export function T() {
  const [items] = createSignal(['a', 'b'])
  return <div><Portal>${body}<ul>{items().map(x => <li key={x}><Head header={<i>{x}</i>} /></li>)}</ul></Portal></div>
}
`
      return compileJSX(source, 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false }).errors.map(e => e.code)
    }
    expect(compile('')).toEqual(['BF101'])
    expect(compile(SCRIPT)).toEqual(['BF101'])
  })

  test('markup html/template does not parse holds no action', () => {
    const template = (body: string): string => {
      const source = `
import { Async } from '@barefootjs/client'
import { Portal } from './portal'
export function T({ a }: { a: string }) {
  return <div>${body}</div>
}
`
      const { errors, files } = compileJSX(source, 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
      expect(errors).toEqual([])
      return files.find(f => f.type === 'markedTemplate')?.content ?? ''
    }
    const fallback = template(`<Async fallback={<p>${SCRIPT}</p>}><b>x</b></Async>`)
    expect(fallback).toContain(String.raw`<script id=\"s\">f(1) // done</script>`)
    expect(fallback).not.toContain('bf_raw_text_literal')

    const portal = template(`<Portal><p>${SCRIPT}</p></Portal>`)
    expect(portal).toContain(String.raw`<script id=\"s\">f(1) // done</script>`)
    expect(portal).not.toContain('bf_raw_text_literal')
    // A dynamic portal is parsed as a template of its own.
    const dynamic = template(`<Portal><p>${SCRIPT}{a}</p></Portal>`)
    expect(dynamic).toContain('bfPortalHTML')
    expect(dynamic).toContain('bf_raw_text_literal')
  })
})
