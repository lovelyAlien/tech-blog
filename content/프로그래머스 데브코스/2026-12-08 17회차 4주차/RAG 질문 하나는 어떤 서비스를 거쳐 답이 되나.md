---
date: 2026-12-08
lastmod: 2026-12-08
tags:
  - 데브코스
draft: false
---
# RAG 질문 하나는 어떤 서비스를 거쳐 답이 되나

## 한 줄 요약

RAG는 새 기술이 아니라 **배선**이다. 질문 하나가 `concierge-service`(WebFlux)에서 시작해 `product-service`(하이브리드 검색)를 거쳐 다시 돌아오고, 그 결과를 프롬프트에 붙여 LLM에게 넘기면 끝난다. 답변 품질의 천장은 검색 품질이다.

## 전체 흐름

`POST /concierge/ask {"question": "결혼식 하객으로 입을 원피스 추천해줘"}` 한 건이 지나가는 길이다.

![[RAG 질문 하나는 어떤 서비스를 거쳐 답이 되나-20261208-152037.png]]

번호 순서대로 따라가면 다음과 같다.

| 번호 | 구간 | 하는 일 |
| --- | --- | --- |
| ①② | concierge-service | `ConciergeController`가 받고 `ConciergeService.ask()`가 R → A → G를 오케스트레이션한다 |
| ③ | concierge → product | `ProductSearchClient`가 `WebClient`로 `GET /products/search/hybrid?keyword=질문&size=5`를 호출한다 |
| ④ | product → Ollama | 질문을 `bge-m3`로 1,024차원 `queryVector`로 임베딩한다 |
| ⑤ | product → ES | `retriever=rrf`로 키워드 축과 벡터 축을 한 번에 검색한다 |
| ⑥ | product → concierge | 상위 5개를 `ApiResponse{success, data}`로 돌려준다 |
| ⑦⑧ | concierge-service | 후보 5개를 `[상품 목록] + [고객 질문]`으로 조립(A)해 `ChatClient`에 넘긴다 |
| ⑨ | concierge → Ollama | `exaone3.5:2.4b`가 시스템 프롬프트 제약 안에서 답변을 생성한다(G) |
| ⑩⑪ | concierge-service | 답변이 완성되면 `Mono<ConciergeAnswer>`로 `{question, answer}`가 나간다 |

그림에서 짚을 것은 두 가지다.

- **임베딩은 product-service만 부른다.** concierge에는 임베딩 모델도 ES 클라이언트도 없다. 색인과 검색이 같은 `bge-m3`를 써야 한다는 규칙을 concierge가 깨뜨릴 방법이 없다.
- **product-service는 한 글자도 바뀌지 않았다.** 어제 만든 하이브리드 검색을 부품으로 그대로 쓴다. 교체가 아니라 증축이다.

## 검색은 어떻게 동작하나

질문 문장을 검색어 그대로 보낸다. 그러면 두 축이 각자 순위를 매기고 RRF가 합친다.

```
질문 문장
 ├─ 축 1 키워드: function_score(multi_match name^3, description, fuzziness AUTO, ON_SALE) → BM25 순위
 ├─ 축 2 벡터:   knn(embedding, k=50, numCandidates=200, HNSW)                              → 유사도 순위
 └─ RRF: 점수 Σ 1/(60 + 순위), rankWindowSize=50 → 상위 size개
```

```java
// ProductSearchAdapter.hybridSearch — 핵심 부분
esClient.search(s -> s.index("products").size(size)
    .retriever(r -> r.rrf(rrf -> rrf
        .retrievers(e -> e.retriever(rt -> rt.standard(st -> st.query(buildKeywordQuery(keyword, null, null)))))
        .retrievers(e -> e.retriever(rt -> rt.knn(k -> k
            .field("embedding").queryVector(queryVector).k(50).numCandidates(200))))
        .rankConstant(60).rankWindowSize(50))), ProductDocument.class);
```

BM25 점수와 코사인 유사도는 단위가 달라 더할 수 없다. 그래서 점수는 버리고 **순위만** 합친다. 두 축 모두에서 상위에 오른 문서가 이긴다.

## 질문을 그대로 검색어로 써도 되나

수업의 Step 1은 그렇게 한다. 실제로 호출해 보면 하이브리드라서 버티지만 잡음이 남는다.

| 순위 | 키워드만 | 하이브리드 |
| --- | --- | --- |
| 1 | 캐주얼 데님 원피스 | 캐주얼 데님 원피스 |
| 2 | 노트북 파우치 | 플라워 패턴 미디 원피스 |
| 3 | 유선 기계식 키보드 | 셔츠형 롱 원피스 |
| 4 | 셔츠형 롱 원피스 | **새틴 슬립 드레스** |
| 5 | 플라워 패턴 미디 원피스 | 노트북 파우치 |

- 벡터 축이 "하객", "결혼식"의 뜻을 잡아 새틴 슬립 드레스를 끌어올리고 키보드는 사라졌다.
- 하지만 1위가 데님 원피스(상품명에 `원피스`가 있고 이름 가중치가 3배)이고 5위에 노트북 파우치가 남아 있다. 이 결과가 곧바로 LLM의 컨텍스트가 된다.
- "10만원대" 같은 숫자 조건은 필터가 아니라 글자로 검색된다. 판단이 LLM에게 넘어가는데, LLM은 숫자 비교에 약하다.

그래서 실무에서는 질문을 LLM으로 검색용으로 한 번 다시 쓴다(`SearchIntent`: 확장 검색어 + 필터). 대가는 검색마다 붙는 수 초의 지연과 비용, 재작성이 틀릴 위험이다.

## concierge-service는 어떻게 짰나

R · A · G 세 단계가 각각 파일 하나다.

```java
// R — 검색 (논블로킹 WebClient, Mono 반환)
public Mono<List<CandidateProduct>> searchCandidates(String question) {
    return webClient.get()
        .uri(u -> u.path("/products/search/hybrid")
            .queryParam("keyword", question).queryParam("size", topK).build())
        .retrieve().bodyToMono(new ParameterizedTypeReference<Envelope>() {})
        .map(e -> e.data() == null ? List.<CandidateProduct>of() : e.data());
}

// A — 컨텍스트 구성 (순수 함수라 LLM 없이 테스트된다)
static String userPrompt(String question, List<CandidateProduct> candidates) {
    String context = candidates.isEmpty() ? "(검색된 상품 없음)"
        : candidates.stream().map(CandidateProduct::toContextLine).collect(Collectors.joining("\n"));
    return """
        [상품 목록]
        %s

        [고객 질문]
        %s
        """.formatted(context, question);
}

// G — 생성 (블로킹 .call()은 이벤트 루프 밖으로)
public Mono<ConciergeAnswer> ask(String question) {
    return searchClient.searchCandidates(question)
        .flatMap(c -> Mono.fromCallable(() -> chatClient.prompt().user(userPrompt(question, c)).call().content())
            .subscribeOn(Schedulers.boundedElastic()))
        .map(answer -> new ConciergeAnswer(question, answer));
}
```

- `@JsonIgnoreProperties(ignoreUnknown = true)`를 `CandidateProduct`와 `Envelope`에 붙인다. 상대 서비스가 응답에 필드를 추가해도 깨지지 않는다.
- 상품 한 줄 맨 앞에 실제 상품 id로 `[상품 13]`을 붙인다. 모델이 답변에서 번호를 인용하게 해서 나중에 답변과 근거를 연결한다.
- 결과가 0건이어도 프롬프트를 비우지 않고 `(검색된 상품 없음)`을 넣는다. 빈칸을 보면 모델은 기억으로 채우려 한다.
- 시스템 프롬프트는 "목록 안의 상품만", "번호 인용", "맞는 상품이 없으면 찾지 못했어요", "3~5문장" 등 5줄이다. 그중 가장 과소평가되는 것이 **탈출구**다. 금지만 하고 빠져나갈 길을 주지 않으면 모델은 어기거나 억지로 끼워 맞춘다.

## 실행해 본 결과

`/concierge/ask`를 호출하면 8초 남짓 걸려 다음과 같이 답했다.

- 답변: `[상품 13] 새틴 슬립 드레스`를 추천하고 가격을 89,000원이라고 말했다.
- 검증: 검색 결과 1~5위 안의 상품이고 번호와 가격이 `price`와 일치한다.
- 한계: 3~5문장 지시에도 `**` 마크다운이 섞였다. 소형 모델은 프롬프트 지시를 확률적으로만 지킨다.

## 면접 대비

**키워드**: RAG(R·A·G), 하이브리드 검색, RRF, `WebClient`, `Mono`, `boundedElastic`, `@JsonIgnoreProperties`, 환각, 탈출구, 인용 번호, 검색 품질의 상한.

- **RAG 파이프라인을 설명해 보세요.** 질문으로 하이브리드 검색을 해 상위 N개를 가져오고(R), 그것을 `[상품 N]` 한 줄씩 프롬프트에 붙이고(A), 시스템 프롬프트로 "목록 안에서만 답하라"고 제약해 생성한다(G). 새 부품은 없고 이미 있는 검색과 챗 모델을 잇는 배선이다.
- **RAG 답변이 이상하면 어디부터 보나?** 프롬프트가 아니라 검색 결과부터 본다. 검색 → 컨텍스트 → 프롬프트 순이다. 검색이 놓친 상품은 답변에도 없다.
- **왜 키워드와 벡터를 RRF로 합치나?** BM25와 코사인 유사도는 단위가 달라 더할 수 없다. 순위는 비교할 수 있어서 점수 대신 순위로 합친다. 두 축에서 모두 상위인 문서가 이긴다.
- **concierge가 임베딩을 직접 하지 않는 이유는?** 색인과 검색이 같은 모델을 써야 한다. 검색 로직을 한 서비스에 두면 이 규칙을 다른 서비스가 깨뜨릴 수 없다.
- **WebFlux 안에서 블로킹 `.call()`은 어떻게 하나?** `Mono.fromCallable`로 감싸 `subscribeOn(boundedElastic)`로 이벤트 루프 밖에서 실행한다. 다만 탈출구일 뿐이고 그 풀의 스레드도 결국 서 있다. 진짜 논블로킹은 `.stream()`이다.
- **질문을 그대로 검색어로 쓰면 무엇이 문제인가?** `추천해줘` 같은 말이 키워드 잡음이 되고, 가격 같은 숫자 조건이 필터로 걸리지 않으며, 후속 질문은 앞 문맥이 없어 검색이 안 된다. LLM으로 검색용 재작성과 필터 추출을 하되 지연·비용이 붙는다.
