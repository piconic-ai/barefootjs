/**
 * Triage lint: the label contract of the issue tracker, checked mechanically.
 *
 * The backlog is organised around root-cause trackers (label `tracker`);
 * symptoms are evidence attached to them (see "Findings outside this PR's
 * scope" in `.agents/skills/implement-issues/SKILL.md`). That only works while
 * every open issue says what it is and how ready it is, so this module lints:
 *
 * - every open issue has exactly one type label;
 * - every open issue has exactly one readiness label (`blocked` alone is a
 *   readiness too: an external dependency, composed with the type);
 * - a `bug` carries a contract label (`contract:silent|loud|reference`);
 * - a tracker is `needs-design` or `ready`, never both and never neither.
 *
 * It also reports, without failing, the `silent` registry entries that no
 * tracker mentions: a defect the registry holds that no one has been asked to
 * fix. Decision and rendering logic only; the network calls are in
 * `scripts/ci/triage-lint.ts`.
 */

/** Exactly one per issue. `performance` and `documentation` are topic labels, not types. */
export const TYPE_LABELS = ['bug', 'enhancement', 'tech-debt', 'chore', 'design'] as const
export const READINESS_LABELS = ['ready', 'needs-repro', 'needs-design'] as const
export const CONTRACT_LABELS = ['contract:silent', 'contract:loud', 'contract:reference'] as const
export const TRACKER_LABEL = 'tracker'
/** Issues that are another workflow's output, not backlog items. */
const EXEMPT_LABELS = ['nightly-sweep']

export interface LintIssue {
  number: number
  title: string
  labels: readonly string[]
}

export interface Finding {
  number: number
  title: string
  problem: string
}

const has = (labels: readonly string[], wanted: readonly string[]) => labels.filter((l) => wanted.includes(l))

export function lintIssues(issues: readonly LintIssue[]): Finding[] {
  const findings: Finding[] = []
  for (const issue of issues) {
    const { labels } = issue
    if (has(labels, EXEMPT_LABELS).length > 0) continue
    const report = (problem: string) => findings.push({ number: issue.number, title: issue.title, problem })

    const types = has(labels, TYPE_LABELS)
    if (types.length === 0) report(`no type label (${TYPE_LABELS.join(' | ')})`)
    else if (types.length > 1) report(`more than one type label (${types.join(', ')})`)

    const readiness = has(labels, READINESS_LABELS)
    const blocked = labels.includes('blocked')
    if (readiness.length > 1) report(`more than one readiness label (${readiness.join(', ')})`)
    else if (readiness.length === 0 && !blocked) report(`no readiness label (${READINESS_LABELS.join(' | ')} | blocked)`)

    if (labels.includes('bug') && has(labels, CONTRACT_LABELS).length === 0) {
      report(`a bug without a contract label (${CONTRACT_LABELS.join(' | ')})`)
    }
    if (labels.includes(TRACKER_LABEL) && !(readiness.length === 1 && readiness[0] !== 'needs-repro')) {
      report('a tracker must be exactly one of `needs-design` or `ready`')
    }
  }
  return findings
}

/** The `silent` registry entries whose id no tracker text mentions. */
export function uncoveredSilentEntries(
  entries: readonly { id: string; kind: string }[],
  trackerTexts: readonly string[],
): string[] {
  const text = trackerTexts.join('\n')
  return entries
    .filter((entry) => entry.kind === 'silent' && !text.includes(entry.id))
    .map((entry) => entry.id)
    .sort()
}

/** Reads `kind` out of a registry entry's source (the entry files are not imported: no install needed). */
export function entryKind(source: string): string | undefined {
  return /\bkind:\s*'([a-z-]+)'/.exec(source)?.[1]
}

/** `listLimit` truncates the registry list (for a short step summary); the default prints all of it. */
export function render(findings: readonly Finding[], uncovered: readonly string[], listLimit = Number.POSITIVE_INFINITY): string {
  const lines: string[] = []
  lines.push(findings.length === 0 ? '### Label contract: clean' : `### Label contract: ${findings.length} finding(s)`)
  for (const f of findings) lines.push(`- #${f.number} ${f.title}: ${f.problem}`)
  lines.push('')
  lines.push(`### Registry: ${uncovered.length} \`silent\` entr${uncovered.length === 1 ? 'y' : 'ies'} no tracker mentions (informational)`)
  for (const id of uncovered.slice(0, listLimit)) lines.push(`- \`${id}\``)
  if (uncovered.length > listLimit) lines.push(`- … and ${uncovered.length - listLimit} more`)
  return lines.join('\n')
}
