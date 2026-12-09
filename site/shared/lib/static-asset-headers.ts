/**
 * `_headers` rules shared by the sites' static assets (site/core and
 * site/ui both serve their client JS from Workers Assets).
 *
 * Workers Assets sends `Cache-Control: public, max-age=0, must-revalidate`
 * by default, so a page that loads 50 client chunks makes 50 revalidation
 * round trips on every visit, each answered with a 304. The chunks Vite
 * writes under `assets/` are named `[name]-[hash].js`: a changed file gets
 * a new URL, so a URL's content never changes and the browser can keep it
 * without asking.
 *
 * Only `assets/` qualifies. Files beside it under /static/components/ are not
 * hashed (site/core's barefoot.js keeps one URL across deploys), and neither
 * are /static/globals.css, uno.css or the icons; they keep the default and
 * revalidate to a 304.
 */
export const HASHED_ASSET_HEADERS = `/static/components/assets/*
  Cache-Control: public, max-age=31536000, immutable

`
