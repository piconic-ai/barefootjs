// One compact view of a PR: head, mergeability, CI by state, the latest
// Pullfrog review and its inline findings.
//
//   bun scripts/agent/pr-status.ts <PR number | URL>
import { clip, ghJson, ghList, parsePr } from './gh'

const REVIEWER = 'pullfrog[bot]'

export function bucket(check: { status: string; conclusion: string | null }): string {
  if (check.status !== 'completed') return 'pending'
  if (check.conclusion === 'success') return 'pass'
  if (check.conclusion === 'skipped' || check.conclusion === 'neutral') return 'skip'
  if (check.conclusion === 'cancelled') return 'cancel'
  return 'fail'
}

/** Drop HTML comments (noise in a terminal, not a sanitizer). */
function stripComments(text: string): string {
  const [first, ...rest] = text.split('<!--')
  return first + rest.map((part) => (part.includes('-->') ? part.slice(part.indexOf('-->') + 3) : '')).join('')
}

/** The lines of a review body that carry its verdict or findings. */
export function findingLines(body: string): string[] {
  const lines = stripComments(body)
    .replace(/<picture>[\s\S]*?<\/picture>/g, '')
    .replace(/<sup>[\s\S]*/, '')
    .split('\n')
    .filter((l) => /\S/.test(l))
  const kept = lines.filter((l) => /^\s*>|^#{2,4} |\bP[0-3]\b/.test(l))
  return (kept.length ? kept : lines.slice(0, 3)).map((l) => clip(l.replace(/\s+/g, ' '), 300))
}

async function main(target: string) {
  const [repo, n] = await parsePr(target)
  const pr = await ghJson(`repos/${repo}/pulls/${n}`)
  const head: string = pr.head.sha
  const state = pr.merged ? 'merged' : pr.state
  console.log(`#${pr.number} ${pr.title}`)
  console.log(
    `  ${state}${pr.draft ? ' (draft)' : ''}  ${pr.head.ref} -> ${pr.base.ref}  head ${head}` +
      `  mergeable=${pr.mergeable} ${pr.mergeable_state}`,
  )

  const runs = await ghList(`repos/${repo}/commits/${head}/check-runs?filter=latest`, 'check_runs')
  const statuses = (await ghJson(`repos/${repo}/commits/${head}/status`)).statuses
  const checks = [
    ...runs.map((c: any) => ({ name: c.name, bucket: bucket(c) })),
    ...statuses.map((s: any) => ({
      name: s.context,
      bucket: s.state === 'success' ? 'pass' : s.state === 'pending' ? 'pending' : 'fail',
    })),
  ]
  const by = Object.groupBy(checks, (c) => c.bucket)
  const counts = Object.entries(by).map(([k, v]) => `${k}=${v!.length}`)
  console.log(`  CI: ${counts.join(' ') || 'no checks'}`)
  for (const b of ['fail', 'pending', 'cancel']) {
    for (const c of by[b] ?? []) console.log(`    ${b}: ${c.name}`)
  }

  const reviews = await ghList(`repos/${repo}/pulls/${n}/reviews`)
  const review = reviews.filter((r: any) => r.user.login === REVIEWER).at(-1)
  if (review) {
    const on = review.commit_id === head ? 'on head' : `NOT on head (${review.commit_id.slice(0, 8)})`
    console.log(`  Review by ${REVIEWER}: ${on}`)
    for (const l of findingLines(review.body)) console.log(`    ${l}`)
  } else {
    console.log(`  Review by ${REVIEWER}: none`)
  }

  const comments = await ghList(`repos/${repo}/pulls/${n}/comments`)
  const replied = new Set(
    comments.filter((c: any) => c.in_reply_to_id && c.user.login !== REVIEWER).map((c: any) => c.in_reply_to_id),
  )
  const inline = comments.filter((c: any) => c.user.login === REVIEWER && !c.in_reply_to_id)
  if (inline.length) {
    const open = inline.filter((c: any) => !replied.has(c.id)).length
    console.log(`  Inline by ${REVIEWER}: ${inline.length} (${open} without reply)`)
    for (const c of inline) {
      const first = (c.body.split('\n').find((l: string) => /\S/.test(l)) ?? '').replace(/\s+/g, ' ')
      console.log(
        `    ${replied.has(c.id) ? 'replied' : 'OPEN   '} ${c.path}:${c.line ?? c.original_line ?? '?'} ` +
          `(comment ${c.id}) ${clip(first, 200)}`,
      )
    }
  }
}

if (import.meta.main) {
  const target = process.argv[2]
  if (!target) throw new Error('usage: bun scripts/agent/pr-status.ts <PR number | URL>')
  await main(target)
}
