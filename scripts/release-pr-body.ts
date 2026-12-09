#!/usr/bin/env bun
//
// The "Version Packages" PR description (scripts/lib/release-pr-body.ts).
//
//   bun scripts/release-pr-body.ts compose --release-ref <ref> --base-ref <ref>
//     Print the description. <release-ref> is the Version Packages branch
//     (its CHANGELOG sections are the entries); <base-ref> is the main commit
//     it was cut from (the highlights file and the pull request list).
//
//   bun scripts/release-pr-body.ts clear-highlights
//     Reset .github/release-highlights.md for the next release. The release
//     workflow's version script runs it, so the Version Packages PR carries
//     the reset and merging it empties the file on main.
//
// Reads git only. Run in a clone with history and tags (fetch-depth: 0).

import { writeFileSync } from 'fs'
import { parseChangesetsChangelog, type ReleaseNotes } from './lib/release-notes'
import {
  collectChanges,
  HIGHLIGHTS_PATH,
  HIGHLIGHTS_TEMPLATE,
  parseFirstParentLog,
  pullForCommit,
  readHighlights,
  renderReleaseBody,
  topVersion,
} from './lib/release-pr-body'

function git(args: string[]): string {
  const run = Bun.spawnSync(['git', ...args], { stdout: 'pipe', stderr: 'pipe' })
  if (run.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${run.stderr.toString().trim()}`)
  return run.stdout.toString()
}

function gitOr(args: string[], fallback: string): string {
  try {
    return git(args)
  } catch {
    return fallback
  }
}

function option(name: string): string {
  const at = process.argv.indexOf(name)
  const value = at >= 0 ? process.argv[at + 1] : undefined
  if (!value) throw new Error(`missing ${name}`)
  return value
}

function compose(): string {
  const releaseRef = option('--release-ref')
  const baseRef = option('--base-ref')

  // A shallow clone ends the history before the previous release's tag, so
  // the pull request list and the entries' pull requests would come out
  // short without any error.
  if (git(['rev-parse', '--is-shallow-repository']).trim() === 'true') {
    throw new Error('the repository is shallow: fetch its full history (fetch-depth: 0) first')
  }

  // Every package CHANGELOG on the release branch, in path order.
  const paths = git(['ls-tree', '-r', '--name-only', releaseRef, '--', 'packages'])
    .split('\n')
    .filter((path) => /^packages\/[^/]+\/CHANGELOG\.md$/.test(path))
    .sort()
  const changelogs = paths.map((path) => {
    const pkg = JSON.parse(git(['show', `${releaseRef}:${path.replace(/CHANGELOG\.md$/, 'package.json')}`])).name as string
    return { pkg, releases: parseChangesetsChangelog(git(['show', `${releaseRef}:${path}`])) }
  })

  const version = topVersion(changelogs.map((c) => c.releases))
  if (!version) throw new Error(`no CHANGELOG under packages/ at ${releaseRef}`)
  const sections = changelogs
    .filter((c) => c.releases.has(version))
    .map((c) => ({ pkg: c.pkg, notes: c.releases.get(version) as ReleaseNotes }))

  // The previous release is the version after this one in a CHANGELOG whose
  // tag exists (Changesets tags each published package `<name>@<version>`).
  let previousVersion: string | undefined
  let previousTag: string | undefined
  for (const { pkg, releases } of changelogs) {
    const versions = [...releases.keys()]
    const prev = versions[versions.indexOf(version) + 1]
    if (!prev) continue
    const tag = `${pkg}@${prev}`
    if (gitOr(['rev-parse', '-q', '--verify', `refs/tags/${tag}`], '').trim()) {
      previousVersion = prev
      previousTag = tag
      break
    }
  }

  const pulls = previousTag
    ? parseFirstParentLog(git(['log', '--first-parent', '--format=%H%x1f%s%x1f%b%x1e', `${previousTag}..${baseRef}`]))
    : []

  const changes = collectChanges(sections)
  const pullOf = new Map<string, number>()
  for (const change of changes) {
    if (!change.commit) continue
    const number = pullForCommit(change.commit, pulls, (commit) =>
      gitOr(['rev-list', '--ancestry-path', `${commit}..${baseRef}`], '').split('\n').filter(Boolean),
    )
    if (number !== undefined) pullOf.set(change.commit, number)
  }

  const highlights = readHighlights(gitOr(['show', `${baseRef}:${HIGHLIGHTS_PATH}`], ''))
  return renderReleaseBody({ version, previousVersion, highlights, changes, pullOf, pulls })
}

const command = process.argv[2]
if (command === 'compose') {
  process.stdout.write(compose())
} else if (command === 'clear-highlights') {
  writeFileSync(HIGHLIGHTS_PATH, HIGHLIGHTS_TEMPLATE)
} else {
  console.error('usage: release-pr-body.ts compose --release-ref <ref> --base-ref <ref> | clear-highlights')
  process.exit(2)
}
