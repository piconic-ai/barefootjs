/**
 * Portal E2E tests for Hono example
 *
 * Uses shared test suite from integrations/shared/e2e
 */

import { portalTests } from '../../shared/e2e/portal.spec'
import { E2E_BASE } from './server'

portalTests(E2E_BASE)
