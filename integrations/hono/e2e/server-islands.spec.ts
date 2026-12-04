/**
 * Server component + client islands E2E tests for Hono example
 *
 * Uses shared test suite from integrations/shared/e2e
 */

import { serverIslandsTests } from '../../shared/e2e/server-islands.spec'

serverIslandsTests('http://localhost:3001/integrations/hono')
