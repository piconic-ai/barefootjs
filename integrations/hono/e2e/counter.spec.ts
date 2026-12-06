/**
 * Counter E2E tests for Hono example
 *
 * Uses shared test suite from integrations/shared/e2e
 */

import { counterTests } from '../../shared/e2e/counter.spec'
import { E2E_BASE } from './server'

counterTests(E2E_BASE)
