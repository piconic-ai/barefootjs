// site/ui/build.ts scans both ./**/*.tsx and ./dist/**/*.tsx with UnoCSS. This is the end-to-end
// backstop for how the compiler spells class strings (see packages/jsx/src/js-string-literal.ts).
import { beforeAll, describe, expect, test } from 'bun:test'
import { createGenerator } from '@unocss/core'
import presetWind4 from '@unocss/preset-wind4'
import { compileJSX } from '@barefootjs/jsx'
import { HonoAdapter } from '../adapter/hono-adapter'

const SOURCE = `
"use client"
import { Child } from './Child'
type K = 'first' | 'second'
const widths: Record<K, string> = { first: 'w-4 data-[state=open]:mt-1', second: 'w-6' }
export function C(props: { active: boolean; variant: K; extra: string }) {
  return (
    <div className="w-1 w-1/2">
      <span className={\`w-2 [&>*]:w-full \${props.extra}\`} />
      <span className={props.active ? 'w-3 has-[>svg]:px-3' : 'w-7'} />
      <span className={widths[props.variant]} />
      <Child className="w-5" />
    </div>
  )
}
`

const expected = [
  'w-1', 'w-1/2',
  'w-2', '[&>*]:w-full',
  'w-3', 'has-[>svg]:px-3', 'w-7',
  'w-4', 'data-[state=open]:mt-1', 'w-6',
  'w-5',
]

const uno = await createGenerator({ presets: [presetWind4()] })

async function extraction(source: string, tokens: readonly string[]) {
  const result = compileJSX(source, 'C.tsx', { adapter: new HonoAdapter() })
  expect(result.errors).toHaveLength(0)
  const template = result.files.find(file => file.type === 'markedTemplate')
  if (!template) throw new Error('Missing Hono marked template')
  const input = await uno.generate(source, { preflights: false })
  for (const token of tokens) expect(input.matched).toContain(token)
  const output = await uno.generate(template.content, { preflights: false })
  return {
    missing: tokens.filter(token => !output.matched.has(token)),
    unexpected: [...output.matched].filter(token => !input.matched.has(token)),
  }
}

const clean = { missing: [], unexpected: [] }

describe('UnoCSS extraction from Hono TSX (#4060)', () => {
  test('preserves classes across the emission paths', async () => {
    expect(await extraction(SOURCE, expected)).toEqual(clean)
  })

  for (const [path, original, replacement, tokens] of [
    // Known holes, pinned loudly: a fixed hole turns its `test.failing` red, which
    // forces the pin's removal.
    // #4060: codeSafeStringLiteral escapes < in a ternary branch (`'<sm:mt-2'` -> `\u003c`).
    ['ternary', 'has-[>svg]:px-3', '<sm:mt-2', ['<sm:mt-2']],
    // #4060: a static JSX attribute encodes &, > and < as HTML entities, so UnoCSS
    // loses the class (`[&amp;_svg]:size-4`) and may extract a garbage one.
    ['static attribute, >', 'w-1 w-1/2', '[&>*]:w-3 <sm:mt-3', ['[&>*]:w-3', '<sm:mt-3']],
    ['static attribute, &', 'w-1 w-1/2', '[&_svg]:size-4', ['[&_svg]:size-4']],
  ] as const) {
    describe(path, () => {
      let diff: Awaited<ReturnType<typeof extraction>>
      beforeAll(async () => {
        diff = await extraction(SOURCE.replace(original, replacement), tokens)
      })
      test.failing('preserves the extracted classes', () => {
        expect(diff).toEqual(clean)
      })
    })
  }
})
