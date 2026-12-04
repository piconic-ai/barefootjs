/**
 * Islands-in-a-host-template E2E tests for the Flask example
 *
 * Uses shared test suite from integrations/shared/e2e
 */

import { islandsTests } from '../../shared/e2e/islands.spec'

islandsTests('http://localhost:3008/integrations/flask')
