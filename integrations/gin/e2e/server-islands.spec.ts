/**
 * Server component + client islands E2E tests for the Gin example
 *
 * Uses shared test suite from integrations/shared/e2e
 */

import { serverIslandsTests } from '../../shared/e2e/server-islands.spec'

serverIslandsTests('http://localhost:8081/integrations/gin')
