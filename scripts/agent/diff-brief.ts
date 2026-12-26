// Summarize a git diff per file (+/- lines and the enclosing declarations)
// without printing the hunks. Machine-written files are collapsed to one line.
//
//   bun scripts/agent/diff-brief.ts [git diff args...]
//   bun scripts/agent/diff-brief.ts origin/main...HEAD
//
// Then read only what matters: git diff <same args> -- <file>
import { $ } from 'bun'
import { clip } from './gh'

const MAX_HUNKS = 8

export const isGenerated = (path: string) =>
  /(^|\/)__snapshots__\/|\.lock(\.json)?$|(^|\/)package-lock\.json$|(^|\/)go\.sum$/.test(path)

/** Hunk headers per file, from `git diff -U0`. */
export function hunksByFile(diff: string): Map<string, string[]> {
  const files = new Map<string, string[]>()
  let hunks: string[] | undefined
  let old = ''
  // Content lines can look like file headers, so headers count only before a file's first hunk.
  let inHeader = false
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) inHeader = true
    else if (inHeader && line.startsWith('--- ')) old = line.slice(4).replace(/^a\//, '')
    else if (inHeader && line.startsWith('+++ ')) {
      const path = line.slice(4).replace(/^b\//, '')
      hunks = []
      files.set(path === '/dev/null' ? old : path, hunks)
    } else {
      const m = line.match(/^@@ -\S+ \+(\d+)(?:,\d+)? @@ ?(.*)$/)
      if (!m) continue
      inHeader = false
      hunks?.push(m[2] ? `L${m[1]} ${clip(m[2].replace(/\s+/g, ' '), 80)}` : `L${m[1]}`)
    }
  }
  return files
}

async function main(args: string[]) {
  const git = (...extra: string[]) =>
    $`git -c core.quotePath=false diff --no-color --no-ext-diff --no-renames ${extra} ${args}`.text()
  const hunks = hunksByFile(await git('-U0'))
  const generated: string[] = []
  let files = 0
  let added = 0
  let removed = 0
  for (const row of (await git('--numstat')).split('\n').filter(Boolean)) {
    const [add, del, path] = row.split('\t') as [string, string, string]
    files++
    added += Number(add) || 0
    removed += Number(del) || 0
    if (isGenerated(path)) {
      generated.push(path)
      continue
    }
    console.log(`${path} (${add === '-' ? 'binary' : `+${add} -${del}`})`)
    const list = hunks.get(path) ?? []
    for (const h of list.slice(0, MAX_HUNKS)) console.log(`    ${h}`)
    if (list.length > MAX_HUNKS) console.log(`    ... ${list.length - MAX_HUNKS} more hunks`)
  }
  if (generated.length) {
    console.log(`${generated.length} generated files, e.g. ${generated.slice(0, 3).join(', ')}`)
  }
  console.log(`${files} files, +${added} -${removed}`)
}

if (import.meta.main) await main(process.argv.slice(2))
