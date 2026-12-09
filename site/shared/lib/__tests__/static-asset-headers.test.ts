import { describe, test, expect } from 'bun:test'
import { HASHED_ASSET_HEADERS } from '../static-asset-headers'

// Parses one `_headers` block: a path line, then indented `Name: value` lines.
function parseBlock(block: string) {
  const [path, ...lines] = block.trimEnd().split('\n')
  const headers = Object.fromEntries(
    lines.map((line) => {
      expect(line).toMatch(/^ {2}\S/)
      const [name, ...value] = line.trim().split(':')
      return [name, value.join(':').trim()]
    }),
  )
  return { path, headers }
}

describe('HASHED_ASSET_HEADERS', () => {
  test('lets a browser keep a hashed client chunk for a year without asking again', () => {
    const { headers } = parseBlock(HASHED_ASSET_HEADERS)
    expect(headers['Cache-Control']).toBe('public, max-age=31536000, immutable')
  })

  test("covers only Vite's assets/ directory, where every file name carries a content hash", () => {
    // Vite writes `assets/[name]-[hash].js` under `base` (/static/components/
    // in both site/core and site/ui). Its siblings are not hashed: site/core's
    // /static/components/barefoot.js keeps one URL across deploys, and an
    // immutable copy of it would never update.
    const { path } = parseBlock(HASHED_ASSET_HEADERS)
    expect(path).toBe('/static/components/assets/*')
  })

  test('ends with a blank line, so the next block in _headers starts cleanly', () => {
    expect(HASHED_ASSET_HEADERS.endsWith('\n\n')).toBe(true)
  })
})
