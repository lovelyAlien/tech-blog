import { attention } from "micromark-core-commonmark"
import { Processor } from "unified"
import { QuartzTransformerPlugin } from "../types"

type Tokenize = typeof attention.tokenize
const isHangul = (code: number | null) => code !== null && code >= 0xac00 && code <= 0xd7a3
const isSpace = (code: number | null) => code === null || code < 0 || code === 32

// CommonMark는 `**용어(term)**입니다`처럼 기호 뒤 `**`에 글자가 붙으면 닫는 표시로 보지 않는다.
// 조사가 바로 붙는 한글에서만 여닫는 조건을 넓힌다.
const tokenize: Tokenize = function (effects, ok, nok) {
  const before = this.previous
  return attention.tokenize.call(
    this,
    effects,
    (after) => {
      const token = this.events[this.events.length - 1][1]
      if (isHangul(after) && !isSpace(before)) token._close = true
      if (isHangul(before) && !isSpace(after)) token._open = true
      return ok(after)
    },
    nok,
  )
}

export function remarkKoreanEmphasis(this: Processor) {
  const data = this.data()
  data.micromarkExtensions ??= []
  data.micromarkExtensions.push({ text: { 42: { ...attention, tokenize } } })
}

export const KoreanEmphasis: QuartzTransformerPlugin = () => ({
  name: "KoreanEmphasis",
  markdownPlugins: () => [remarkKoreanEmphasis],
})
