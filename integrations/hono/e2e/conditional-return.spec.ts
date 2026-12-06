/**
 * ConditionalReturn E2E tests for Hono example
 *
 * Uses shared test suite from integrations/shared/e2e
 */

import { conditionalReturnTests } from '../../shared/e2e/conditional-return.spec'
import { E2E_BASE } from './server'

conditionalReturnTests(E2E_BASE)
