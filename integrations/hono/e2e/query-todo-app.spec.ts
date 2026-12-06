/**
 * QueryTodoApp mode-A E2E tests for the Hono example (`/todos-query`).
 */

import { queryTodoAppTests } from '../../shared/e2e/query-todo-app.spec'
import { E2E_BASE } from './server'

queryTodoAppTests(E2E_BASE)
