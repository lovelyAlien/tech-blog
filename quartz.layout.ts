import { PageLayout, SharedLayout } from "./quartz/cfg"
import * as Component from "./quartz/components"

const isIndex = (props: any) => props.fileData.slug === "index"
const notIndex = (props: any) => props.fileData.slug !== "index"

// 폴더를 누르면 페이지 이동 없이 펼치고 접기만 한다
const explorer = Component.Explorer({ folderClickBehavior: "collapse" })

// components shared across all pages
export const sharedPageComponents: SharedLayout = {
  head: Component.Head(),
  header: [],
  afterBody: [],
  footer: Component.Footer({
    links: {
      GitHub: "https://github.com/lovelyAlien/tech-blog",
    },
  }),
}

// components for pages that display a single page (e.g. a single note)
export const defaultContentPageLayout: PageLayout = {
  beforeBody: [
    // 홈페이지 전용: 최근 글 + 전체 글 섹션
    Component.ConditionalRender({
      component: Component.HomepageHero(),
      condition: isIndex,
    }),
    // 일반 글 페이지 요소 (홈에서 숨김)
    Component.ConditionalRender({
      component: Component.Breadcrumbs({ spacerSymbol: "/", showCurrentPage: false }),
      condition: notIndex,
    }),
    Component.ConditionalRender({
      component: Component.ArticleTitle(),
      condition: notIndex,
    }),
    Component.ConditionalRender({
      component: Component.ContentMeta(),
      condition: notIndex,
    }),
    Component.ConditionalRender({
      component: Component.TagList(),
      condition: notIndex,
    }),
  ],
  left: [
    Component.PageTitle(),
    Component.MobileOnly(Component.Spacer()),
    Component.Flex({
      components: [
        {
          Component: Component.Search(),
          grow: true,
        },
        { Component: Component.Darkmode() },
        { Component: Component.ReaderMode() },
      ],
    }),
    explorer,
  ],
  right: [
    Component.ConditionalRender({
      component: Component.DesktopOnly(Component.TableOfContents()),
      condition: notIndex,
    }),
    Component.ConditionalRender({
      component: Component.Backlinks(),
      condition: notIndex,
    }),
    Component.ConditionalRender({
      // 휠 확대를 끄지 않으면 그래프 위에서 본문 스크롤이 멈춘다
      component: Component.Graph({ localGraph: { zoom: false } }),
      condition: notIndex,
    }),
  ],
}

// components for pages that display lists of pages  (e.g. tags or folders)
export const defaultListPageLayout: PageLayout = {
  beforeBody: [Component.Breadcrumbs({ spacerSymbol: "/", showCurrentPage: false }), Component.ArticleTitle(), Component.ContentMeta()],
  left: [
    Component.PageTitle(),
    Component.MobileOnly(Component.Spacer()),
    Component.Flex({
      components: [
        {
          Component: Component.Search(),
          grow: true,
        },
        { Component: Component.Darkmode() },
      ],
    }),
    explorer,
  ],
  right: [],
}
