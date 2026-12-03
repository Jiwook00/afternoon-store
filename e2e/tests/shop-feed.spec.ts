import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support/fixtures";

const account = "ohusangjeom.demo";
const repo = "https://github.com/Jiwook00/afternoon-store";
// 네 게시물 모두 같은 인사말이다. 한 글자도 바꾸지 않는다
const greeting =
  "안녕하세요, 자사몰 데모를 만든 김지욱입니다. 이곳까지 찾아와주셔서 감사합니다. 상품 등록부터 결제, 주문 처리까지 만들었습니다. 주문을 결제하고 관리자 화면에서 바로 확인해 볼 수 있습니다. 열심히 하겠습니다!";

function feed(page: Page): Locator {
  return page.getByRole("region", { name: "SNS", exact: true });
}
function tiles(page: Page): Locator {
  return feed(page).getByRole("button", { name: /^게시물: / });
}
function post(page: Page): Locator {
  return page.getByRole("dialog", { name: account });
}

/** 같은 출처가 아닌 링크 주소 */
async function externalLinks(page: Page, area: Locator): Promise<string[]> {
  const origin = new URL(page.url()).origin;
  const hrefs = await area
    .locator("a[href]")
    .evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).href));
  return [...new Set(hrefs.filter((href) => new URL(href).origin !== origin))];
}

test("F17 홈 SNS 게시물 → 대화상자 → 상품 보기 → 상품 상세", async ({
  page,
  check,
}) => {
  const logs: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "log") logs.push(message.text());
  });
  await page.goto("/");

  // 매장 블록 다음, 계정 이름(링크 없음)과 가상 계정 표시, 정사각형 4칸
  const area = feed(page);
  await expect(area.getByText(account)).toBeVisible();
  await expect(area.getByText("가상 계정")).toBeVisible();
  await expect(area.getByRole("link", { name: account })).toHaveCount(0);
  expect(
    await area.evaluate(
      (node) => (node.previousElementSibling as HTMLElement | null)?.id,
    ),
  ).toBe("store");
  await expect(tiles(page)).toHaveCount(4);
  for (const tile of await tiles(page).all()) {
    const box = await tile.boundingBox();
    expect(Math.abs((box?.width ?? 0) - (box?.height ?? 1))).toBeLessThan(2);
    await expect(tile).toHaveText("");
  }
  // 가짜 반응(좋아요·댓글·팔로워)이 없다
  await expect(area.getByText(/좋아요|댓글|팔로워/)).toHaveCount(0);
  await area.scrollIntoViewIfNeeded();
  await check(page, "home-feed");

  // 상품이 연결된 게시물
  const levels = tiles(page).nth(1);
  await levels.click();
  const dialog = post(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(greeting, { exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "더 보기" })).toHaveCount(0);
  await expect(dialog.getByText("가상 계정")).toBeVisible();
  await expect(
    dialog.getByRole("link", { name: "관리자 화면" }),
  ).toHaveAttribute("href", "/admin.html");
  await expect(dialog.getByRole("link", { name: "코드 보기" })).toHaveAttribute(
    "href",
    repo,
  );
  await expect(dialog.getByText("#UjiHours #말차 #진하기")).toBeVisible();
  await expect(dialog.locator('time[datetime="2026-11-27"]')).toBeVisible();
  await expect(dialog.getByText("말차 파우더 30g")).toBeVisible();
  await expect(dialog.getByRole("link", { name: account })).toHaveCount(0);
  // 열려 있는 동안 뒤 페이지는 스크롤되지 않는다
  expect(
    await page.evaluate(
      () => getComputedStyle(document.documentElement).overflow,
    ),
  ).toBe("hidden");
  expect(await externalLinks(page, area)).toEqual([]);
  expect(await externalLinks(page, dialog)).toEqual([repo]);
  await check(page, "post-product");

  // Esc로 닫으면 누른 칸으로 포커스가 돌아온다
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(levels).toBeFocused();

  // 상품이 없는 게시물(매장 외관)은 상품 줄이 없고, 닫기 버튼으로 닫는다
  const front = tiles(page).first();
  await front.click();
  await expect(dialog.getByText(greeting, { exact: true })).toBeVisible();
  await expect(dialog.getByRole("link", { name: "상품 보기" })).toHaveCount(0);
  await check(page, "post-store-front");
  await dialog.getByRole("button", { name: "닫기" }).click();
  await expect(dialog).toBeHidden();
  await expect(front).toBeFocused();
  // 잠금 해제는 dialog의 close 이벤트(한 틱 뒤)에서 일어난다
  await expect
    .poll(() =>
      page.evaluate(() => getComputedStyle(document.documentElement).overflow),
    )
    .not.toBe("hidden");

  // 상품 보기 → 대화상자가 닫히고 그 상품 상세
  await levels.click();
  await dialog.getByRole("link", { name: "상품 보기" }).click();
  await expect(page).toHaveURL(/#product\/matcha-powder$/);
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("heading", { level: 1, name: "말차 파우더 30g" }),
  ).toBeVisible();
  await check(page, "post-to-product");

  // 상점을 열 때 콘솔에 인사 한 줄을 한 번 남긴다
  expect(
    logs.filter((text) => text.startsWith("오후상점을 만든 김지욱입니다.")),
  ).toEqual([`오후상점을 만든 김지욱입니다.\n코드와 설계 기록: ${repo}`]);

  // 푸터의 'SNS'는 홈의 SNS 블록으로 간다
  await page
    .getByRole("contentinfo")
    .getByRole("link", { name: "SNS", exact: true })
    .click();
  await expect(page).toHaveURL(/#sns$/);
  await expect(feed(page)).toBeInViewport();
});

test("F17 연결 상품이 숨김이면 상품 줄만 빠지고 게시물은 그대로다", async ({
  page,
  check,
}) => {
  // MD가 선물 틴 3종을 숨김으로 바꾼 상태
  await page.route("**/api/shop/view/stock", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { sales: Record<string, string> };
    body.sales["tea-gift"] = "숨김";
    await route.fulfill({ response, json: body });
  });
  await page.goto("/");
  await expect(tiles(page)).toHaveCount(4);
  await tiles(page).nth(3).click();
  const dialog = post(page);
  await expect(dialog.getByText(greeting, { exact: true })).toBeVisible();
  await expect(dialog.getByText("#CeylonDay #홍차선물")).toBeVisible();
  await expect(dialog.getByRole("link", { name: "상품 보기" })).toHaveCount(0);
  await expect(dialog.getByText("실론 홍차 선물 틴 3종")).toHaveCount(0);
  await check(page, "post-hidden-product");

  // 바깥(배경)을 누르면 닫힌다. 390px은 대화상자가 화면 전체라 바깥이 없다
  if (test.info().project.name === "desktop") {
    await page.mouse.click(2, 2);
    await expect(dialog).toBeHidden();
    await expect(tiles(page).nth(3)).toBeFocused();
  }
});
