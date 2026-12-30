---
date: 2026-12-30
lastmod: 2026-12-30
tags:
draft: false
---
# 외부 호출은 왜 트랜잭션 밖에 두나 - TransactionTemplate과 별도 클래스

팀 프로젝트의 주문 서비스에서 주문을 만드는 `create()`를 읽다가 이 한 줄에서 멈췄다. `@Transactional`을 붙이면 될 것 같은데 왜 이렇게 썼을까?

```java
return transaction.execute(status -> place(memberId, lines));
```

이 질문을 따라가며 배운 것과, 결국 별도 클래스로 바꾼 이유를 정리한다. 자기 호출 문제만 짧게 보려면 [[트랜잭션 self-invocation 프록시 우회]]를 보면 된다.

## 한 줄 요약

외부 API 응답을 기다리는 동안 DB 커넥션을 붙잡지 않으려고 **외부 호출은 트랜잭션 밖에 둔다**. 같은 클래스 안에서 메서드만 나누고 `@Transactional`을 붙이면 **트랜잭션이 열리지 않으므로**, `TransactionTemplate`이나 별도 클래스가 필요하다. 나는 별도 클래스를 골랐다.

## create()는 무슨 일을 하나

독자가 웹소설 회차를 주문하면 주문 서비스는 두 단계로 일한다.

1. **회차 확인:** 주문 서비스가 콘텐츠 서비스(content-service)에 HTTP로 회차의 가격과 판매 여부를 묻는다.
2. **주문 저장:** `place()`가 겹치는 결제 대기 주문을 끝내고, 새 주문을 저장하고, 이미 대여 중인지 확인하고, 결제를 준비시킨다.

처음 코드를 줄이면 이렇다.

```java
public OrderResult create(Long memberId, List<Long> unitIds) {
    List<UnitSnapshot> found = unitReader.findAll(unitIds);   // 외부 호출
    // 판매 여부를 확인하고 주문할 목록(lines)을 만든다
    return transaction.execute(status -> place(memberId, lines));   // DB 작업
}
```

`TransactionTemplate`은 넘겨받은 코드를 트랜잭션 안에서 실행해 주는 Spring의 도구다. `execute()`가 트랜잭션을 열고 `place()`를 실행한다. 정상으로 끝나면 커밋(확정)하고, 예외가 나면 롤백(모두 취소)한다.

`place()`를 묶어야 하는 이유는 DB를 여러 번 바꾸기 때문이다. 101화만 담은 결제 대기 주문이 있는 독자가 101화와 102화를 새로 주문했는데, 102화는 이미 대여 중이라고 해 보자.

| 순서 | 묶었을 때 | 따로 확정할 때 |
|---|---|---|
| 기존 주문을 실패로 바꿈 | 임시 | 확정 |
| 새 주문을 저장함 | 임시 | 확정 |
| 102화가 대여 중이라 거절함 | 둘 다 취소 | 둘 다 그대로 남음 |
| **결과** | 기존 주문이 결제 대기로 유지됨 | 결제하려던 주문을 잃고, 거절된 주문이 남음 |

## create()에 @Transactional을 붙이면 왜 안 되나

평소에는 주문이 똑같이 잘 만들어진다. 문제는 **콘텐츠 서비스가 느려질 때 주문 서비스까지 함께 느려질 수 있다**는 점이다.

DB 커넥션(연결)은 수가 정해져 있고, 요청들이 커넥션 풀이라는 보관소에서 빌려 쓰고 돌려준다. JPA를 쓰는 Spring의 기본 설정에서 읽기·쓰기 트랜잭션은 첫 SQL을 실행할 때가 아니라 **시작할 때** 커넥션을 빌린다([Vlad Mihalcea](https://vladmihalcea.com/spring-transaction-connection-management/)). `create()` 전체를 묶으면 외부 응답을 기다리는 동안에도 커넥션을 쥐고 있게 된다.

![[외부 호출은 왜 트랜잭션 밖에 두나 - TransactionTemplate과 별도 클래스-01-커넥션 점유 구간.svg]]

점선 구간이 DB 커넥션을 쥐고 있는 때다. ①은 외부 응답을 기다리는 동안에도 쥐고, ②는 DB 작업 동안만 쥔다. 동작 방식을 나타낸 그림이고 측정값은 아니다.

우리 서비스의 설정으로 상황을 그려 보면 이렇다. 커넥션 풀은 크기를 따로 정하지 않아 [HikariCP](https://github.com/brettwooldridge/HikariCP)의 기본값인 10개이고, 콘텐츠 서비스의 응답을 기다리는 제한 시간은 3초다.

1. 콘텐츠 서비스가 느려진 때에 독자 10명이 동시에 주문한다. 커넥션 10개를 모두 빌린 채 응답을 기다린다.
2. 11번째 독자는 주문 내역만 보려 해도 남은 커넥션이 없어 기다린다.
3. 이런 요청이 쌓여 기본 대기 시간 30초를 넘기면 커넥션을 얻지 못해 오류가 난다. DB는 한가한데 서비스가 멈춘 것처럼 보인다.

직접 겪은 장애나 부하 측정 결과가 아니라, 설정값과 동작 방식으로 따져 본 것이다.

외부 호출을 밖에 둬도 괜찮은 이유는 회차 조회가 우리 DB를 바꾸지 않아서다. 조회가 실패해도 되돌릴 것이 없다.

## 그럼 place()에 @Transactional을 붙이면?

범위는 딱 맞다. 그런데 **같은 클래스에 두면 트랜잭션이 열리지 않는다.**

`@Transactional`은 메서드 자체를 바꾸지 않는다. "여기서 트랜잭션을 열어 달라"는 표시일 뿐이고, 실제로 여는 일은 프록시가 한다. 프록시는 Spring이 진짜 객체 앞에 세워 두는 대리 객체다. 호출이 프록시를 지나야 트랜잭션이 열린다.

![[외부 호출은 왜 트랜잭션 밖에 두나 - TransactionTemplate과 별도 클래스-02-프록시를 지나는 호출.svg]]

화살표는 메서드 호출이다. ①에서는 `create()`가 `place()`를 객체 안에서 바로 불러 프록시를 지나지 않는다. ②에서는 호출이 `OrderPlacer` 프록시를 지나면서 트랜잭션이 열린다.

`create()` 안의 `place(...)`는 사실 `this.place(...)`다. `this`는 프록시가 아니라 진짜 객체라서, 프록시는 `place()`가 불린 줄도 모른다. 이것을 자기 호출(self-invocation)이라고 한다. 건물 입구의 경비원에 비유할 수 있다. 밖에서 들어오는 사람은 경비원을 지나지만, 안에서 옆방으로 가는 사람은 지나지 않는다.

[Spring 공식 문서](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html)에도 프록시를 거쳐 밖에서 들어온 호출만 가로채며, 자기 호출은 `@Transactional`이 붙어 있어도 실제 트랜잭션으로 이어지지 않는다고 적혀 있다.

이 실수가 까다로운 이유는 **오류가 나지 않아서**다. 앱은 정상으로 실행되고 트랜잭션만 조용히 빠진다.

| 붙이는 곳 | 묶는 범위 | 동작 |
|---|---|---|
| `create()` | 너무 넓다 (외부 호출까지) | 한다 |
| 같은 클래스의 `place()` | 알맞다 | 안 한다 |

처음 코드가 `TransactionTemplate`을 쓴 이유가 여기 있었다. 코드가 `execute()`를 직접 부르니 프록시가 필요 없고, 같은 클래스 안에서도 동작한다.

## 다른 곳에서는 어떻게 하나

| 출처 | 내용 | 나눈 방법 |
|---|---|---|
| [카카오페이](https://tech.kakaopay.com/post/troubleshooting-logs-as-a-junior-developer/) | 외부 호출과 내부 로직을 한 트랜잭션에 묶으면 외부가 느릴 때 응답도 늦어져 분리함 | 별도 클래스 + `@Transactional` |
| [올리브영 주문결제](https://oliveyoung.tech/2022-12-13/oliveyoung-transaction-orderstock/) | 주문 완료 처리를 통째로 묶은 트랜잭션에서 교착(서로 기다리며 멈추는 상태)이 생겨 상품별로 나눔. 외부 호출이 아니라 트랜잭션 크기를 줄인 사례 | 글에 나오지 않음 |
| [Baeldung](https://www.baeldung.com/spring-programmatic-transaction-management) | 느린 외부 API를 트랜잭션에 섞으면 DB 커넥션이 바닥날 수 있으니 먼저 분리하라고 함 | 분리할 수 없으면 `TransactionTemplate` 등으로 직접 관리 |
| [Vlad Mihalcea](https://vladmihalcea.com/spring-transaction-connection-management/) (Hibernate 전문가) | 트랜잭션 안에서 외부 서비스를 부르면 그동안 커넥션을 계속 쥔다고 설명함 | 별도 클래스 + `@Transactional` |
| [Spring 공식 문서](https://docs.spring.io/spring-framework/reference/data-access/transaction/tx-decl-vs-prog.html) | 트랜잭션 작업이 적으면 `TransactionTemplate` 같은 직접 관리가, 많으면 `@Transactional` 같은 선언적 관리가 알맞다고 함 | 둘 다 |

카카오페이는 외부 추천 호출을 `BenefitInfoNoTransactionalService`에, DB 조회를 `BenefitInfoTransactionalService`에 두었다. 우리도 외부 호출은 이미 다른 클래스(`UnitReader`)에 있었으니, DB 작업만 옮기자 비슷한 구조가 됐다.

찾은 글 중에서는 별도 클래스가 더 자주 보였다. 다만 통계가 아니라 몇 편을 읽고 받은 인상이고, 이커머스 기업이 `TransactionTemplate`으로 주문을 처리했다고 밝힌 글은 찾지 못했다.

## 방법별 차이

| 방법 | 장점 | 단점 |
|---|---|---|
| **별도 클래스 + `@Transactional`** (고른 방식) | 익숙하고, 트랜잭션 코드가 업무 코드에 섞이지 않음 | 클래스가 하나 늘고, 흐름이 두 파일로 나뉨 |
| **`TransactionTemplate`** (처음 방식) | 어디서 시작하는지 바로 보이고, 한 파일에서 읽힘 | 낯설고, 업무 코드에 트랜잭션 코드가 섞임 |
| **자기 자신을 주입받아 호출** ([비교 글](https://kapentaz.github.io/spring/Spring-Transaction-%EC%A0%81%EC%9A%A9-%EB%B2%94%EC%9C%84-%EC%A0%9C%EC%96%B4-%EB%B0%A9%EB%B2%95/)) | 클래스가 늘지 않음 | 자기를 주입하는 모양이 어색하고, 비교 글에 따르면 생성자 주입을 쓸 수 없음 |

앞의 두 방법은 우리 코드에서 동작이 같다. 일반적으로는 체크 예외(`IOException`처럼 `throws`로 선언해야 하는 예외)를 다루는 방식이 다르다. `@Transactional`은 기본으로 커밋하고 `TransactionTemplate`은 롤백한다. 우리가 던지는 예외는 `RuntimeException`이라 둘 다 롤백한다.

## 별도 클래스를 고른 이유

처음 방식을 유지할 이유도 있었다. 주문 쪽에서 이렇게 나눌 곳은 아직 `create()` 하나뿐이고, 바꿔도 동작은 같다. 그래도 바꾼 이유는 네 가지다.

1. **익숙하다.** `@Transactional`은 이미 쓰던 방식이다.
2. **업무 코드만 남는다.** 트랜잭션을 여닫는 코드가 어노테이션 한 줄로 바뀐다.
3. **역할이 나뉜다.** `OrderService`는 회차를 확인하고, 새 클래스는 주문을 DB에 넣는다.
4. **앞으로 트랜잭션 작업이 늘 수 있다.** 작업이 많아지면 선언적 관리가 알맞다는 Spring 문서의 기준과도 맞는다.

### 바꾼 코드

`place()`를 새 클래스 `OrderPlacer`로 옮겼다. 메서드의 내용은 거의 그대로다.

```java
// 주문 생성에서 트랜잭션으로 묶는 부분. OrderService.create()가 회차를 조회하고 판매 여부를 확인한 뒤에 부른다.
// OrderService에 합치지 않는다. 같은 클래스 안에서 부르면 @Transactional이 적용되지 않는데, 오류도 나지 않는다.
@Component
@RequiredArgsConstructor
class OrderPlacer {

    private final OrderRepository orders;
    private final PaymentFacade payments;

    // 기존 주문의 취소와 새 주문의 저장은 한 트랜잭션에서 한다.
    // 나누면 새 주문이 거절됐을 때 기존 주문만 취소돼, 독자가 결제하려던 주문을 잃는다.
    @Transactional
    public OrderResult place(Long memberId, List<OrderLine> lines) {
        List<Long> unitIds = lines.stream().map(OrderLine::unitId).toList();
        List<Order> pendingOrders = orders.findPendingOrders(memberId, unitIds);
        for (Order pending : pendingOrders) {
            if (pending.hasSameUnitsAndPrices(lines))
                return new OrderResult(pending, false);
        }
        pendingOrders.forEach(this::failPendingOrder);

        Order order = Order.create(memberId, lines);
        orders.save(order);
        // 저장한 뒤에 확인한다. 먼저 확인하면 그 사이에 확정된 결제를 놓친다.
        if (orders.existsRented(memberId, unitIds, Instant.now()))
            throw new BusinessException(OrderErrorCode.UNIT_ALREADY_RENTED);
        payments.prepare(order.getId(), memberId, order.getTotalAmount());
        return new OrderResult(order, true);
    }

    // failPendingOrder(): 겹치는 결제 대기 주문을 실패로 끝낸다 (생략)
}
```

`OrderService`에서는 `TransactionTemplate`이 사라지고, `create()`는 `OrderPlacer`를 부르기만 한다.

```java
// 회차 조회는 외부 호출이라 트랜잭션 밖에서 한다. 그래서 여기에는 @Transactional을 붙이지 않고, 저장은 OrderPlacer가 한다.
public OrderResult create(Long memberId, List<Long> unitIds) {
    List<UnitSnapshot> found = unitReader.findAll(unitIds);
    // 판매 여부를 확인하고 주문할 목록(lines)을 만든다 (생략)
    return orderPlacer.place(memberId, lines);
}
```

### 감수하는 점

- **다시 합칠 위험:** 누군가 "한 곳에서만 쓰네" 하고 `OrderService`로 합치면 트랜잭션이 조용히 사라진다. 그래서 나눈 이유를 주석으로 남겼다.
- **넓어진 접근 범위:** `private`이던 `place()`를 같은 패키지의 다른 클래스도 부를 수 있다. 판매 확인을 건너뛰고 부르지 않도록 주의해야 한다.

## 면접 대비

**🔑 키워드:** `외부 호출은 트랜잭션 밖 → 커넥션 점유 시간 단축 / @Transactional = 프록시 → 자기 호출이면 무시 → 별도 클래스 또는 TransactionTemplate`

- 외부 API 호출을 트랜잭션 안에 두면 무엇이 문제인가요?
  - 응답을 기다리는 동안 DB 커넥션을 쥐고 있게 된다. 외부가 느려지면 커넥션 풀이 바닥나, 외부 API와 상관없는 요청까지 기다릴 수 있다.
- 같은 클래스의 메서드에 `@Transactional`을 붙이면 왜 안 되나요?
  - 트랜잭션은 프록시가 연다. `this`로 부르면 프록시를 지나지 않아 어노테이션이 무시되고, 오류도 나지 않는다.
- `TransactionTemplate`과 별도 클래스 중 무엇을 고르나요?
  - 우리 코드에서는 동작이 같다. 나눌 곳이 적고 한 파일에서 읽고 싶으면 `TransactionTemplate`, 익숙함과 역할 분리가 중요하고 트랜잭션 작업이 늘어날 것 같으면 별도 클래스가 알맞다.

## 한 줄 정리

> 트랜잭션에는 함께 취소해야 할 DB 작업만 넣고 외부 호출은 밖에 둔다. `@Transactional`은 어디에 붙였는지만큼 **누가 부르는지**가 중요하다.

## 참고한 글

- Spring: [Using @Transactional](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html), [Choosing Between Programmatic and Declarative Transaction Management](https://docs.spring.io/spring-framework/reference/data-access/transaction/tx-decl-vs-prog.html)
- [HikariCP README](https://github.com/brettwooldridge/HikariCP)
- 사례와 비교 글은 위의 두 표에 링크했다.

## 관련 노트

- [[트랜잭션 self-invocation 프록시 우회]]
- [[ApplicationEventPublisher와 TransactionalEventListener]]
