/**
 * Page components that wrap a shared layout, for the router e2e that pins the
 * scope-id contract (`e2e/blog-scope-ids.spec.ts`; spec/scope-ids.md
 * requirement 5):
 *
 *   const PostPage = () => <Layout><Post /></Layout>
 *   const HomePage = () => <Layout><List /></Layout>
 *
 * Neither page has a `"use client"` directive: like `ServerIslands`, they stay
 * on the server and only the client components they render reach the browser.
 */
import { PostArticle } from '../../shared/blog/PostArticle'
import { PostList } from '../../shared/blog/PostList'
import { NowPlaying } from '../../shared/blog/NowPlaying'
import { ContextLayout, LevelProbe } from './ContextLayout'

interface HomePageProps {
  items: { slug: string; title: string; date: string; tags: string[]; meta: string }[]
  tags: string[]
  base: string
}

export function HomePage(props: HomePageProps) {
  return (
    <ContextLayout>
      <LevelProbe />
      <PostList items={props.items} tags={props.tags} base={props.base} />
      <NowPlaying />
    </ContextLayout>
  )
}

interface PostPageProps {
  slug: string
  title: string
  date: string
  tags: string[]
  body: string[]
  position: number
  total: number
  base: string
  prevSlug?: string
  prevTitle?: string
  nextSlug?: string
  nextTitle?: string
}

export function PostPage(props: PostPageProps) {
  return (
    <ContextLayout>
      <LevelProbe />
      <PostArticle
        slug={props.slug}
        title={props.title}
        date={props.date}
        tags={props.tags}
        body={props.body}
        position={props.position}
        total={props.total}
        base={props.base}
        prevSlug={props.prevSlug}
        prevTitle={props.prevTitle}
        nextSlug={props.nextSlug}
        nextTitle={props.nextTitle}
      />
    </ContextLayout>
  )
}
