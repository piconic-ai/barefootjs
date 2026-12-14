'use client'

import { createMemo, createSearchParams, queryHref } from '@barefootjs/client'
import { PostListItem } from './PostListItem'

interface Item {
  slug: string
  title: string
  date: string
  tags: string[]
  /**
   * Pre-rendered meta line (`<date> · #tag #tag`), supplied by the caller. It
   * is NOT built here from `p.tags` because a value-producing `.map().join()`
   * in the island template can't be lowered for SSR on the template-string
   * adapters (Go / Perl) — see `ListItem.meta` in `posts.ts`.
   */
  meta: string
}

type SortKey = 'date' | 'title' | 'tag'
const SORT_KEYS: readonly SortKey[] = ['date', 'title', 'tag']
const asSortKey = (raw: string | null): SortKey =>
  SORT_KEYS.includes(raw as SortKey) ? (raw as SortKey) : 'date'

interface PostListProps {
  items: Item[]
  tags: string[]
  /**
   * Path the blog is mounted at (e.g. `/integrations/hono/blog`), so links work
   * under any adapter's base path. Defaults to `''` (mounted at the root).
   */
  base?: string
}

/**
 * The sort/filter view renders on the client because template adapters
 * cannot evaluate its query validation and sorting memos. The view updates
 * in place as `searchParams()` changes.
 */
export function PostList(props: PostListProps) {
  const [searchParams] = createSearchParams()
  const params = createMemo(() => {
    const sp = searchParams()
    // Validate the query value against the known keys so an invalid `?sort=foo`
    // falls back to `date` instead of flowing into UI state / generated hrefs.
    return { sort: asSortKey(sp.get('sort')), tag: sp.get('tag') ?? '' }
  })

  const visible = createMemo(() => {
    const { sort, tag } = params()
    const list = props.items.filter((p) => !tag || p.tags.includes(tag))
    const sorted = [...list]
    if (sort === 'title') sorted.sort((a, b) => a.title.localeCompare(b.title))
    else if (sort === 'tag')
      sorted.sort(
        (a, b) => (a.tags[0] ?? '').localeCompare(b.tags[0] ?? '') || b.date.localeCompare(a.date),
      )
    else sorted.sort((a, b) => b.date.localeCompare(a.date))
    return sorted
  })

  // Normalize a trailing slash so a caller passing `/blog/` can't produce
  // `//posts/...`. `root` is the index path (`/` when mounted at the site root),
  // so query-only links stay absolute (`/?sort=...`) rather than relative.
  // Spelled with `endsWith`/`slice` rather than a regex `.replace`: the
  // template adapters read these consts as their initializers (#3494), and
  // only the string-pattern form of `.replace` lowers there.
  const mount = props.base ?? ''
  const base = mount.endsWith('/') ? mount.slice(0, -1) : mount
  const root = base || '/'

  return (
    <div className="content">
      <h1 className="page-title">Latest posts</h1>
      <p className="lede">
        Sort / filter below — the list updates reactively from <code>searchParams()</code>,{' '}
        <b>with no region swap</b>. Pin a post (☆) and re-sort: its state survives.
      </p>
      <div className="controls">
        <span className="ctl-label">sort:</span>
        <a className={/* @client */ params().sort === 'date' ? 'sort on' : 'sort'} href={/* @client */ queryHref(root, { tag: params().tag })}>date</a>
        <a className={/* @client */ params().sort === 'title' ? 'sort on' : 'sort'} href={/* @client */ queryHref(root, { sort: 'title', tag: params().tag })}>title</a>
        <a className={/* @client */ params().sort === 'tag' ? 'sort on' : 'sort'} href={/* @client */ queryHref(root, { sort: 'tag', tag: params().tag })}>tag</a>
      </div>
      <div className="tags">
        <span className="ctl-label">tag:</span>
        <a className={/* @client */ params().tag === '' ? 'tag on' : 'tag'} href={/* @client */ queryHref(root, { sort: params().sort !== 'date' ? params().sort : undefined })}>all</a>
        {props.tags.map((t) => (
          <a key={t} className={/* @client */ params().tag === t ? 'tag on' : 'tag'} href={/* @client */ queryHref(root, { sort: params().sort !== 'date' ? params().sort : undefined, tag: t })}>#{t}</a>
        ))}
      </div>
      <div className="status">
        {/* @client */ visible().length} / {/* @client */ props.items.length} shown · sort: {/* @client */ params().sort}
        {/* @client */ params().tag ? ` · #${params().tag}` : ''}
      </div>
      <ol className="sortable-list">
        {/* @client */ visible().map((p) => (
          <PostListItem
            key={p.slug}
            href={`${base}/posts/${p.slug}`}
            title={p.title}
            date={p.date}
            meta={p.meta}
          />
        ))}
      </ol>
    </div>
  )
}
