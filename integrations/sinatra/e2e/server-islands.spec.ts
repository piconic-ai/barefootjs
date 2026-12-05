/**
 * Server component + client islands E2E tests for the Sinatra example
 *
 * Uses shared test suite from integrations/shared/e2e
 */

import { serverIslandsTests } from '../../shared/e2e/server-islands.spec'

serverIslandsTests('http://localhost:3010/integrations/sinatra')
