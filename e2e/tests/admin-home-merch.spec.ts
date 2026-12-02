import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures";
import { signIn } from "../support/flows";

const DEFAULT_LAYOUT = ["sets", "brands", "gift", "all"];

/** 상점 홈 영역의 위에서부터 순서 */
const homeLayout = (root: Page | ReturnType<Page["frameLocator"]>) => () =>
  root
    .locator("main [data-home]")
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-home")),
    );
/** 첫 번째 한 상에 담긴 상품 링크 순서 */
const firstSetItems = (root: Page | ReturnType<Page["frameLocator"]>) => () =>
  root
    .locator("#sets .set")
    .first()
    .locator(".setItems a")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")));

async function openHomeMerch(admin: Page) {
  await admin.goto("/admin.html");
  await signIn(admin, "MD");
  await admin.getByRole("button", { name: "홈 편성", exact: true }).click();
  const preview = admin.frameLocator('iframe[title^="상점 홈 미리보기"]');
  await expect(preview.locator(".hero h1")).toHaveText("말차와 얼 그레이");
  return preview;
}

test("F14 배너·한 상 구성과 순서·홈 영역 순서를 미리보기로 확인하고 ‘홈 편성 저장’ 뒤 열린 상점 홈이 새로고침 없이 바뀐다", async ({
  context,
  page,
  check,
}) => {
  // 상점 탭: 기본 홈을 열어 둔다
  await page.goto("/");
  await expect(page.locator(".hero h1")).toHaveText("말차와 얼 그레이");
  await expect(page.locator(".hero a.more")).toHaveAttribute("href", "#sets");
  await expect.poll(homeLayout(page)).toEqual(DEFAULT_LAYOUT);
  await page.evaluate(() => {
    document.body.dataset.opened = "yes";
  });

  const admin = await context.newPage();
  const preview = await openHomeMerch(admin);

  // 1. 배너: 문구·준비된 이미지·연결 상품
  await expect(admin.getByRole("tab", { name: /^배너/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await admin
    .getByRole("textbox", { name: /^배너 제목/ })
    .fill("버터를 바르는 오후");
  await admin
    .getByRole("textbox", { name: /^배너 소개/ })
    .fill("르 블랑 발효 버터를 파운드에 얇게");
  await admin.getByRole("radio", { name: /Le Blanc 브랜드 사진/ }).check();
  await admin
    .getByRole("combobox", { name: "연결 상품" })
    .selectOption({ label: "발효 버터 250g" });
  await expect(preview.locator(".hero h1")).toHaveText("버터를 바르는 오후");
  await expect(preview.locator(".hero a.more")).toHaveAttribute(
    "href",
    "#product/butter",
  );

  // 2. 첫 한 상: 딸기 프리저브를 더 담고, 얼 그레이를 키보드로 맨 앞으로
  await admin.getByRole("tab", { name: /^오늘의 오후 한 상/ }).click();
  const firstSet = admin.locator("fieldset.merchSet").first();
  await firstSet.getByText(/상품 더 고르기/).click();
  await firstSet.getByRole("checkbox", { name: /^딸기 프리저브 120g/ }).check();
  await firstSet
    .getByRole("button", { name: "얼 그레이 · 티백 10개 위로" })
    .focus();
  await admin.keyboard.press("Enter");
  await expect
    .poll(firstSetItems(preview))
    .toEqual(["#product/tea", "#product/matcha-financier", "#product/jam"]);

  // 3. 홈 영역 순서: 키보드로 브랜드를 한 상 위로
  await admin.getByRole("tab", { name: /^홈 영역 순서/ }).click();
  await admin.getByRole("button", { name: "브랜드 위로" }).focus();
  await admin.keyboard.press("Enter");
  await expect
    .poll(homeLayout(preview))
    .toEqual(["brands", "sets", "gift", "all"]);

  // 저장 전: 변경 요약이 있고, 열린 상점은 그대로다
  const summary = admin.locator(".merchSave");
  await expect(summary).toContainText(
    "배너 연결: 오늘의 오후 한 상 → 발효 버터 250g",
  );
  await expect(summary).toContainText(
    "홈 영역 순서: 오늘의 오후 한 상, 브랜드, 선물하기 좋은, 전체 상품 → 브랜드, 오늘의 오후 한 상, 선물하기 좋은, 전체 상품",
  );
  await expect(page.locator(".hero h1")).toHaveText("말차와 얼 그레이");
  await expect.poll(homeLayout(page)).toEqual(DEFAULT_LAYOUT);
  await check(admin, "admin-draft");

  // 키보드로 저장한다. 결과는 같은 편집 위치(홈 영역 순서)에 보인다
  await admin.getByRole("button", { name: "홈 편성 저장" }).focus();
  await admin.keyboard.press("Enter");
  const result = summary.getByRole("status");
  await expect(result).toContainText("3건을 저장했습니다");
  await expect(result).toContainText("배너 제목");
  await expect(
    admin.getByRole("tab", { name: /^홈 영역 순서/ }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    admin.getByRole("button", { name: "홈 편성 저장" }),
  ).toBeDisabled();
  await check(admin, "admin-saved");

  // 열린 상점 탭: 새로고침 없이 배너 목적지와 두 종류의 순서가 바뀐다
  await expect(page.locator(".hero h1")).toHaveText("버터를 바르는 오후");
  await expect(page.locator(".hero a.more")).toHaveAttribute(
    "href",
    "#product/butter",
  );
  await expect
    .poll(homeLayout(page))
    .toEqual(["brands", "sets", "gift", "all"]);
  await expect
    .poll(firstSetItems(page))
    .toEqual(["#product/tea", "#product/matcha-financier", "#product/jam"]);
  await expect(page.locator("body")).toHaveAttribute("data-opened", "yes");
  await check(page, "shop-home-saved");
  await page.locator(".hero a.more").click();
  await expect(
    page.getByRole("heading", { level: 1, name: "발효 버터 250g" }),
  ).toBeVisible();

  // 새 체험을 시작하면 열린 상점·관리자 탭이 모두 기본 홈 편성으로 돌아간다(F7)
  await page.goto("/");
  await admin.getByRole("button", { name: "새 체험 시작" }).click();
  await admin
    .getByRole("group", { name: "체험을 처음 상태로 되돌릴까요?" })
    .getByRole("button", { name: "처음부터 다시 시작" })
    .click();
  await expect(admin.getByText("체험 계정 선택")).toBeVisible();
  await expect(page.locator(".hero h1")).toHaveText("말차와 얼 그레이");
  await expect(page.locator(".hero a.more")).toHaveAttribute("href", "#sets");
  await expect.poll(homeLayout(page)).toEqual(DEFAULT_LAYOUT);
  await check(page, "shop-fresh");
});

test.describe("F14 저장 실패와 되돌리기", () => {
  test.use({ allowedFailures: ["500 POST /api/admin/merch"] });

  test("F14 저장 중에는 다시 보낼 수 없고, 실패하면 초안을 지키며 상점은 마지막 저장값이다. 취소와 기본값 복구", async ({
    context,
    page,
    check,
  }) => {
    await page.goto("/");
    await expect(page.locator(".hero h1")).toHaveText("말차와 얼 그레이");
    const admin = await context.newPage();
    const preview = await openHomeMerch(admin);
    const title = admin.getByRole("textbox", { name: /^배너 제목/ });
    const saveButton = admin.getByRole("button", {
      name: /홈 편성 저장|저장 중/,
    });

    await title.fill("실패해도 남는 문구");
    await expect(preview.locator(".hero h1")).toHaveText("실패해도 남는 문구");

    // 서버가 늦게 실패한다. 기다리는 동안 다시 눌러도 요청은 하나다
    let posts = 0;
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await admin.route("**/api/admin/merch", async (route) => {
      posts += 1;
      await gate;
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ message: "잠시 후 다시 시도해 주세요." }),
      });
    });
    await saveButton.click();
    await expect(saveButton).toHaveText("저장 중…");
    await expect(saveButton).toBeDisabled();
    await saveButton.dispatchEvent("click");
    release();
    await expect(admin.getByText(/처리하지 못했습니다/)).toBeVisible();
    expect(posts).toBe(1);
    await expect(title).toHaveValue("실패해도 남는 문구");
    await expect(preview.locator(".hero h1")).toHaveText("실패해도 남는 문구");
    await expect(saveButton).toHaveText("홈 편성 저장");
    await expect(saveButton).toBeEnabled();
    await expect(page.locator(".hero h1")).toHaveText("말차와 얼 그레이");
    await check(admin, "admin-save-failed");
    await admin.unroute("**/api/admin/merch");

    // 변경 취소: 마지막 저장값(기본 배너)으로 돌아온다
    await admin.getByRole("button", { name: "변경 취소" }).click();
    await expect(title).toHaveValue("말차와 얼 그레이");
    await expect(preview.locator(".hero h1")).toHaveText("말차와 얼 그레이");

    // 배너와 영역 순서를 저장한 뒤 하나씩 기본값으로 되돌린다
    await title.fill("되돌릴 배너");
    await admin.getByRole("tab", { name: /^홈 영역 순서/ }).click();
    await admin.getByRole("button", { name: "전체 상품 위로" }).click();
    await saveButton.click();
    await expect(admin.locator(".merchSave").getByRole("status")).toContainText(
      "2건을 저장했습니다",
    );
    await expect(page.locator(".hero h1")).toHaveText("되돌릴 배너");
    await expect
      .poll(homeLayout(page))
      .toEqual(["sets", "brands", "all", "gift"]);

    await admin
      .getByRole("button", { name: "홈 영역 순서 기본값으로" })
      .click();
    await expect.poll(homeLayout(page)).toEqual(DEFAULT_LAYOUT);
    await expect(page.locator(".hero h1")).toHaveText("되돌릴 배너");
    await admin.getByRole("tab", { name: /^배너/ }).click();
    await admin.getByRole("button", { name: "배너 기본값으로" }).click();
    await expect(page.locator(".hero h1")).toHaveText("말차와 얼 그레이");
    await expect(page.locator(".hero a.more")).toHaveAttribute("href", "#sets");
    await expect(title).toHaveValue("말차와 얼 그레이");
    await check(page, "shop-home-default");
  });
});
