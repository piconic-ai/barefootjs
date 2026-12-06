import { blogSsrTests } from '../../shared/e2e/blog-ssr.spec'
import { E2E_BASE } from './server'

blogSsrTests(`${E2E_BASE}/blog`)
