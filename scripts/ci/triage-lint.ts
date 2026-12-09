#!/usr/bin/env bun
/**
 * Entry point of the `Triage Lint` workflow: checks the open issues' label
 * contract and lists the `silent` registry entries no tracker mentions. Policy
 * and rendering are in `scripts/lib/triage-lint.ts`.
 *
 * Read-only. Env: GITHUB_TOKEN (issues: read), GITHUB_REPOSITORY, optionally
 * GITHUB_API_URL and GITHUB_STEP_SUMMARY. No dependencies, so no `bun install`.
 * Locally: `GITHUB_TOKEN=$(gh auth token) GITHUB_REPOSITORY=owner/repo bun scripts/ci/triage-lint.ts`.
 *
 * Exits 1 when the label contract has findings; the registry list is
 * informational and never fails the run.
 */
import { appendFileSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { TRACKER_LABEL, entryKind, lintIssues, render, uncoveredSilentEntries } from '../lib/triage-lint'

const env = (name: string): string => {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}

const api = process.env.GITHUB_API_URL ?? 'https://api.github.com'
const repo = env('GITHUB_REPOSITORY')
const token = env('GITHUB_TOKEN')

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${api}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  })
  if (!res.ok) throw new Error(`GET ${path} -> ${res.status} ${await res.text()}`)
  return (await res.json()) as T
}

async function paginate<T>(path: string): Promise<T[]> {
  const all: T[] = []
  for (let page = 1; ; page++) {
    const sep = path.includes('?') ? '&' : '?'
    const batch = await get<T[]>(`${path}${sep}per_page=100&page=${page}`)
    all.push(...batch)
    if (batch.length < 100) return all
  }
}

interface ApiIssue {
  number: number
  title: string
  body: string | null
  labels: { name: string }[]
  pull_request?: unknown
}

const open = (await paginate<ApiIssue>(`/repos/${repo}/issues?state=open`)).filter((i) => !i.pull_request)
const issues = open.map((i) => ({ number: i.number, title: i.title, labels: i.labels.map((l) => l.name) }))
const findings = lintIssues(issues)

// A tracker "mentions" a registry id in its body or in any comment (agents append comments).
const trackers = open.filter((i) => i.labels.some((l) => l.name === TRACKER_LABEL))
const trackerTexts: string[] = []
for (const tracker of trackers) {
  trackerTexts.push(tracker.body ?? '')
  const comments = await paginate<{ body: string }>(`/repos/${repo}/issues/${tracker.number}/comments`)
  trackerTexts.push(...comments.map((c) => c.body))
}

const dir = join(import.meta.dir, '../../packages/adapter-tests/limitations')
const entries = readdirSync(dir)
  .filter((file) => file.endsWith('.ts') && file !== 'index.ts')
  .map((file) => ({ id: file.slice(0, -3), kind: entryKind(readFileSync(join(dir, file), 'utf8')) ?? 'unknown' }))

const uncovered = uncoveredSilentEntries(entries, trackerTexts)
// The job log carries the full registry list; the step summary stays short.
console.log(render(findings, uncovered))
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${render(findings, uncovered, 40)}\n`)
process.exit(findings.length === 0 ? 0 : 1)
