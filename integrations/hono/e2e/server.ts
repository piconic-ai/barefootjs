/**
 * The server the Hono e2e suite runs against: its own port, so a developer's
 * `bun run dev` on 3001 is never reused for it, started with the bindings
 * the suite needs (`BF_E2E_GATES`, server.tsx). playwright.config.ts and
 * every spec read their URLs from here.
 */
export const E2E_PORT = 3101
export const E2E_ORIGIN = `http://localhost:${E2E_PORT}`
export const E2E_BASE = `${E2E_ORIGIN}/integrations/hono`
