// The "Version Packages" PR description, and the GitHub Release made from it,
// are composed from the CHANGELOG sections that PR writes, the merged pull
// requests since the previous release, and an optional hand-written
// highlights file.
import { describe, expect, test } from 'bun:test'
import { parseChangesetsChangelog } from '../release-notes'
import {
  collectChanges,
  HIGHLIGHTS_TEMPLATE,
  type MergedPull,
  parseFirstParentLog,
  pullForCommit,
  readHighlights,
  renderReleaseBody,
  topVersion,
} from '../release-pr-body'

const changelog = (name: string, body: string[]) =>
  parseChangesetsChangelog([`# ${name}`, '', ...body].join('\n'))

const JSX = changelog('@barefootjs/jsx', [
  '## 0.44.0',
  '',
  '### Minor Changes',
  '',
  '- aaaaaaa: Server components no longer send their props to the browser.',
  '',
  '  Before, every prop was serialized.',
  '',
  '  **Breaking.** A server component can no longer pass a function (`BF004`).',
  '',
  '  - Move the function into the client component.',
  '',
  '- bbbbbbb: `<Region>` takes an explicit `id`.',
  '',
  '### Patch Changes',
  '',
  '- ccccccc: A portal id restarts on each request.',
  '- Updated dependencies [aaaaaaa]',
  '  - @barefootjs/shared@0.44.0',
  '',
  '## 0.43.0',
  '',
  '### Patch Changes',
  '',
  '- ddddddd: Older fix.',
])

const CLIENT = changelog('@barefootjs/client', [
  '## 0.44.0',
  '',
  '### Patch Changes',
  '',
  '- bbbbbbb: `<Region>` takes an explicit `id`.',
  '- eeeeeee: Test harness only, no runtime behavior change.',
  '',
  '## 0.43.0',
  '',
  'No changes in this release.',
])

describe('collectChanges', () => {
  const changes = collectChanges(
    [
      { pkg: '@barefootjs/jsx', notes: JSX.get('0.44.0')! },
      { pkg: '@barefootjs/client', notes: CLIENT.get('0.44.0')! },
    ],
  )

  test('a changeset written into several CHANGELOGs is one change, listing every package', () => {
    const region = changes.find((c) => c.commit === 'bbbbbbb')!
    expect(region.packages).toEqual(['@barefootjs/jsx', '@barefootjs/client'])
    expect(changes.filter((c) => c.commit === 'bbbbbbb')).toHaveLength(1)
  })

  test('two changesets added by one commit stay two changes', () => {
    // Changesets prefixes every entry with the commit that added its file, so
    // one commit that adds two changesets gives two entries the same hash.
    const twin = changelog('@barefootjs/x', [
      '## 1.1.0',
      '',
      '### Minor Changes',
      '',
      '- 1234567: First change.',
      '- 1234567: Second change.',
    ])
    const changes = collectChanges([{ pkg: '@barefootjs/x', notes: twin.get('1.1.0')! }])
    expect(changes.map((c) => c.summary)).toEqual(['First change.', 'Second change.'])
    expect(changes.every((c) => c.commit === '1234567')).toBe(true)
  })

  test('the strongest bump of a shared changeset decides its kind', () => {
    expect(changes.find((c) => c.commit === 'bbbbbbb')!.kind).toBe('feature')
  })

  test('a paragraph that starts with Breaking makes it breaking, and the text from there on is its migration', () => {
    const breaking = changes.find((c) => c.commit === 'aaaaaaa')!
    expect(breaking.kind).toBe('breaking')
    expect(breaking.summary).toBe('Server components no longer send their props to the browser.')
    expect(breaking.migration).toEqual([
      '**Breaking.** A server component can no longer pass a function (`BF004`).',
      '',
      '- Move the function into the client component.',
    ])
  })

  test('dependency-bump items are not changes', () => {
    expect(changes.some((c) => c.summary.startsWith('Updated dependencies'))).toBe(false)
  })

  test('a patch is a fix', () => {
    expect(changes.find((c) => c.commit === 'ccccccc')!.kind).toBe('fix')
  })

  test('a Major Changes item is breaking even without the marker', () => {
    const major = changelog('@barefootjs/x', ['## 1.0.0', '', '### Major Changes', '', '- fffffff: Drop Node 18.'])
    const [change] = collectChanges([{ pkg: '@barefootjs/x', notes: major.get('1.0.0')! }])
    expect(change.kind).toBe('breaking')
    expect(change.migration).toEqual([])
  })
})

describe('topVersion', () => {
  test('is the version most CHANGELOGs open with', () => {
    expect(topVersion([JSX, CLIENT, changelog('@barefootjs/old', ['## 0.43.0'])])).toBe('0.44.0')
  })
})

describe('parseFirstParentLog', () => {
  const log = [
    ['1111111111', 'Merge pull request #12 from org/feature', 'feat(hono): keep server components on the server\n'],
    ['2222222222', 'fix(router): carry portals (#13)', ''],
    ['3333333333', 'chore: sync Perl $VERSION and Changes [skip ci]', ''],
  ]
    .map((fields) => fields.join('\x1f'))
    .join('\x1e')

  test('reads merge commits and squash merges, and skips commits that are no pull request', () => {
    expect(parseFirstParentLog(log)).toEqual([
      { sha: '1111111111', number: 12, title: 'feat(hono): keep server components on the server' },
      { sha: '2222222222', number: 13, title: 'fix(router): carry portals' },
    ])
  })
})

describe('pullForCommit', () => {
  const pulls: MergedPull[] = [
    { sha: '9999999999', number: 21, title: 'feat: later' },
    { sha: '8888888888', number: 20, title: 'feat: earlier' },
  ]

  test('a commit on the first-parent line is its own pull request', () => {
    expect(pullForCommit('8888888', pulls, () => [])).toBe(20)
  })

  test('a commit inside a merged branch belongs to the oldest first-parent merge that contains it', () => {
    // rev-list prints newest first.
    expect(pullForCommit('7777777', pulls, () => ['9999999999', '8888888888', '5555555555'])).toBe(20)
  })

  test('a commit no merge contains has no pull request', () => {
    expect(pullForCommit('7777777', pulls, () => ['5555555555'])).toBeUndefined()
  })
})

describe('readHighlights', () => {
  test('drops HTML comments and surrounding blank lines', () => {
    expect(readHighlights('<!-- how to use this file -->\n\nThis release keeps data on the server.\n\n')).toBe(
      'This release keeps data on the server.',
    )
  })

  test('a file with only its instructions is no highlight', () => {
    expect(readHighlights('<!--\nWrite here.\n-->\n')).toBe('')
  })

  test('no comment opener survives, even one assembled from the pieces of another', () => {
    expect(readHighlights('<!<!---->-- hidden')).not.toContain('<!--')
  })

  test('an unclosed comment hides the rest, as it does in HTML', () => {
    expect(readHighlights('Shown.\n<!-- never closed\nHidden.')).toBe('Shown.')
  })

  test('the file a release resets to has no highlight', () => {
    expect(readHighlights(HIGHLIGHTS_TEMPLATE)).toBe('')
  })
})

describe('renderReleaseBody', () => {
  const changes = collectChanges([
    { pkg: '@barefootjs/jsx', notes: JSX.get('0.44.0')! },
    { pkg: '@barefootjs/client', notes: CLIENT.get('0.44.0')! },
  ])
  const pullOf = new Map([
    ['aaaaaaa', 12],
    ['bbbbbbb', 14],
  ])
  const pulls: MergedPull[] = [
    { sha: '1', number: 12, title: 'feat(hono)!: keep server components on the server' },
    { sha: '2', number: 13, title: 'fix(router): carry portals' },
    { sha: '3', number: 14, title: 'feat(jsx): <Region> takes an id' },
    { sha: '4', number: 15, title: 'docs: refresh the README' },
  ]
  const input = {
    version: '0.44.0',
    previousVersion: '0.43.0',
    highlights: 'This release keeps data on the server.',
    changes,
    pullOf,
    pulls,
  }
  const body = renderReleaseBody(input)

  test('opens with the version and the highlights', () => {
    expect(body).toContain('## barefootjs 0.44.0\n\nThis release keeps data on the server.\n')
  })

  test('lists breaking changes with their packages, pull request and migration', () => {
    expect(body).toContain(
      [
        '### Breaking changes',
        '',
        '- Server components no longer send their props to the browser. (#12)',
        '',
        '  Packages: `@barefootjs/jsx`',
        '',
        '  **Breaking.** A server component can no longer pass a function (`BF004`).',
        '',
        '  - Move the function into the client component.',
      ].join('\n'),
    )
  })

  test('a change with no known pull request names its commit', () => {
    expect(body).toContain('- A portal id restarts on each request. (ccccccc)')
  })

  test('lists every merged pull request since the previous release, grouped by type', () => {
    expect(body).toContain('4 pull requests merged since 0.43.0.')
    expect(body).toContain('**Features**\n\n- #12 feat(hono)!: keep server components on the server\n- #14 feat(jsx): <Region> takes an id')
    expect(body).toContain('**Fixes**\n\n- #13 fix(router): carry portals')
    expect(body).toContain('**Other**\n\n- #15 docs: refresh the README')
  })

  test('says how to change it, in a comment that does not render', () => {
    expect(body.startsWith('<!--')).toBe(true)
    expect(body).toContain('.github/release-highlights.md')
  })

  test('drops the migration text, then the pull request titles, to stay under the limit', () => {
    const short = renderReleaseBody({ ...input, limit: body.length - 10 })
    expect(short.length).toBeLessThanOrEqual(body.length - 10)
    expect(short).not.toContain('Move the function into the client component.')
    expect(short).toContain('migration steps are in the `CHANGELOG.md` files')

    const shorter = renderReleaseBody({ ...input, limit: short.length - 10 })
    expect(shorter).toContain('**Features**\n\n#12, #14\n')
    expect(shorter).not.toContain('carry portals')
  })

  test('a release with no changes says so', () => {
    const empty = renderReleaseBody({ ...input, highlights: '', changes: [], pulls: [] })
    expect(empty).toContain('No changes in this release.')
  })
})
