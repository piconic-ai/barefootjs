/**
 * TodoAppSSR E2E tests for Hono example
 *
 * Tests TodoApp without @client markers
 */

import { todoAppTests } from '../../shared/e2e/todo-app.spec'
import { E2E_BASE } from './server'

todoAppTests(E2E_BASE, '/todos-ssr')
