// Print only the failing part of GitHub Actions job logs.
//
//   bun scripts/agent/ci-failures.ts <PR number | PR URL | job URL> [--max N]
//
// --max caps the lines per failed job (default 60). The full log of one job:
// gh api repos/<owner>/<repo>/actions/jobs/<id>/logs
import { clip, ghJson, ghList, ghLog, parsePr } from './gh'
import { bucket } from './pr-status'

/** The lines of a job log that explain the failure, whatever runner wrote it. */
export function failureLines(log: string): string[] {
  const lines = log
    .split('\n')
    .map((l) => Bun.stripANSI(l).replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '').trimEnd())
  const keep = new Set<number>()
  const add = (from: number, to: number) => {
    for (let i = Math.max(0, from); i <= Math.min(lines.length - 1, to); i++) keep.add(i)
  }
  lines.forEach((line, i) => {
    if (/^\(fail\) |^✗ /.test(line)) {
      // bun prints the error above the `(fail)` line: walk back to the previous test.
      let from = i
      while (from > 0 && i - from < 20 && !/^\((pass|fail|skip|todo)\) |^✓ |^##\[|^\S+\.tsx?:$/.test(lines[from - 1]!)) from--
      add(from, i)
    } else if (/^\s*--- FAIL|^FAIL\b|^panic: |^not ok |^error(\[\w+\])?: |^(Failures|Errors):$|^Traceback /.test(line)) {
      add(i, i + 10)
    } else if (/##\[error\]|^\s*[1-9]\d* fail$|^Failed Tests:|test result: FAILED/.test(line)) {
      add(i, i)
    }
  })
  // An `##[error]` line or a failure count alone rarely says why: keep the tail too.
  if ([...keep].every((i) => /##\[error\]|^\s*\d+ fail$/.test(lines[i]!))) {
    const end = lines.findIndex((l) => l.includes('##[error]Process completed'))
    const last = end < 0 ? lines.length - 1 : end
    add(last - 30, last)
  }
  const out = [...keep].sort((a, b) => a - b).map((i) => lines[i]!)
  return out.filter((l) => l !== '').map((l) => clip(l, 300))
}

async function main(target: string, max: number) {
  let repo: string
  let jobs: { id: string; name: string }[]
  const job = target.match(/github\.com\/([^/]+\/[^/]+)\/.*\/job\/(\d+)/)
  if (job) {
    repo = job[1]!
    jobs = [{ id: job[2]!, name: 'job' }]
  } else {
    const [r, n] = await parsePr(target)
    repo = r
    const head = (await ghJson(`repos/${repo}/pulls/${n}`)).head.sha
    const runs = await ghList(`repos/${repo}/commits/${head}/check-runs?filter=latest`, 'check_runs')
    jobs = []
    const failed = runs.filter((c: any) => bucket(c) === 'fail')
    for (const c of failed) {
      const id = c.details_url?.match(/\/job\/(\d+)/)?.[1]
      if (id) jobs.push({ id, name: c.name })
      else console.log(`${c.name}: ${c.conclusion} (no job log: ${c.details_url})`)
    }
    if (!failed.length) console.log('No failed job.')
  }
  for (const { id, name } of jobs) {
    const out = failureLines(await ghLog(`repos/${repo}/actions/jobs/${id}/logs`))
    console.log(`== ${name} (job ${id})`)
    for (const l of out.slice(0, max)) console.log(l)
    if (out.length > max) console.log(`... ${out.length - max} more lines (--max ${out.length})`)
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const at = args.indexOf('--max')
  const max = at < 0 ? 60 : Number(args.splice(at, 2)[1])
  if (!args[0]) throw new Error('usage: bun scripts/agent/ci-failures.ts <PR | job URL> [--max N]')
  await main(args[0], max)
}
