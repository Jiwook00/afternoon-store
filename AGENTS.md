# afternoon-store — 에이전트 공통 지침

Claude Code, Codex 등 여러 에이전트가 이 파일을 공통 지침으로 쓴다(`CLAUDE.md`는 이 파일을 불러온다).

## 프로젝트

오후상점: 티엠지홀딩스 "이커머스 웹 개발 담당자" 지원용 포트폴리오. 테스트 결제, 실제 판매 아님. 가상 브랜드 상점과 역할별 관리자(MD·CS). 한국어로 쓰고 답한다.

## 이 저장소가 지키려는 것

AI가 코드를 많이 쓴다. 그래서 질문을 바꾼다. "이 코드가 맞는지 내가 읽어서 알 수 있는가?"가 아니라 **"이 코드가 틀렸다면 시스템이 알려 주는가?"** 합격 기준(`docs/acceptance.md`)과 테스트, 타입·린트·포맷, 커밋 전 훅, CI가 1차 관문이고, 사람은 합격 기준·화면·결정 기록을 본다.

## 구조

| 경로               | 내용                                                                                |
| ------------------ | ----------------------------------------------------------------------------------- |
| `apps/web`         | 상점·관리자 화면(Vite, 바닐라 ES 모듈). Vercel 정적 배포, `/api/*`를 `api`로 프록시 |
| `apps/api`         | NestJS API. Vercel 함수(서울 `icn1`)                                                |
| `packages/catalog` | 상품·금액 계산·편성 규칙. 화면과 API가 같이 import(`@afternoon/catalog`)            |
| `db/migrations`    | 스키마 SQL. `npm run db:migrate`로 적용                                             |
| `e2e`              | 브라우저 테스트(Playwright, 1280px·390px)                                           |
| `docs/`            | 합격 기준, 결정 기록(`decisions/`), 배포 기록                                       |

## 안전 규칙 (반드시)

- 모든 페이지 상단에 "티엠지홀딩스 지원용 포트폴리오 · 테스트 결제 · 실제 판매 아님" 고지, `noindex`(메타 + 헤더)
- 상품·브랜드는 가상이다. 실제 브랜드명·로고·사진을 쓰지 않는다. 실제 개인정보를 받지 않는다(샘플 배송지·이름만)
- 키·시크릿은 환경 변수로만. `.env*`는 커밋하지 않는다(`.env.example`만). 토스는 테스트 키만(`test_` 접두사 검사가 코드에 있다)
- 이 저장소에는 공개해도 되는 내용만 쓴다. 개인 메모는 저장소 밖에 둔다

## 작업 순서

1. **합격 기준을 먼저**: `docs/acceptance.md`에서 이번 작업의 ID를 찾는다. 없으면 "무엇이 통과해야 하는가"를 먼저 적고 Wook에게 확인받는다
2. **실패하는 테스트를 먼저**: 테스트를 쓰고 실패하는 것을 확인한다(처음부터 통과하는 테스트는 아무것도 지키지 않는다)
3. 구현한다
4. `npm run check`(포맷·린트·타입·시크릿·테스트)가 통과해야 커밋한다
5. 화면이 바뀌면 `npm run e2e`(1280px·390px)와 스크린샷
6. 작은 PR을 `develop`으로 연다. **병합은 Wook이 한다**. `main`에는 묶어서 한 번에 올린다(아래 "브랜치와 배포")

## 명령어

| 명령                    | 하는 일                                                                      |
| ----------------------- | ---------------------------------------------------------------------------- |
| `npm run check`         | 포맷 검사 → 린트 → 타입 → 시크릿 검사 → 테스트(커밋 전에)                    |
| `npm run format`        | Prettier로 전체 포맷                                                         |
| `npm run build`         | 모든 워크스페이스 빌드                                                       |
| `npm run e2e`           | 브라우저 테스트(1280px·390px). API·화면을 빌드해 띄우고 돈다. 테스트 DB 필요 |
| `npm run check:secrets` | 추적 중인 파일에서 키 접두사·`.env` 검색                                     |
| `npm run db:migrate`    | `db/migrations/*.sql`을 `DATABASE_URL`(또는 `MIGRATION_DATABASE_URL`)에 적용 |

테스트는 실제 PostgreSQL이 필요하다. 로컬은 컨테이너 하나를 띄우고 `DATABASE_URL`을 준다.

```sh
docker run -d --name afternoon-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=afternoon_test -p 55432:5432 postgres:17
export DATABASE_URL=postgres://postgres:postgres@localhost:55432/afternoon_test
npm run db:migrate && npm run check
```

## 기계가 먼저 거른다

- TypeScript `strict`, `noUncheckedIndexedAccess`. `any` 대신 경계(요청 본문, 외부 응답)에서 `unknown`을 받아 검증한다
- ESLint(typescript-eslint `strictTypeChecked`): `no-floating-promises`, `no-misused-promises`, `no-explicit-any` 등. 규칙을 끄려면 그 줄에 이유를 쓴다
- 포맷은 Prettier가 정한다. 사람·에이전트가 줄바꿈을 손으로 맞추지 않는다
- 커밋 전 훅(husky + lint-staged)이 바뀐 파일의 포맷·린트와 키 접두사를 검사한다. 훅을 건너뛰지 않는다(`--no-verify` 금지). CI가 같은 검사를 다시 한다
- `main`은 PR로만, CI(`check`) 통과 필수. 작업 PR은 `develop`으로 병합한다

## 테스트 규칙

- 결제·재고·권한 테스트는 **실제 PostgreSQL**에 붙인다. DB를 흉내 내지 않는다(규칙이 SQL 조건과 잠금에 있다)
- 토스는 모의 서버로 돈다. 실제 키 없이 CI가 통과해야 한다
- 테스트 이름에 합격 기준 ID를 붙인다(`B4 승인 응답 유실 후 재확인`)
- 테스트를 지우거나 `skip`하거나 기대값을 느슨하게 바꿔 통과시키지 않는다. 합격 기준을 바꿔야 하면 **별도 PR**로, 이유를 적는다
- 버그를 고칠 때는 그 버그를 재현하는 테스트부터

## 코드 규칙

- 금액은 서버가 `@afternoon/catalog`로 다시 계산한다. 화면이 보낸 금액·가격을 믿지 않는다
- 재고 차감·주문 상태 전환은 조건부 `UPDATE` 또는 행 잠금, 한 트랜잭션 안에서
- 외부 호출(토스)은 트랜잭션 밖에서, 같은 시도에는 같은 멱등키
- DB는 Supabase 풀러 트랜잭션 모드다. 이름 붙인 준비된 문장, 트랜잭션 밖 `SET`, `LISTEN`을 쓰지 않는다
- API 계약(경로·상태 코드·`message`·`code`)을 바꾸면 결정 기록을 남긴다
- 새 의존성은 PR 본문에 이유를 쓴다
- 설계 선택은 `docs/decisions/NNN-제목.md`: 맥락, 고른 것, 대안, 트레이드오프, 실제 서비스라면

## 브랜치와 배포

Vercel 무료 플랜은 배포 횟수 한도가 있어서 배포를 묶는다.

- 기능 브랜치는 `develop`에서 따고, PR의 base도 `develop`이다. CI(`check`)는 PR마다 그대로 돈다
- Vercel은 `main`만 자동 배포한다(`apps/*/vercel.json`의 `git.deploymentEnabled`). 기능 브랜치·`develop` 푸시는 배포하지 않는다
- 배포가 필요하면 `develop` → `main` PR 하나를 열어 병합한다(**스쿼시가 아니라 병합 커밋**으로, `develop`이 `main`과 갈라지지 않게. 저장소 설정에서 병합 커밋을 허용해야 한다). 병합 직후 `/api/health`와 바뀐 경로를 확인한다
- DB 마이그레이션은 `main` 배포 **전에** 적용한다

## 커밋

- 형식은 Conventional Commits: `타입(범위): 설명`. 타입·범위는 영어, **설명과 본문은 한국어**. 코드 식별자·명령어·경로만 원래 표기
- 타입: `feat`(기능) `fix`(버그) `refactor`(동작 그대로 구조 변경) `test` `docs` `chore`(설정·의존성) `ci` `build` `perf`. 범위(선택): `api` `web` `catalog` `db` `e2e` `ci`
- 한 커밋에 한 의도. 제목은 한 줄(50자 안팎, 마침표 없음), 한 줄 띄우고 본문에 왜와 영향. 예: `fix(api): 토스 승인 응답 유실 시 조회로 이어서 반영` / 본문 `B4. 승인 호출이 타임아웃되면 재고를 복구하지 않고 같은 결제를 조회한다.`
- 관련 합격 기준 ID는 본문 첫 줄에 적는다. 위치만 바꾼 커밋은 `refactor`이고 본문에 "내용 변경 없음"
- AI가 함께 쓴 커밋은 `Co-Authored-By` 트레일러를 남긴다
- 포맷만 바뀐 커밋이 생기면 도구 설정이 잘못된 것이다. 설정을 고친다

## PR

- PR 제목은 커밋과 같은 형식(`feat(web): …`), 본문은 한국어. 브랜치 이름은 영어 소문자와 하이픈(`m2-toss-confirm`)
- PR 하나 = 합격 기준 한 묶음. 검토할 변경은 400줄 안팎(테스트·잠금 파일·순수 이동 제외). 넘으면 나눈다
- **위치 이동·이름 바꾸기와 내용 수정은 다른 PR**: 이동 PR은 내용이 그대로라 diff가 "이동"으로만 보여야 한다
- 본문은 템플릿(`.github/pull_request_template.md`)을 채운다. 화면 변경은 1280px·390px 스크린샷 필수
- 병합은 스쿼시, 제목이 곧 `main`의 커밋 제목이다
