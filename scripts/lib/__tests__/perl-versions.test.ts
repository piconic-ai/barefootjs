/**
 * The Perl dists are released from the commit that the "Version Packages" PR
 * merges, so that commit must already carry the version of package.json
 * (`release:version` runs scripts/sync-perl-versions.ts). The release job runs
 * this file before it builds the dists. Read from the tree
 * rather than from the script's own list, so that a module missing from the
 * list fails here too.
 */
import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const PACKAGES = resolve(import.meta.dir, '../../../packages')
const CORE = 'adapter-perl' // the dist BarefootJS, which the others require
const dists = readdirSync(PACKAGES).filter((name) => existsSync(join(PACKAGES, name, 'Makefile.PL')))

const read = (dist: string, file: string) => readFileSync(join(PACKAGES, dist, file), 'utf8')

test('finds the Perl dists', () => {
  expect(dists).not.toEqual([])
})

describe.each(dists)('%s', (dist) => {
  const { version } = JSON.parse(read(dist, 'package.json')) as { version: string }

  // The whole line: the sync only rewrites this exact form
  test('every $VERSION is the version of package.json', () => {
    const found = readdirSync(join(PACKAGES, dist, 'lib'), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.pm'))
      .flatMap((file) =>
        [...read(dist, join('lib', file)).matchAll(/^\s*our\s+\$VERSION\b.*$/gm)].map((m) => `${file}: ${m[0].trim()}`),
      )
    expect(found).not.toEqual([])
    expect(found.filter((line) => !line.endsWith(`: our $VERSION = "${version}";`))).toEqual([])
  })

  test('Changes has an entry for the version', () => {
    expect(read(dist, 'Changes').split('\n').some((line) => line.startsWith(`${version} - `))).toBe(true)
  })

  test.skipIf(dist === CORE)('requires the core at the same version', () => {
    const floors = [...read(dist, 'cpanfile').matchAll(/^requires 'BarefootJS', '(.+?)';/gm)].map((m) => m[1])
    expect(floors).toEqual([version])
  })
})
