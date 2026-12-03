import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support/fixtures";

const virtualStore = "가상 매장 · 방문할 수 없습니다";
const storeName = "Uji Hours 티 하우스";

/** 실제 주소·지도·전화번호처럼 찾아갈 수 있는 정보가 없다 */
async function expectNoRealPlace(area: Locator): Promise<void> {
  const text = await area.innerText();
  expect(text).not.toMatch(/\d{2,4}-\d{3,4}-\d{4}/); // 전화번호
  expect(text).not.toMatch(/[시구동로길]\s?\d+(-\d+)?(번지)?\b/); // 주소 번지
  expect(text).not.toMatch(/오시는 길|길찾기|지도 보기/);
  await expect(
    area.locator('a[href*="map"], iframe, a[href^="tel:"]'),
  ).toHaveCount(0);
}

function storeBlock(page: Page): Locator {
  return page.getByRole("region", { name: "매장", exact: true });
}

test("F16 홈 매장 블록 → 매장 페이지 → 브랜드관 → 매장 한 줄 → 매장 페이지", async ({
  page,
  check,
}) => {
  await page.goto("/");
  const block = storeBlock(page);
  await expect(
    block.getByRole("heading", { name: "매장", exact: true }),
  ).toBeVisible();
  await expect(block.getByText("1곳")).toBeVisible();
  await expect(block.getByText(virtualStore)).toBeVisible();
  await expect(block.getByRole("heading", { name: storeName })).toBeVisible();
  await expect(block.getByText("Uji Hours · 말차 디저트")).toBeVisible();
  await expect(
    block.getByText(
      "Uji Hours 단독 매장. 웹과 같은 상품 3가지, 안쪽에 말차 바",
    ),
  ).toBeVisible();
  await expect(block.getByText("매일 11:00~20:00")).toBeVisible();
  await expectNoRealPlace(block);

  // 편성 영역(기본 순서의 마지막은 전체 상품) 바로 다음에 온다. 편성 대상은 아니다
  expect(
    await block.evaluate(
      (node) =>
        (node.previousElementSibling as HTMLElement | null)?.dataset.home,
    ),
  ).toBe("all");
  await expect(block).not.toHaveAttribute("data-home");

  await block.scrollIntoViewIfNeeded();
  await check(page, "home-store");

  await block.getByRole("link", { name: "매장 안내 보기" }).click();
  await expect(page).toHaveURL(/#stores$/);
  await expect(page).toHaveTitle(`${storeName} · 오후상점`);
  const crumbs = page.getByRole("navigation", { name: "위치" });
  await expect(crumbs).toHaveText(
    /오후상점\s*\/?\s*매장\s*\/?\s*Uji Hours 티 하우스/,
  );
  await expect(
    page.getByRole("heading", { level: 1, name: storeName }),
  ).toBeVisible();
  await expect(page.locator("main").getByText(virtualStore)).toBeVisible();

  // 읽는 순서: 외관 → 가상 매장 표시 → 이름 → 매장 소개 → 운영 시간 → 브랜드 소개 → 내부 사진
  const parts = await page
    .locator("[data-store-part]")
    .evaluateAll((nodes) =>
      nodes.map((n) => n.getAttribute("data-store-part")),
    );
  expect(parts).toEqual([
    "front",
    "virtual",
    "name",
    "intro",
    "hours",
    "brand",
    "inside",
  ]);
  await expect(
    page.getByText(
      "Uji Hours 상품만 두는 단독 매장입니다. 입구 쪽 선반에 웹과 같은 상품 3가지(말차 휘낭시에 4개입, 말차 바움쿠헨 3개입, 말차 파우더 30g)를 두고, 안쪽에 말차를 마실 수 있는 바가 있습니다. 주소·지도·전화번호는 없습니다.",
    ),
  ).toBeVisible();
  await expect(
    page.locator('[data-store-part="hours"]').getByText("매일 11:00~20:00"),
  ).toBeVisible();

  // 브랜드 소개는 브랜드관 문구 그대로다
  const about = page.locator('[data-store-part="brand"]');
  await expect(about.getByText("말차의 진하기를 고르는 시간")).toBeVisible();
  await expect(about.getByText("교토 우지 말차")).toBeVisible();
  await expectNoRealPlace(page.locator("main"));
  await check(page, "stores");

  await about.getByRole("link", { name: "Uji Hours 브랜드관 보기" }).click();
  await expect(page).toHaveURL(/#brand\/uji-hours$/);
  const line = page.locator(".brandWorld").getByRole("link", {
    name: /Uji Hours 티 하우스.*가상 매장.*매장 안내/,
  });
  await expect(line).toBeVisible();
  await check(page, "brand-with-store");

  await line.click();
  await expect(page).toHaveURL(/#stores$/);
  await expect(
    page.getByRole("heading", { level: 1, name: storeName }),
  ).toBeVisible();

  // 푸터의 '매장'도 같은 페이지로 간다
  await expect(
    page
      .getByRole("contentinfo")
      .getByRole("link", { name: "매장", exact: true }),
  ).toHaveAttribute("href", "#stores");
});

test("F16 매장이 없는 브랜드관에는 매장 한 줄이 없다", async ({
  page,
  check,
}) => {
  for (const id of ["le-blanc", "ceylon-day", "afternoon-bake"]) {
    await page.goto(`/#brand/${id}`);
    await expect(page.locator(".brandWorld h1")).toBeVisible();
    await expect(page.locator('main a[href="#stores"]')).toHaveCount(0);
    await expect(page.getByText("가상 매장")).toHaveCount(0);
    await check(page, `brand-without-store-${id}`);
  }
});

test.describe("사진 없음", () => {
  // 이 테스트는 매장 사진 요청을 모두 404로 막는다
  test.use({
    allowedFailures: [
      "404 GET /img/stores/uji-hours-tea-house.jpg",
      "404 GET /img/stores/uji-hours-tea-house-m.jpg",
      "404 GET /img/stores/uji-hours-tea-house-front.jpg",
      "404 GET /img/stores/uji-hours-tea-house-front-m.jpg",
    ],
  });
  test("F16 매장 사진이 없어도 바탕색 판으로 깨지지 않는다", async ({
    page,
    check,
  }) => {
    await page.route("**/img/stores/**", (route) =>
      route.fulfill({ status: 404, body: "" }),
    );
    await page.goto("/");
    const plate = storeBlock(page).locator('[data-store-part="front"]');
    await expect(plate).toBeVisible();
    await expect(plate.locator("img")).toHaveCount(0);
    expect((await plate.boundingBox())?.height ?? 0).toBeGreaterThan(150);
    await check(page, "home-store-without-photo");

    await page.goto("/#stores");
    await expect(
      page.getByRole("heading", { level: 1, name: storeName }),
    ).toBeVisible();
    for (const part of ["front", "inside"]) {
      const area = page.locator(`[data-store-part="${part}"]`);
      await expect(area).toBeVisible();
      await expect(area.locator("img")).toHaveCount(0);
      expect((await area.boundingBox())?.height ?? 0).toBeGreaterThan(150);
    }
    await check(page, "stores-without-photo");
  });
});
