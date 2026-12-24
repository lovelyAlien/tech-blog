import { QuartzConfig } from "./quartz/cfg"
import * as Plugin from "./quartz/plugins"

/**
 * Quartz 4 Configuration
 *
 * See https://quartz.jzhao.xyz/configuration for more information.
 */
const config: QuartzConfig = {
  configuration: {
    pageTitle: "천개발자 기술블로그",
    pageTitleSuffix: "",
    enableSPA: true,
    enablePopovers: true,
    analytics: {
      provider: "goatcounter",
      websiteId: "lovelyalien",
    },
    locale: "ko-KR",
    baseUrl: "lovelyalien.github.io/tech-blog",
    ignorePatterns: ["private", "templates", ".obsidian"],
    defaultDateType: "modified",
    theme: {
      fontOrigin: "googleFonts",
      cdnCaching: true,
      typography: {
        header: { name: "IBM Plex Sans KR", weights: [400, 600, 700] },
        body: { name: "IBM Plex Sans KR", weights: [400, 600, 700], includeItalic: false },
        code: "JetBrains Mono",
      },
      // Obsidian 쪽 같은 색: .obsidian/snippets/tech-blog.css
      colors: {
        lightMode: {
          light: "#ffffff",
          lightgray: "#dfe5e2",
          gray: "#5d6b65",
          darkgray: "#33403b",
          dark: "#14201c",
          secondary: "#0b7261",
          tertiary: "#095a4d",
          highlight: "#f6f8f7",
          textHighlight: "#ffe58a99",
        },
        darkMode: {
          light: "#101413",
          lightgray: "#29322f",
          gray: "#92a09a",
          darkgray: "#c9d3ce",
          dark: "#eef4f1",
          secondary: "#5fd6bc",
          tertiary: "#8be6d2",
          highlight: "#181e1c",
          textHighlight: "#8a6d0088",
        },
      },
    },
  },
  plugins: {
    transformers: [
      Plugin.FrontMatter(),
      Plugin.DedupeTitle(),
      Plugin.KoreanEmphasis(),
      Plugin.CreatedModifiedDate({
        priority: ["frontmatter", "git", "filesystem"],
      }),
      Plugin.SyntaxHighlighting({
        theme: {
          light: "github-light",
          dark: "github-dark",
        },
        keepBackground: false,
      }),
      Plugin.ObsidianFlavoredMarkdown({ enableInHtmlEmbed: false }),
      Plugin.GitHubFlavoredMarkdown(),
      Plugin.HardLineBreaks(),
      Plugin.TableOfContents(),
      Plugin.CrawlLinks({ markdownLinkResolution: "shortest" }),
      Plugin.Description(),
      Plugin.Latex({ renderEngine: "katex" }),
    ],
    filters: [Plugin.RemoveDrafts()],
    emitters: [
      Plugin.AliasRedirects(),
      Plugin.ComponentResources(),
      Plugin.ContentPage(),
      Plugin.FolderPage(),
      Plugin.TagPage(),
      Plugin.ContentIndex({
        enableSiteMap: true,
        enableRSS: true,
      }),
      Plugin.Assets(),
      Plugin.Static(),
      Plugin.Favicon(),
      Plugin.NotFoundPage(),
      Plugin.Robots(),
      // Comment out CustomOgImages to speed up build time
      Plugin.CustomOgImages(),
    ],
  },
}

export default config
