# 오후상점 (afternoon-store)

[![ci](https://github.com/Jiwook00/afternoon-store/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Jiwook00/afternoon-store/actions/workflows/ci.yml)

> **티엠지홀딩스 지원용 비공식 과제 · 테스트 결제 · 실제 판매 아님**

가상 브랜드 네 곳을 모은 티타임 통합몰 "오후상점"과 역할별 관리자(MD·CS)다. 주문 상태 흐름, 결제 서버 검증, 재고 원자적 차감, 관리자 2단계 인증·개인정보 마스킹 같은 이커머스 운영의 기본을 보여 주려고 만들었다. 상품·브랜드는 모두 가상이고, 결제는 토스페이먼츠 테스트 모드다. 실제 개인정보는 받지 않는다.

## 화면 주소

| 화면   | 주소                                                         |
| ------ | ------------------------------------------------------------ |
| 상점   | [shop.dwook.co](https://shop.dwook.co)                       |
| 관리자 | [shop.dwook.co/admin.html](https://shop.dwook.co/admin.html) |

- 처음 여는 방문자마다 독립된 **체험 공간**이 생기고 샘플 주문 7건이 들어 있다. 재고를 0으로 만들거나 주문을 취소해도 다른 방문자에게는 보이지 않는다. 상점 푸터와 관리자 상단의 **새 체험 시작**으로 처음 상태로 돌아간다
- 상점에서 주문한 뒤 완료 화면의 `관리자에서 이 주문 보기`로 관리자에 들어가면 같은 주문이 보인다. 계정(MD·CS)을 고르고 화면에 나온 샘플 코드로 인증한다(실제 메일·문자는 가지 않는다)
- 결제는 토스 테스트 결제창이 기본이고, 결제창 없이 가상 결제로 주문할 수도 있다. 실제로 청구되지 않는다
- 7일이 지난 체험 공간은 지워진다

## 구조

```mermaid
flowchart LR
  B[브라우저] -->|"shop.dwook.co"| W["web (Vite 정적 파일)<br/>Vercel"]
  W -->|"/api/* 외부 rewrite"| A["api (NestJS 함수)<br/>Vercel · 서울 icn1"]
  A -->|"트랜잭션 풀러 6543"| D[("PostgreSQL<br/>Supabase · 서울")]
  A -->|"결제 승인·조회"| T["토스페이먼츠<br/>테스트 모드"]
  C["Vercel 크론<br/>하루 1번"] -->|"GET /api/internal/cleanup"| A
```

- `apps/web` — 상점·관리자 화면(Vite, 바닐라 ES 모듈). 브라우저에는 한 주소로 보인다
- `apps/api` — NestJS API. Vercel 함수 하나
- `packages/catalog` — 상품·금액 계산·편성 규칙. 화면과 API가 같이 쓴다
- `db/migrations` — PostgreSQL 스키마
- `e2e` — 브라우저 테스트(Playwright)
- `docs` — [합격 기준](docs/acceptance.md), [결정 기록](docs/decisions/README.md), [배포 기록](docs/deploy.md)

## 이 저장소의 일하는 방식: AI로 만들고, 이렇게 검증했다

코드는 대부분 AI 에이전트(Claude Code, Codex)가 쓴다. 그래서 "내가 읽어서 맞는지 아는가?"가 아니라 **"이 코드가 틀렸다면 시스템이 알려 주는가?"**를 기준으로 저장소를 만든다.

- **합격 기준이 먼저다.** [docs/acceptance.md](docs/acceptance.md)에 통과해야 할 항목(API A~E, 브라우저 F, 공개 주소 점검 G)을 정하고, 실패하는 테스트를 먼저 본 뒤 구현한다. 테스트 이름에 항목 ID가 붙는다
- **실제 PostgreSQL에 붙는다.** 결제·재고·권한 규칙은 SQL 조건과 잠금에 있어서 DB를 흉내 내지 않는다. 토스는 모의 서버로 승인 거절·응답 유실·반영 실패를 재현한다
- **기계가 먼저 거른다.** TypeScript strict, 타입 기반 ESLint, Prettier, 커밋 전 훅(포맷·린트·키 접두사), CI(`check`, `e2e`)가 `main`의 필수 관문이다
- **PR은 작게, 화면은 눈으로.** PR 하나는 합격 기준 한 묶음이고, 화면이 바뀌면 1280px·390px 스크린샷을 첨부해 사람이 보고 병합한다
- **표시한다.** AI가 함께 쓴 커밋에는 `Co-Authored-By`를, PR에는 "AI가 쓴 범위 / 사람이 직접 본 것"을 남긴다

설계 선택과 이유는 [결정 기록](docs/decisions/README.md)에, 에이전트 규칙은 [AGENTS.md](AGENTS.md)에 있다.

## 실행

Node 22(`.nvmrc`)와 npm, 테스트용 PostgreSQL(Docker)이 필요하다.

```sh
npm ci
docker run -d --name afternoon-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=afternoon_test -p 55432:5432 postgres:17
export DATABASE_URL=postgres://postgres:postgres@localhost:55432/afternoon_test
npm run db:migrate          # db/migrations를 순서대로 적용
npm run dev -w @afternoon/api   # API, 3000번 포트
npm run dev -w @afternoon/web   # 화면 개발 서버, /api를 3000번으로 넘긴다
```

로컬 환경 변수는 `apps/api/.env`(커밋하지 않는다)에 둔다. 예시는 [`apps/api/.env.example`](apps/api/.env.example)이다. 토스 키가 없으면 가상 결제만 되고 토스 주문은 503이다.

## 환경 변수

| 변수                                 | 어디서       | 설명                                                                                      |
| ------------------------------------ | ------------ | ----------------------------------------------------------------------------------------- |
| `DATABASE_URL`                       | api          | DB 주소. 운영은 Supabase 트랜잭션 풀러(6543). `sslmode` 같은 매개변수는 넣지 않는다       |
| `DATABASE_CA_CERT`                   | api          | Supabase CA 인증서(PEM). 있으면 인증서를 검증하는 TLS로 붙는다. 로컬은 비운다             |
| `MIGRATION_DATABASE_URL`             | 마이그레이션 | 운영 마이그레이션용 세션 풀러(5432). 없으면 `DATABASE_URL`                                |
| `CRON_SECRET`                        | api          | 정리 크론 호출 권한(`Authorization: Bearer`). 없으면 정리 경로는 503                      |
| `TOSS_CLIENT_KEY`, `TOSS_SECRET_KEY` | api          | 토스 결제위젯 **테스트** 키(`test_gck_`·`test_gsk_`)만 받는다. 없으면 토스 주문은 503     |
| `TOSS_API_BASE`                      | api          | 토스 API 주소. 비우면 실제 주소. 테스트는 모의 서버 주소를 쓴다                           |
| `VITE_PUBLIC_SITE_URL`               | web(빌드)    | 공유 미리보기의 `og:url`·`og:image`를 절대 주소로 채운다. 출처만(`https://shop.dwook.co`) |
| `API_ORIGIN`                         | web(개발)    | 개발 서버가 `/api`를 넘길 곳. 기본 `http://localhost:3000`                                |

값은 Vercel 환경 변수에만 두고 저장소·로그·스크린샷에 남기지 않는다. `.env*`는 커밋하지 않는다.

## 테스트

| 명령                    | 내용                                                                     |
| ----------------------- | ------------------------------------------------------------------------ |
| `npm run check`         | 포맷 → 린트 → 타입 → 시크릿 검사 → 단위·API 테스트(실제 PostgreSQL 필요) |
| `npm run e2e`           | 브라우저 테스트. API·화면을 빌드해 띄우고 1280px·390px로 돈다(DB 필요)   |
| `npm run check:secrets` | 추적 중인 파일에서 키 접두사·`.env` 검색                                 |

토스 결제위젯 테스트(F8)는 `TOSS_CLIENT_KEY`·`TOSS_SECRET_KEY`가 있을 때만 돌고, 키가 없는 CI에서는 건너뛴다.

## 배포

Vercel 프로젝트 둘(`web`, `api`)을 `main` 브랜치에서만 자동 배포한다. 작업은 `develop`에 모으고, 배포가 필요할 때 `develop` → `main` PR 하나를 **병합 커밋**으로 병합한다. DB 마이그레이션은 배포 **전에** 적용한다. 구성·실측·막혔던 점은 [배포 기록](docs/deploy.md)에 있다.

## 운영 메모

- **키 교체**: 토스 테스트 키나 DB 비밀번호를 바꾸면 Vercel 환경 변수를 고치고 api를 다시 배포한다
- **정리 작업과 휴면**: 크론이 하루 한 번 7일 지난 체험 공간과 만료 행을 지운다([결정 기록 008](docs/decisions/008-체험-공간-정리.md)). 이 호출이 Supabase 무료 프로젝트의 휴면(활동 없이 1주일)도 막을 것으로 보지만 실제로 막는지는 관찰 중이다
- **무료 한도**: Vercel Hobby(함수 호출·CPU·빌드 횟수), Supabase Free(DB 500MB, 휴면). 넘으면 기능이 멈출 수 있다. 판매하지 않는 지원용 과제라서 이 구성을 골랐다([결정 기록 012](docs/decisions/012-스택-선택.md))
- **차가운 시작**: 오래 쉬었다가 처음 여는 요청은 느릴 수 있다
