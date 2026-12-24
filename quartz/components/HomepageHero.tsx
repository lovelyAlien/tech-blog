import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { FullSlug, resolveRelative } from "../util/path"
import { byDateAndAlphabetical } from "./PageList"
import { Date, getDate } from "./Date"
import { QuartzPluginData } from "../plugins/vfile"
import style from "./styles/homepageHero.scss"

const FEATURED_TOPICS = 6
const NOTES_PER_TOPIC = 3
const RECENT_LIMIT = 10
const NEW_BADGE_DAYS = 7

type Topic = { name: string; slug: FullSlug; posts: QuartzPluginData[] }

function isPublished(f: QuartzPluginData): boolean {
  return f.frontmatter?.draft !== true && !!f.frontmatter?.title && f.slug !== "index"
}

function isNew(cfg: QuartzComponentProps["cfg"], page: QuartzPluginData): boolean {
  if (!page.dates) return false
  const date = getDate(cfg, page)
  if (!date) return false
  const diffDays = (globalThis.Date.now() - date.getTime()) / (1000 * 60 * 60 * 24)
  return diffDays <= NEW_BADGE_DAYS
}

// 최상위 폴더 = 주제. 폴더에 속하지 않은 글은 주제에서 빠진다.
function groupByTopic(posts: QuartzPluginData[]): Topic[] {
  const topics = new Map<string, Topic>()
  for (const post of posts) {
    const [folderSlug, ...rest] = post.slug!.split("/")
    if (rest.length === 0) continue
    const topic = topics.get(folderSlug) ?? {
      name: post.relativePath!.split("/")[0],
      slug: `${folderSlug}/index` as FullSlug,
      posts: [],
    }
    topic.posts.push(post)
    topics.set(folderSlug, topic)
  }
  return [...topics.values()].sort((a, b) => b.posts.length - a.posts.length)
}

export default (() => {
  const HomepageHero: QuartzComponent = ({ allFiles, fileData, cfg }: QuartzComponentProps) => {
    const posts = allFiles.filter(isPublished).sort(byDateAndAlphabetical(cfg))
    const topics = groupByTopic(posts)
    const href = (slug: FullSlug) => resolveRelative(fileData.slug!, slug)

    return (
      <div class="homepage-hero">
        <section>
          <h1 class="home-title">주제별 노트</h1>
          <div class="topic-grid">
            {topics.slice(0, FEATURED_TOPICS).map((topic) => (
              <section class="topic">
                <h2 class="topic-title">
                  <a href={href(topic.slug)}>{topic.name}</a>
                  <span class="topic-count">{topic.posts.length}</span>
                </h2>
                <ul>
                  {topic.posts.slice(0, NOTES_PER_TOPIC).map((page) => (
                    <li>
                      <a href={href(page.slug!)}>{page.frontmatter!.title}</a>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <ul class="topic-more">
            {topics.slice(FEATURED_TOPICS).map((topic) => (
              <li>
                <a href={href(topic.slug)}>
                  {topic.name} <span class="topic-count">{topic.posts.length}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2 class="section-title">최근 게시글</h2>
          <ul class="recent-list">
            {posts.slice(0, RECENT_LIMIT).map((page) => (
              <li>
                <a href={href(page.slug!)}>
                  <span class="recent-date">
                    {page.dates && <Date date={getDate(cfg, page)!} locale={cfg.locale} />}
                  </span>
                  <span class="recent-title">
                    {page.frontmatter!.title}
                    {isNew(cfg, page) && <span class="new-badge">NEW</span>}
                  </span>
                  {page.slug!.includes("/") && (
                    <span class="recent-topic">{page.relativePath!.split("/")[0]}</span>
                  )}
                </a>
              </li>
            ))}
          </ul>
        </section>
      </div>
    )
  }

  HomepageHero.css = style
  return HomepageHero
}) satisfies QuartzComponentConstructor
