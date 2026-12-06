/**
 * Server component + client islands E2E tests for Hono example
 *
 * Uses shared test suite from integrations/shared/e2e
 */

import { serverIslandsTests } from '../../shared/e2e/server-islands.spec'
import { E2E_BASE } from './server'

serverIslandsTests(E2E_BASE)
