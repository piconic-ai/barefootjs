/**
 * A template literal that is an argument of a pipeline (a style value, a call
 * argument, a member receiver, a lookup or comment key) must be ONE Go value.
 * Its text form puts `{{…}}` actions inside the enclosing action, and the
 * template fails to parse. Each shape renders with the real Go html/template
 * (`renderGoTemplateComponent`) and compares with the Hono reference.
 */
import { describe, test, expect } from 'bun:test'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/index.ts'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render.tsx'
import { GoNotAvailableError, renderGoTemplateComponent } from '../test-render'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'

const PROPS = { n: 3, flag: true, items: ['3px', 'a'] }

const SHAPES: Record<string, string> = {
  'style value with a computed number': '<div style={{ width: `${Math.round(n / 7 * 100)}%` }}>a</div>',
  'style value of one interpolation': '<div style={{ zIndex: `${n}` }}>a</div>',
  'style value from a const': '<div style={{ width: w }}>a</div>',
  'style value in a loop row': '<ul>{items.map(x => <li key={x} style={{ width: `${x}%` }}>{x}</li>)}</ul>',
  'call argument': '<p>{Math.round(`${n}`)}</p>',
  'call argument inside a template literal': '<p>{`a ${Math.round(`${n}`)} c`}</p>',
  'String()': '<p>{String(`${n}`)}</p>',
  'JSON.stringify()': '<p>{JSON.stringify(`${n}px`)}</p>',
  '.toString() receiver': '<p>{`${n}px`.toString()}</p>',
  '.length receiver': '<p>{`${n}px`.length}</p>',
  'index receiver': '<p>{`${n}px`[0]}</p>',
  'Record lookup key': '<p className={`a ${M[`${n}`]}`}>a</p>',
  'loop-item comment key': '<ul>{items.map(x => flag ? <li key={`k-${x}`}>{x}</li> : null)}</ul>',
}

const source = (body: string) => `
const M: Record<string, string> = { '3': 'three' }
export function T({ n, flag, items }: { n: number; flag: boolean; items: string[] }) {
  const w = \`\${n}%\`
  return ${body}
}
`

/** The two adapters spell attribute spacing and a `"` differently. */
const normalize = (html: string) => html.replace(/\s+(?=[\w-]+=|>)/g, ' ').replaceAll('&#34;', '&quot;')

describe('a template literal as a pipeline argument', () => {
  for (const [name, body] of Object.entries(SHAPES)) {
    test(name, async () => {
      const options = { source: source(body), props: { ...PROPS } }
      let go: string
      try {
        go = await renderGoTemplateComponent({ ...options, adapter: new GoTemplateAdapter() })
      } catch (err) {
        if (err instanceof GoNotAvailableError) return
        throw err
      }
      const hono = await renderHonoComponent({ ...options, adapter: new HonoAdapter() })
      expect(normalize(go)).toBe(normalize(hono))
    }, 60_000)
  }
})
