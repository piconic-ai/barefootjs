/**
 * ReactiveProps E2E tests for Hono example
 *
 * Uses shared test suite from integrations/shared/e2e
 */

import { reactivePropsTests } from '../../shared/e2e/reactive-props.spec'
import { E2E_BASE } from './server'

reactivePropsTests(E2E_BASE)
