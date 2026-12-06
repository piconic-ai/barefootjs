/**
 * A server-component root ships no client JS (#4100), so the snapshot
 * generator stands in a bundle that only loads its client siblings. The
 * placeholders name the siblings' components, not their files, so a
 * sibling file whose name is not an identifier (`date-picker.tsx`) is
 * still inlined.
 */

import { describe, expect, test } from 'bun:test'
import { combineParentChildClientJs } from '@barefootjs/jsx'
import { serverRootLoaderFromSources } from '../snapshot-generator'

const sibling = `'use client'
export function DatePicker() { return <input /> }
`

describe('serverRootLoaderFromSources', () => {
  test('names the components a sibling exports', () => {
    expect(serverRootLoaderFromSources([{ path: 'date-picker.tsx', source: sibling }])).toBe(
      `import '/* @bf-child:DatePicker */'`,
    )
  })

  test('the combiner inlines a sibling whose file name has a hyphen', () => {
    const files = new Map([
      ['date-picker', `export function initDatePicker() {}\nhydrate('DatePicker', { init: initDatePicker })`],
      ['Root', serverRootLoaderFromSources([{ path: 'date-picker.tsx', source: sibling }])],
    ])
    const root = combineParentChildClientJs(files).get('Root') ?? ''
    expect(root).not.toContain('@bf-child')
    expect(root).toContain("hydrate('DatePicker'")
  })
})
