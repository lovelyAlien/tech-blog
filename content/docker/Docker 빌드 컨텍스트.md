---
date: 2026-11-30
lastmod: 2026-11-30
tags:
draft: false
---
# Docker 빌드 컨텍스트란? COPY는 왜 상위 폴더를 못 볼까

`COPY ../common`이 실패하는 이유, Dockerfile을 다른 폴더에 둘 수 있는 이유가 모두 빌드 컨텍스트에서 나온다.

## 한 줄 정의
COPY로 이미지에 넣을 파일들을 데몬에 전달하는 범위가 **빌드 컨텍스트**다.
Dockerfile은 기본적으로 그 루트에서 찾지만 `-f`로 분리할 수 있다.

## 🔑 키워드
CLI와 데몬 분리 → 데몬은 보내 준 파일만 앎 → COPY/ADD 재료 범위 = 컨텍스트 / Dockerfile은 기본 위치일 뿐 (`-f`로 분리 가능)

## 왜 필요한가
- Docker는 클라이언트(CLI)와 서버(데몬)가 분리된 구조다.
- 데몬은 원격이나 VM에 있을 수 있어서 내 PC 파일을 직접 볼 수 없다.
- 그래서 "이 폴더 안의 파일만 써라" 하고 범위를 넘겨줘야 한다.

아래 그림은 CLI가 무엇을 데몬에 넘기는지 보여준다(화살표는 파일 전달 방향).

![[Docker 빌드 컨텍스트-01-전달 범위.svg]]

## 무엇이 컨텍스트 안에 있어야 하나

| 대상 | 컨텍스트 안 필수? | 비고 |
|---|---|---|
| COPY/ADD 원본 파일 | 반드시 | 밖의 파일(`../common` 등)은 COPY 불가 |
| Dockerfile | 아니요 | 기본값만 `<컨텍스트>/Dockerfile`, `-f`로 지정 가능 |
| `.dockerignore` | 컨텍스트 루트 | 컨텍스트에서 제외할 파일 목록 |

> 예외
> - `COPY --from=...`은 다른 빌드 스테이지·이미지·추가 컨텍스트(`--build-context`)에서 가져온다.
> - `ADD`는 URL이나 Git 저장소도 원본으로 받는다.
> - BuildKit은 `order.Dockerfile.dockerignore`처럼 Dockerfile 옆에 둔 전용 ignore 파일이 있으면 루트의 `.dockerignore`보다 우선한다.

## 예시

```bash
docker build -t order-service:1.0 ./order-service
```

- `./order-service` = 빌드 컨텍스트
- `COPY build/libs/app.jar ...`의 원본은 `./order-service/build/libs/app.jar`를 뜻한다.

```bash
docker build -t app:1.0 -f docker/order.Dockerfile ./order-service
```

- 레시피(Dockerfile)는 `docker/` 폴더에서, 재료(파일)는 `./order-service`에서 가져온다.

## 한 줄 정리
> 컨텍스트는 "재료의 범위", Dockerfile은 "레시피"다. 재료는 컨텍스트 안에 있어야 하지만 레시피는 밖에 둘 수 있다.
