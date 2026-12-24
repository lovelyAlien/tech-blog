import test, { describe } from "node:test"
import assert from "node:assert"
import { unified, Plugin } from "unified"
import { Root } from "mdast"
import { VFile } from "vfile"
import remarkParse from "remark-parse"
import remarkGfm from "remark-gfm"
import remarkRehype from "remark-rehype"
import { toHtml } from "hast-util-to-html"
import { toString } from "mdast-util-to-string"
import { remarkKoreanEmphasis } from "./koreanEmphasis"
import { DedupeTitle } from "./dedupeTitle"

const html = (md: string) => {
  const p = unified().use(remarkParse).use(remarkKoreanEmphasis).use(remarkGfm).use(remarkRehype)
  return toHtml(p.runSync(p.parse(md)))
}

describe("KoreanEmphasis", () => {
  const cases: [string, string][] = [
    ["는 **수집기(exporter)**입니다", "는 <strong>수집기(exporter)</strong>입니다"],
    ["은**(중요)** 말", "은<strong>(중요)</strong> 말"],
    [
      "**`a`**는 **b()**와 **c**",
      "<strong><code>a</code></strong>는 <strong>b()</strong>와 <strong>c</strong>",
    ],
    ["*강조(em)*는", "<em>강조(em)</em>는"],
    ["**가**나 **다**라", "<strong>가</strong>나 <strong>다</strong>라"],
    ["2 ** 3 그리고 a ** 나", "2 ** 3 그리고 a ** 나"],
    ["**foo(bar)**baz", "**foo(bar)**baz"],
  ]
  for (const [md, want] of cases) test(md, () => assert.strictEqual(html(md), `<p>${want}</p>`))
})

describe("DedupeTitle", () => {
  const run = (md: string, title: string) => {
    const [plugin] = DedupeTitle().markdownPlugins!({} as never) as Plugin<[], Root>[]
    const p = unified().use(remarkParse).use(plugin)
    const file = new VFile(md)
    file.data.frontmatter = { title }
    return p.runSync(p.parse(md), file).children.map((n) => toString(n))
  }
  test("같은 제목은 뺀다", () =>
    assert.deepStrictEqual(run("# 왜 쓰나?\n\n본문", "왜 쓰나"), ["본문"]))
  test("다른 제목은 둔다", () =>
    assert.deepStrictEqual(run("# Two Sum: 짝 찾기\n\n본문", "Two Sum"), [
      "Two Sum: 짝 찾기",
      "본문",
    ]))
  test("맨 앞이 아니거나 h2면 둔다", () => {
    assert.deepStrictEqual(run("본문\n\n# 제목", "제목"), ["본문", "제목"])
    assert.deepStrictEqual(run("## 제목", "제목"), ["제목"])
  })
})
