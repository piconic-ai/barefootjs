/**
 * AI Chat E2E tests for Hono example
 *
 * Uses shared test suite from integrations/shared/e2e
 */

import { aiChatTests } from '../../shared/e2e/ai-chat.spec'
import { E2E_BASE } from './server'

aiChatTests(E2E_BASE)
