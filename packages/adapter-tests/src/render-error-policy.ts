/** Strict verification must not turn an unavailable backend into a passing test. */
export function canSkipRenderError(
  error: unknown,
  fixtureId: string,
  handler: ((error: Error, fixtureId: string) => boolean) | undefined,
): boolean {
  if (process.env.BF_REQUIRE_RENDER === '1') return false
  return error instanceof Error && (handler?.(error, fixtureId) ?? false)
}

/** An unavailable renderer follows the normal skip policy even for a declared divergence. */
export function acceptWitnessRenderError(
  error: unknown,
  fixtureId: string,
  handler: Parameters<typeof canSkipRenderError>[2],
  name: string,
): boolean {
  const unavailable = error instanceof Error && handler?.(error, fixtureId)
  if (unavailable) return canSkipRenderError(error, fixtureId, () => true)
  const message = error instanceof Error ? error.message : String(error)
  const firstLine = message.split(/[\r\n]/, 1)[0].slice(0, 160)
  console.warn(`[${name}] ${fixtureId}: declared divergence confirmed by a render error: ${firstLine}`)
  return true
}
