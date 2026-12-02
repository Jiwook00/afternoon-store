import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures";

const storeUrl = /#store\/uji-hours-tea-house$/;
const virtualStore = "가상 매장 · 방문할 수 없습니다";

// 매장 사진은 따로 만든다. 들어오기 전에는 사진 요청이 404이고 화면은 바탕색 판을 보여 준다.
// 사진이 들어오면 이 허용은 쓰이지 않는다(사진이 없는 화면은 아래 '사진 없음' 테스트가 지킨다)
test.use({
  allowedFailures: [
    "404 GET /img/stores/uji-hours-tea-house.jpg",
    "404 GET /img/stores/uji-hours-tea-house-m.jpg",
  ],
});

/** 문서에 실제 주소·지도·전화번호처럼 찾아갈 수 있는 정보가 없다 */
async function expectNoRealPlace(page: Page): Promise<void> {
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/\d{2,4}-\d{3,4}-\d{4}/); // 전화번호
  expect(text).not.toMatch(/[시구동로길]\s?\d+(-\d+)?(번지)?\b/); // 주소 번지
  expect(text).not.toMatch(/오시는 길|길찾기|지도 보기/);
  await expect(
    page.locator('main a[href*="map"], main iframe, main a[href^="tel:"]'),
  ).toHaveCount(0);
}

test("F16 Uji Hours 브랜드관의 매장 영역에서 매장 페이지로 갔다가 돌아온다", async ({
  page,
  check,
}) => {
  await page.goto("/#brand/uji-hours");
  const area = page.getByRole("region", { name: "매장에서" });
  await expect(area).toBeVisible();
  await expect(area.getByText("Uji Hours 티 하우스")).toBeVisible();
  await expect(area.getByText(virtualStore)).toBeVisible();
  await expect(area.getByText("진하기 비교 시음")).toBeVisible();
  await expect(area.getByText("매장 픽업")).toBeVisible();
  await expectNoRealPlace(page);
  await check(page, "brand-with-store");

  await area.getByRole("link", { name: "매장 안내 보기" }).click();
  await expect(page).toHaveURL(storeUrl);
  await expect(page).toHaveTitle("Uji Hours 티 하우스 · 오후상점");
  await expect(
    page.getByRole("heading", { level: 1, name: "Uji Hours 티 하우스" }),
  ).toBeVisible();
  const crumbs = page.getByRole("navigation", { name: "위치" });
  await expect(crumbs.getByRole("link", { name: "Uji Hours" })).toHaveAttribute(
    "href",
    "#brand/uji-hours",
  );

  // 읽는 순서: 가상 매장 표시 → 사진 → 운영 시간 → 자리 안내 → 매장에서 하는 것 → 픽업·시음 예약 버튼
  const parts = await page
    .locator("[data-store-part]")
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-store-part")),
    );
  expect(parts).toEqual([
    "virtual",
    "photo",
    "hours",
    "spots",
    "activities",
    "actions",
  ]);
  await expect(page.getByText(virtualStore)).toBeVisible();

  const hours = page.getByRole("region", { name: "운영 시간" });
  await expect(hours.getByText("매일 11:00~20:00")).toBeVisible();
  await expect(hours.getByText("12:00~19:00")).toBeVisible();

  // 자리 안내는 이미지가 아니라 HTML 글자다
  const spots = page.getByRole("list", { name: "자리 안내" });
  await expect(spots.getByText("시음 바")).toBeVisible();
  await expect(spots.getByText("픽업 선반")).toBeVisible();

  const activities = page.getByRole("region", { name: "매장에서 하는 것" });
  await expect(
    activities.getByRole("heading", { name: "진하기 비교 시음" }),
  ).toBeVisible();
  await expect(activities.getByText("15분")).toBeVisible();
  await expect(
    activities.getByRole("heading", { name: "매장 픽업" }),
  ).toBeVisible();
  await expect(activities.getByText("말차 파우더 30g")).toBeVisible();

  // 매장 픽업 주문은 장바구니로 간다(F17). 시음 예약은 기능이 붙기 전까지 자리만 둔다
  await expect(
    page.getByRole("link", { name: "매장 픽업 주문" }),
  ).toHaveAttribute("href", "#cart");
  await expect(page.getByRole("button", { name: "시음 예약" })).toBeDisabled();
  await expect(page.getByText("준비 중")).toBeVisible();
  await expectNoRealPlace(page);
  await check(page, "store");

  // 상점 푸터에서도 같은 매장 페이지로 간다
  await expect(
    page.getByRole("contentinfo").getByRole("link", { name: "매장" }),
  ).toHaveAttribute("href", "#store/uji-hours-tea-house");

  await page.getByRole("link", { name: "Uji Hours 브랜드관 보기" }).click();
  await expect(page).toHaveURL(/#brand\/uji-hours$/);
  await expect(page.getByRole("region", { name: "매장에서" })).toBeVisible();
});

test("F16 매장에 자리가 없는 브랜드관에는 매장 영역이 없다", async ({
  page,
  check,
}) => {
  for (const id of ["le-blanc", "ceylon-day", "afternoon-bake"]) {
    await page.goto(`/#brand/${id}`);
    await expect(page.locator(".brandWorld h1")).toBeVisible();
    await expect(page.getByRole("region", { name: "매장에서" })).toHaveCount(0);
    await expect(page.getByText(virtualStore)).toHaveCount(0);
    await check(page, `brand-without-store-${id}`);
  }
});

test("F16 매장 사진이 없어도 바탕색 판으로 매장 페이지가 깨지지 않는다", async ({
  page,
  check,
}) => {
  await page.route("**/img/stores/**", (route) =>
    route.fulfill({ status: 404, body: "" }),
  );
  await page.goto("/#store/uji-hours-tea-house");
  const photo = page.locator('[data-store-part="photo"]');
  await expect(photo).toBeVisible();
  await expect(photo.locator("img")).toHaveCount(0);
  await expect(photo.getByText("Uji Hours 티 하우스")).toBeVisible();
  const box = await photo.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThan(200);
  await check(page, "store-without-photo");
});
