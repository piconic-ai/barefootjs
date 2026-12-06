/**
 * TodoApp E2E tests for Hono example
 *
 * Uses shared test suite from integrations/shared/e2e
 */

import { todoAppTests } from '../../shared/e2e/todo-app.spec'
import { E2E_BASE } from './server'

todoAppTests(E2E_BASE)
