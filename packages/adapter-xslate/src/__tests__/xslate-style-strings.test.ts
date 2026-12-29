/**
 * A string in a `style` value stays a string: Kolon compiles an integer-like
 * literal to an integer, which `style_object` would give `px`.
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { XslateAdapter } from '../adapter/xslate-adapter.ts'

function style(entries: string): string {
  const source = `export function A({ on, x }: { on: boolean; x: string }) { return <p style={{ ${entries} }}>x</p> }`
  const result = compileJSX(source, 'A.tsx', { adapter: new XslateAdapter() })
  expect(result.errors).toEqual([])
  const template = result.files.find(f => f.type === 'markedTemplate')!.content
  return template.match(/\$bf\.style_object\(.*?\) \| mark_raw/s)![0]
}

describe('Xslate style value strings', () => {
  test('an integer-like literal is passed through $bf.string', () => {
    expect(style(`right: '3', top: x, padding: on ? '2' : 1`)).toBe(
      `$bf.style_object('right', $bf.string('3'), 'top', $x, 'padding', ($on ? $bf.string('2') : 1)) | mark_raw`,
    )
  })

  test('quoted integers inside a longer string are left alone', () => {
    const multiline = style(`fontFamily: "'3',\\n sans-serif", top: x`)
    expect(multiline).toContain(`"'3',\\n sans-serif"`)
    expect(multiline).not.toContain('$bf.string')
    expect(style(`fontFamily: on ? "a '3' b" : x`)).not.toContain('$bf.string')
  })
})
