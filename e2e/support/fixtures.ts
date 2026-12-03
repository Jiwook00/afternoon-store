// 모든 흐름이 같이 쓰는 검사. 매 단계마다 가로 스크롤·깨진 이미지·콘솔 오류를 보고 스크린샷을 남긴다.
import {
  expect,
  test as base,
  type BrowserContext,
  type Page,
  type Response,
} from "@playwright/test";

/** 응답 하나를 `401 GET /api/admin/session`처럼 적는다 */
function describe(response: Response): string {
  const { pathname } = new URL(response.url());
  return `${String(response.status())} ${response.request().method()} ${pathname}`;
}

/** 같은 출처 응답 중 일부러 4xx를 받는 요청. 관리자 화면은 열 때 로그인 여부를 먼저 묻는다 */
const alwaysExpected = ["401 GET /api/admin/session", ...pendingPhotos()];

/**
 * 아직 파일이 없는 사진. 화면은 404를 받으면 바탕색 판을 남긴다(사진 없음은 F16 테스트가 따로 지킨다).
 * 사진을 넣는 PR이 여기서 그 경로를 지운다. 비면 이 함수도 지운다
 */
function pendingPhotos(): string[] {
  return [
    "/img/stores/uji-hours-tea-house-front.jpg",
    "/img/stores/uji-hours-tea-house-front-m.jpg",
    "/img/feed/store-front.jpg",
    "/img/feed/matcha-levels.jpg",
    "/img/feed/pound-butter.jpg",
    "/img/feed/gift-tins.jpg",
  ].map((path) => `404 GET ${path}`);
}

/** 컨텍스트 안의 모든 탭에서 생기는 오류를 모은다 */
class Watch {
  readonly problems: string[] = [];

  constructor(context: BrowserContext, expected: readonly string[]) {
    const attach = (page: Page) => {
      page.on("console", (message) => {
        // 4xx·5xx 응답은 아래 response 검사가 허용 목록과 대조한다
        if (
          message.type() === "error" &&
          !message.text().startsWith("Failed to load resource")
        ) {
          this.problems.push(`콘솔 오류: ${message.text()}`);
        }
      });
      page.on("pageerror", (error) => {
        this.problems.push(`페이지 오류: ${error.message}`);
      });
      page.on("response", (response) => {
        const own =
          new URL(response.url()).origin === new URL(page.url()).origin;
        if (
          own &&
          response.status() >= 400 &&
          !expected.includes(describe(response))
        ) {
          this.problems.push(
            `${String(response.status())} ${response.request().method()} ${response.url()}`,
          );
        }
      });
    };
    for (const page of context.pages()) attach(page);
    context.on("page", attach);
  }
}

/** 문서 끝까지 내려가며 lazy 이미지를 모두 불러온 뒤 맨 위로 돌아온다 */
async function loadEveryImage(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (let y = 0; y <= document.body.scrollHeight; y += window.innerHeight) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    await Promise.race([
      Promise.all(
        [...document.images].map((image) =>
          image.complete
            ? Promise.resolve()
            : new Promise((resolve) => {
                image.onload = image.onerror = resolve;
              }),
        ),
      ),
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]);
    window.scrollTo(0, 0);
  });
}

function randomIp(): string {
  const part = () => String(1 + Math.floor(Math.random() * 253));
  return `10.${part()}.${part()}.${part()}`;
}

export type Check = (page: Page, label: string) => Promise<void>;

export const test = base.extend<{
  check: Check;
  /** 이 테스트가 일부러 일으키는 실패 응답(`401 POST /api/admin/verify`) */
  allowedFailures: string[];
}>({
  allowedFailures: [[], { option: true }],
  // 쓰기 요청 속도 제한은 접속자 IP별이다. 테스트마다 다른 IP로 보여 서로 영향을 주지 않게 한다.
  // 헤더는 우리 API 요청에만 붙인다(외부 글꼴 요청에 붙으면 CORS 사전 요청이 막힌다)
  context: async ({ context }, use) => {
    const ip = randomIp();
    await context.route("**/api/**", (route) =>
      route.continue({
        headers: { ...route.request().headers(), "x-vercel-forwarded-for": ip },
      }),
    );
    await use(context);
  },
  check: async ({ context, allowedFailures }, use, testInfo) => {
    const watch = new Watch(context, [...alwaysExpected, ...allowedFailures]);
    let step = 0;
    await use(async (page, label) => {
      step += 1;
      const name = `${String(step).padStart(2, "0")}-${label}`;
      await loadEveryImage(page);

      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(
        overflow,
        `${name}: 가로 스크롤 ${String(overflow)}px`,
      ).toBeLessThanOrEqual(0);

      const broken = await page.evaluate(() =>
        [...document.images]
          .filter((image) => image.complete && image.naturalWidth === 0)
          .map((image) => image.src),
      );
      expect(broken, `${name}: 깨진 이미지`).toEqual([]);
      expect(watch.problems, `${name}: 콘솔·네트워크 오류`).toEqual([]);

      await testInfo.attach(name, {
        body: await page.screenshot({ fullPage: true }),
        contentType: "image/png",
      });
    });
  },
});

export { expect };
