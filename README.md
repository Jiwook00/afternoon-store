# 오후상점 (afternoon-store)

> **티엠지홀딩스 지원용 비공식 과제 · 테스트 결제 · 실제 판매 아님**

가상 브랜드 네 곳을 모은 티타임 통합몰 "오후상점"과 역할별 관리자(MD·CS)다. 주문 상태 흐름, 결제 서버 검증, 재고 원자적 차감, 관리자 2단계 인증·개인정보 마스킹 같은 이커머스 운영의 기본을 보여 주려고 만들었다. 상품·브랜드는 모두 가상이고, 결제는 토스페이먼츠 테스트 모드다.

## 구성

- `apps/web` — 상점·관리자 화면(Vite). `/api/*`를 API로 프록시해 브라우저에는 한 주소로 보인다
- `apps/api` — NestJS API. Vercel 함수(서울)
- `packages/catalog` — 상품·금액 계산·편성 규칙. 화면과 API가 같이 쓴다
- `db/migrations` — PostgreSQL 스키마(Supabase)

## 이 저장소의 일하는 방식

코드는 대부분 AI 에이전트(Claude Code, Codex)가 쓴다. 그래서 "이 코드가 틀렸다면 시스템이 알려 주는가?"를 기준으로 저장소를 만든다.

- 기능보다 [합격 기준](docs/acceptance.md)을 먼저 정하고, 실패하는 테스트를 먼저 본다
- TypeScript strict, 타입 기반 ESLint, Prettier, 커밋 전 훅, CI가 1차 관문이다. `main`은 PR과 CI 통과로만 바뀐다
- PR은 작게, 화면 변경은 1280px·390px 스크린샷을 사람이 보고 병합한다
- AI가 함께 쓴 커밋에는 `Co-Authored-By`, PR에는 "AI가 쓴 범위 / 사람이 본 것"을 남긴다

에이전트 규칙은 [AGENTS.md](AGENTS.md), 설계 선택은 [docs/decisions](docs/decisions/README.md)에 있다.

## 개발

Node 22(`.nvmrc`)와 npm을 쓴다.

```sh
npm ci
# 테스트는 실제 PostgreSQL에 붙는다
docker run -d --name afternoon-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=afternoon_test -p 55432:5432 postgres:15
export DATABASE_URL=postgres://postgres:postgres@localhost:55432/afternoon_test
npm run db:migrate
npm run check   # 포맷·린트·타입·시크릿·테스트
```
