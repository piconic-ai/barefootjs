// Shared by the agent tools: `gh api` (REST only, so the tools also work where
// GraphQL is refused, as in Claude Code cloud sessions).
import { $ } from 'bun'

export async function ghText(path: string): Promise<string> {
  return $`gh api ${path}`.quiet().text()
}

/**
 * A job log. Newer `gh` refuses a response with terminal escapes unless told to
 * allow them, and older `gh` does not know the flag. The caller strips them.
 */
export async function ghLog(path: string): Promise<string> {
  const res = await $`gh api --allow-escape-sequences ${path}`.quiet().nothrow()
  if (res.exitCode === 0) return res.text()
  if (res.stderr.toString().includes('unknown flag')) return ghText(path)
  throw new Error(`gh api ${path}: ${res.stderr.toString().trim()}`)
}

export async function ghJson<T = any>(path: string): Promise<T> {
  return JSON.parse(await ghText(path)) as T
}

/** Every item of a list endpoint. `key` names the array in a wrapped response. */
export async function ghList<T = any>(path: string, key?: string): Promise<T[]> {
  const all: T[] = []
  const sep = path.includes('?') ? '&' : '?'
  for (let page = 1; ; page++) {
    const res: any = await ghJson(`${path}${sep}per_page=100&page=${page}`)
    const items: T[] = key ? res[key] : res
    all.push(...items)
    if (items.length < 100) return all
  }
}

export const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)}...` : s)

/** `[repo, number]` from a PR number or URL. */
export async function parsePr(target: string, repo?: string): Promise<[string, string]> {
  const url = target.match(/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/)
  if (url) return [url[1]!, url[2]!]
  if (!repo) {
    const remote = (await $`git remote get-url origin`.quiet().text()).trim()
    repo = remote.replace(/\.git$/, '').split(/[/:]/).slice(-2).join('/')
  }
  return [repo, target]
}
