import { Root } from "mdast"
import { toString } from "mdast-util-to-string"
import { QuartzTransformerPlugin } from "../types"

// 파일 이름에 쓸 수 없는 "?", ":" 같은 기호 차이는 같은 제목으로 본다
const normalize = (s: string) =>
  s
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "")

/** 본문 맨 앞 h1이 글 제목과 같으면 뺀다. FrontMatter 뒤, TableOfContents 앞에 둔다. */
export const DedupeTitle: QuartzTransformerPlugin = () => ({
  name: "DedupeTitle",
  markdownPlugins() {
    return [
      () => (tree: Root, file) => {
        const i = tree.children.findIndex((n) => n.type !== "yaml")
        const node = tree.children[i]
        const title = normalize(file.data.frontmatter?.title ?? "")
        if (
          node?.type === "heading" &&
          node.depth === 1 &&
          title &&
          normalize(toString(node)) === title
        ) {
          tree.children.splice(i, 1)
        }
      },
    ]
  },
})
