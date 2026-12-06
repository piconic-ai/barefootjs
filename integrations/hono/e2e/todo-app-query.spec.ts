/**
 * TodoApp E2E tests for the createQuery / createMutation version
 * (`/todos-query`): the shared TodoMVC suite, run against QueryTodoApp.
 */

import { todoAppTests } from '../../shared/e2e/todo-app.spec'
import { E2E_BASE } from './server'

todoAppTests(E2E_BASE, '/todos-query')
