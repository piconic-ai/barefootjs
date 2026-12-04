// Native-registry release notes are read back from the CHANGELOG.md the
// "Version Packages" PR writes, and rendered into CPAN's Changes.
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'fs'
import { join } from 'path'
import { fileURLToPath } from 'url'
import {
  fillCpanChanges,
  LOCKSTEP_NOTE,
  parseChangesetsChangelog,
  renderCpanChangesBody,
} from '../release-notes'

const CHANGELOG = [
  '# @barefootjs/mojolicious',
  '',
  '## 0.42.0',
  '',
  '### Minor Changes',
  '',
  '- 93ccd4c: Add `island(name, props)` to the Perl runtime.',
  '  ',
  '  The Ruby runtime gains the same operation:',
  '',
  '  ```erb',
  '  <%= bf.island("LikeButton") %>',
  '  ```',
  '',
  '### Patch Changes',
  '',
  '- Updated dependencies [93ccd4c]',
  '  - @barefootjs/shared@0.42.0',
  '',
  '## 0.41.4',
  '',
  '### Patch Changes',
  '',
  '- f057fd4: Raw text is no longer escaped.',
  '- Updated dependencies [f057fd4]',
  '  - @barefootjs/shared@0.41.4',
  '- @barefootjs/client@0.41.4',
  '',
  '## 0.41.3',
  '',
  'No changes in this release.',
  '',
  '## 0.41.2',
  '',
  '### Patch Changes',
  '',
  '- Updated dependencies [abc1234]',
  '  - @barefootjs/shared@0.41.2',
  '- create-barefootjs@0.41.2',
  '',
].join('\n')

describe('parseChangesetsChangelog', () => {
  const releases = parseChangesetsChangelog(CHANGELOG)

  test('keys every release section by version, newest first', () => {
    expect([...releases.keys()]).toEqual(['0.42.0', '0.41.4', '0.41.3', '0.41.2'])
  })

  test('groups items under their bump heading, without the commit hash', () => {
    const r = releases.get('0.42.0')!
    expect(r.groups.map((g) => g.heading)).toEqual(['Minor Changes', 'Patch Changes'])
    expect(r.groups[0].items[0][0]).toBe('Add `island(name, props)` to the Perl runtime.')
  })

  test('keeps continuation paragraphs and code fences verbatim, de-indented', () => {
    expect(parseChangesetsChangelog(CHANGELOG).get('0.42.0')!.groups[0].items[0]).toEqual([
      'Add `island(name, props)` to the Perl runtime.',
      '',
      'The Ruby runtime gains the same operation:',
      '',
      '```erb',
      '<%= bf.island("LikeButton") %>',
      '```',
    ])
  })

  test('records free text under a version as a note', () => {
    expect(releases.get('0.41.3')!).toEqual({ version: '0.41.3', groups: [], notes: ['No changes in this release.'] })
  })

  test('does not mistake ordinary text before a colon for a hash', () => {
    const r = parseChangesetsChangelog('## 1.0.0\n\n### Patch Changes\n\n- Note: keep this prefix\n')
    expect(r.get('1.0.0')!.groups[0].items[0][0]).toBe('Note: keep this prefix')
  })
})

describe('renderCpanChangesBody', () => {
  const releases = parseChangesetsChangelog(CHANGELOG)

  test('renders CPAN::Changes groups and items, dropping npm dependency bumps', () => {
    expect(renderCpanChangesBody(releases.get('0.42.0')!)).toEqual([
      '    [Minor Changes]',
      '    - Add `island(name, props)` to the Perl runtime.',
      '',
      '      The Ruby runtime gains the same operation:',
      '',
      '      ```erb',
      '      <%= bf.island("LikeButton") %>',
      '      ```',
    ])
    expect(renderCpanChangesBody(releases.get('0.41.4')!)).toEqual([
      '    [Patch Changes]',
      '    - Raw text is no longer escaped.',
    ])
  })

  test('says something for a lockstep-only release', () => {
    expect(renderCpanChangesBody(releases.get('0.41.3')!)).toEqual([`    - ${LOCKSTEP_NOTE}`])
    expect(renderCpanChangesBody(releases.get('0.41.2')!)).toEqual([`    - ${LOCKSTEP_NOTE}`])
  })
})

describe('fillCpanChanges', () => {
  const releases = parseChangesetsChangelog(CHANGELOG)
  const changes = [
    'Revision history for Perl extension Mojolicious-Plugin-BarefootJS',
    '',
    '{{$NEXT}}',
    '',
    '0.42.0 - 2026-12-04',
    '',
    '0.41.4 - 2026-11-26',
    '    - Written by hand.',
    '',
    '0.41.3 - 2026-11-18',
    '',
    '0.8.0 - 2026-06-06',
    '',
    '    - Initial version.',
    '',
  ].join('\n')

  test('fills empty entries, keeps written ones and unknown versions as they are', () => {
    expect(fillCpanChanges(changes, releases)).toBe(
      [
        'Revision history for Perl extension Mojolicious-Plugin-BarefootJS',
        '',
        '{{$NEXT}}',
        '',
        '0.42.0 - 2026-12-04',
        '    [Minor Changes]',
        '    - Add `island(name, props)` to the Perl runtime.',
        '',
        '      The Ruby runtime gains the same operation:',
        '',
        '      ```erb',
        '      <%= bf.island("LikeButton") %>',
        '      ```',
        '',
        '0.41.4 - 2026-11-26',
        '    - Written by hand.',
        '',
        '0.41.3 - 2026-11-18',
        `    - ${LOCKSTEP_NOTE}`,
        '',
        '0.8.0 - 2026-06-06',
        '',
        '    - Initial version.',
        '',
      ].join('\n'),
    )
  })

  test('is idempotent', () => {
    const once = fillCpanChanges(changes, releases)
    expect(fillCpanChanges(once, releases)).toBe(once)
  })
})

// The committed Changes files are what CPAN shows. Every release they list
// must carry a body, so an empty entry (the state metacpan showed before
// this was derived from CHANGELOG.md) fails here instead of on metacpan.
describe('committed Perl Changes', () => {
  const root = fileURLToPath(new URL('../../..', import.meta.url))
  for (const dir of ['packages/adapter-perl', 'packages/adapter-mojolicious', 'packages/adapter-xslate']) {
    test(`${dir}/Changes is in sync with its CHANGELOG.md`, () => {
      const changes = readFileSync(join(root, dir, 'Changes'), 'utf8')
      const changelog = parseChangesetsChangelog(readFileSync(join(root, dir, 'CHANGELOG.md'), 'utf8'))
      expect(fillCpanChanges(changes, changelog)).toBe(changes)
    })
  }
})
