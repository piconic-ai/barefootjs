/**
 * Splits the render-bound conformance suites across CI jobs.
 *
 * `BF_CONFORMANCE_SHARD="<index>/<total>"` (1-based) makes the suites that
 * render every fixture through a real backend (JSX, claim-plan, data-point,
 * hydration payload) take every `<total>`-th fixture of the corpus, so the
 * jobs `1/n` .. `n/n` cover it exactly once. All four suites split by the same
 * corpus position, so the renders they share stay in one process and the
 * render memo still hits. Unset (local runs) means the whole corpus.
 */
import { jsxFixtures } from '../fixtures'

export interface ConformanceShard {
  index: number
  total: number
}

/** A malformed value throws: falling back would run a different set silently. */
export function parseConformanceShard(value: string | undefined): ConformanceShard {
  if (value === undefined || value === '') return { index: 1, total: 1 }
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(value)
  const index = Number(match?.[1])
  const total = Number(match?.[2])
  if (!match || index > total) {
    throw new Error(`BF_CONFORMANCE_SHARD must be "<index>/<total>" with 1 <= index <= total, got "${value}"`)
  }
  return { index, total }
}

export function takeShard<T>(items: readonly T[], { index, total }: ConformanceShard): T[] {
  return items.filter((_, i) => i % total === index - 1)
}

/** The fixtures this process renders. */
export const shardFixtures = takeShard(jsxFixtures, parseConformanceShard(process.env.BF_CONFORMANCE_SHARD))
