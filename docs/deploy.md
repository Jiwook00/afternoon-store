# 배포 기록

## 구성 (2026-12-02)

| 항목      | 값                                                                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 공개 주소 | `https://shop.dwook.co` (Cloudflare DNS, CNAME → Vercel, 프록시 끔)                                                                         |
| 화면      | Vercel `afternoon-store-web` (Root `apps/web`, Vite, 정적). `/api/*`를 `api`로 외부 rewrite                                                 |
| API       | Vercel `afternoon-store-api`, 기본 주소 `afternoon-store-api-psi.vercel.app` (Root `apps/api`, NestJS 함수 하나, 지역 `icn1` 서울, Node 22) |
| DB        | Supabase Free, 서울 `ap-northeast-2`, PostgreSQL 17.12. 함수는 트랜잭션 풀러(6543), 마이그레이션은 세션 풀러(5432)                          |
| 플랜      | Vercel Hobby, Supabase Free (0원)                                                                                                           |

- 함수 환경 변수(Production): `DATABASE_URL`(트랜잭션 풀러), `DATABASE_CA_CERT`(Supabase CA, 인증서 검증 TLS), `CRON_SECRET`(정리 크론 호출 권한. 없으면 정리 경로는 503)
- Supabase Data API는 끔. 모든 테이블은 RLS 켜짐·정책 없음(서버는 소유자로 붙는다)
- Vercel 배포 보호: Standard(미리보기만 보호, 프로덕션 도메인은 공개)
- 마이그레이션: `MIGRATION_DATABASE_URL`(세션 풀러)·`DATABASE_CA_CERT`를 주고 `npm run db:migrate`. `db/migrations`의 파일을 순서대로 적용한다. 새 코드를 배포하기 전에 먼저 적용한다(새 칸·새 테이블만 더하는 마이그레이션이라 배포 중인 코드에는 영향이 없다)

## 실측 (2026-12-02, `https://shop.dwook.co`)

문서만으로 확신하지 못한 플랫폼 동작을 공개 주소에서 쟀다. 측정에는 임시 경로를 썼고, 측정을 마친 뒤 코드에서 지웠다.

| #   | 무엇을                        | 결과                                                                                                                                                                                          | 판단                                                                                                            |
| --- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1   | 프록시를 거친 관리자 쿠키     | `Set-Cookie: …; Path=/api/admin; HttpOnly; Secure; SameSite=Strict`가 그대로 도착. 다음 `/api/admin/*` 요청에 실림(curl, Orca 내장 브라우저 둘 다). 브라우저 JS에서는 보이지 않음(`HttpOnly`) | **통과.** 관리자 인증은 같은 출처 쿠키 설계대로 간다                                                            |
| 2   | 접속자 IP 헤더                | `x-forwarded-for`·`x-real-ip`·`x-vercel-forwarded-for` 셋 다 실제 접속자 IP 하나. 요청에 가짜 값을 넣어도 Vercel이 덮어씀(화면 주소·API 주소 둘 다). 소켓 주소는 `127.0.0.1`                  | 속도 제한 키는 `x-vercel-forwarded-for`(Vercel이 붙이는 헤더). Express `trust proxy`나 `req.ip`에 기대지 않는다 |
| 3   | 100초 응답(프록시 한도 120초) | 화면 주소 경유 임시 대기 경로 `s=100` → 200, 100.7초. `s=115` → 200, 115.2초. 끊기지 않음                                                                                                     | **통과.** 토스 최악 대기 경로(약 95초)가 들어간다. 여유는 약 25초라 대기 시간을 늘리면 B8로 같이 본다           |
| 4   | 함수 ↔ DB 시간(서울 ↔ 서울)   | 새 연결 확보 약 35ms, 이미 연 연결은 0.1ms. `select 1` 왕복 중앙값 약 4ms(3.7~4.4ms, 10회 × 3번). 바깥(서울 가정망)에서 본 `/api/health` 전체 66~190ms                                        | 샘플 주문 생성(쿼리 40여 번)도 DB 시간 약 0.2초로 예상. 지역 분리 걱정은 해소                                   |

- 차가운 시작은 이번에 따로 재지 못했다(측정 시점에 이미 인스턴스가 떠 있었다). G5(공개 주소 첫 요청)에서 잰다
- `x-vercel-id`가 화면 주소 경유 시 `icn1:icn1::…`, API 주소 직접 시 `icn1::…`로 보여 rewrite도 서울 엣지에서 처리된다

## 첫 배포에서 막힌 것

| 증상                                                                 | 원인                                                                        | 고친 곳  |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------- | -------- |
| 설치 단계 `husky: command not found` (web·api)                       | 루트 `prepare`가 husky를 바로 부름                                          | #7       |
| api 빌드 `TS7016: Could not find a declaration file for module 'pg'` | api가 쓰는 타입(`@types/pg` 등)이 루트에만 있음                             | #7       |
| 처음 빌드 `EBADENGINE`                                               | Vercel 프로젝트 기본 Node가 26. `engines`(22)와 맞게 프로젝트 설정을 22.x로 | 대시보드 |

## 정리 크론

- `apps/api/vercel.json`의 크론이 매일 19:00 UTC(한국 04:00 전후, Hobby는 ±59분)에 `GET /api/internal/cleanup`을 부른다. Vercel이 `CRON_SECRET` 환경 변수를 `Authorization: Bearer` 헤더로 붙인다
- 7일 지난 체험 공간, 만료된 관리자 세션, 지난 열람 기록·속도 제한 카운터를 지운다. 이 호출이 매일 DB를 건드려 Supabase 무료 플랜의 휴면도 막는다(실제로 막는지는 제출 뒤 관찰한다)
- 수동 확인: `curl -H "Authorization: Bearer $CRON_SECRET" https://<api 주소>/api/internal/cleanup` → 지운 개수 JSON. 헤더가 없거나 틀리면 401
