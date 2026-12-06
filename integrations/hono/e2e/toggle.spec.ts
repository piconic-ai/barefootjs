/**
 * Toggle E2E tests for Hono example
 *
 * Uses shared test suite from integrations/shared/e2e
 */

import { toggleTests } from '../../shared/e2e/toggle.spec'
import { E2E_BASE } from './server'

toggleTests(E2E_BASE)
