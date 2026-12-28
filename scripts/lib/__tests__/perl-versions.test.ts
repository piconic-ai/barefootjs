/**
 * The Perl dists are released from the commit that the "Version Packages" PR
 * merges, so that commit must already carry the version of package.json
 * (`release:version` runs scripts/sync-perl-versions.ts). Read from the tree
 * rather than from the script's own list, so that a module missing from the
 * list fails here too.
 */
import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const PACKAGES = resolve(import.meta.dir, '../../../packages')
const dists = readdirSync(PACKAGES).filter((name) => existsSync(join(PACKAGES, name, 'Makefile.PL')))

const read = (dist: string, file: string) => readFileSync(join(PACKAGES, dist, file), 'utf8')

test('finds the Perl dists', () => {
  expect(dists).not.toEqual([])
})

describe.each(dists)('%s', (dist) => {
  const { version } = JSON.parse(read(dist, 'package.json')) as { version: string }

  test('every $VERSION is the version of package.json', () => {
    const found = readdirSync(join(PACKAGES, dist, 'lib'), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.pm'))
      .flatMap((file) =>
        [...read(dist, join('lib', file)).matchAll(/^our \$VERSION = "(.+?)";/gm)].map((m) => `${file} ${m[1]}`),
      )
    expect(found).not.toEqual([])
    expect(found.filter((line) => !line.endsWith(` ${version}`))).toEqual([])
  })

  test('Changes has an entry for the version', () => {
    expect(read(dist, 'Changes').split('\n').some((line) => line.startsWith(`${version} - `))).toBe(true)
  })

  test('a dependency on the core requires the same version', () => {
    const floors = [...read(dist, 'cpanfile').matchAll(/^requires 'BarefootJS', '(.+?)';/gm)].map((m) => m[1])
    expect(floors.filter((floor) => floor !== version)).toEqual([])
  })
})
