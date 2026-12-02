import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures";
import { signIn } from "../support/flows";

const DEFAULT_DETAIL = ["pairs", "story"];

/** 상품 상세에서 구매 영역 아래 영역의 위에서부터 순서 */
const detailOrder = (root: Page | ReturnType<Page["frameLocator"]>) => () =>
  root
    .locator("main [data-detail]")
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-detail")),
    );

async function openDetailMerch(admin: Page) {
  await admin.goto("/admin.html");
  await signIn(admin, "MD");
  await admin
    .getByRole("button", { name: "상품 상세 편성", exact: true })
    .click();
  return admin.frameLocator('iframe[title^="상품 상세 미리보기"]');
}

/** 상품 선택에서 고르고, 편집 머리와 미리보기가 그 상품이 될 때까지 기다린다 */
async function choose(
  admin: Page,
  preview: ReturnType<Page["frameLocator"]>,
  id: string,
  name: string,
) {
  await admin.getByRole("combobox", { name: "상품" }).selectOption(id);
  await expect(
    admin.getByRole("heading", { name: "편집 중: " + name }),
  ).toBeVisible();
  await expect(preview.getByRole("heading", { level: 1 })).toHaveText(name);
}

test("F15 상품을 골라 상세 영역 순서·표시를 미리보기로 확인하고 ‘이 상품 편성 저장’ 뒤 열린 그 상품 상세에만 새로고침 없이 반영된다", async ({
  context,
  page,
  check,
}) => {
  // 상점 탭: 발효 버터 상세를 열어 둔다
  await page.goto("/#product/butter");
  await expect(
    page.getByRole("heading", { level: 1, name: "발효 버터 250g" }),
  ).toBeVisible();
  await expect.poll(detailOrder(page)).toEqual(DEFAULT_DETAIL);
  await page.evaluate(() => {
    document.body.dataset.opened = "yes";
  });

  const admin = await context.newPage();
  const preview = await openDetailMerch(admin);
  await choose(admin, preview, "butter", "발효 버터 250g");
  await expect(
    admin.getByText("저장하지 않은 변경은 상품을 바꾸면 사라집니다"),
  ).toBeVisible();
  await expect.poll(detailOrder(preview)).toEqual(DEFAULT_DETAIL);

  // 키보드로 브랜드 이야기를 위로, 연결 상품 영역은 숨긴다
  await admin.getByRole("button", { name: "브랜드 이야기 위로" }).focus();
  await admin.keyboard.press("Enter");
  await expect.poll(detailOrder(preview)).toEqual(["story", "pairs"]);
  await admin
    .getByRole("checkbox", { name: "함께 곁들이면 좋은 표시" })
    .focus();
  await admin.keyboard.press("Space");
  await expect.poll(detailOrder(preview)).toEqual(["story"]);
  await expect(admin.locator(".detailRows")).toContainText(
    "함께 곁들이면 좋은 숨김",
  );
  await expect(preview.locator(".previewHidden")).toContainText(
    "숨긴 영역: 함께 곁들이면 좋은",
  );
  // 옵션·가격·구매 영역은 고정이다
  await expect(admin.locator(".detailRows")).toContainText(
    "사진·옵션·가격·구매 (고정)",
  );
  await expect(
    preview.getByRole("radiogroup", { name: "구성 선택" }),
  ).toBeVisible();
  await expect(preview.locator("#add")).toHaveText("장바구니에 담기");

  // 저장 전: 저장 대상과 변경 요약이 있고, 열린 상점은 그대로다
  const summary = admin.locator(".merchSave");
  await expect(summary).toContainText("저장 대상: 발효 버터 250g");
  await expect(summary).toContainText(
    "상세 영역: 함께 곁들이면 좋은, 브랜드 이야기 → 브랜드 이야기 (숨김: 함께 곁들이면 좋은)",
  );
  await expect.poll(detailOrder(page)).toEqual(DEFAULT_DETAIL);
  await check(admin, "admin-detail-draft");

  // 저장하지 않고 다른 상품을 고르면 묻는다. 계속 편집하면 초안이 남는다
  await admin.getByRole("combobox", { name: "상품" }).selectOption("jam");
  const ask = admin.getByRole("group", {
    name: /저장하지 않은 변경이 있습니다/,
  });
  await expect(ask).toContainText("딸기 프리저브 120g");
  await ask.getByRole("button", { name: "이 상품 계속 편집" }).click();
  await expect(
    admin.getByRole("heading", { name: "편집 중: 발효 버터 250g" }),
  ).toBeVisible();
  await expect(admin.getByRole("combobox", { name: "상품" })).toHaveValue(
    "butter",
  );
  await expect.poll(detailOrder(preview)).toEqual(["story"]);

  // 키보드로 저장한다. 같은 상품에 머무른다
  await admin.getByRole("button", { name: "이 상품 편성 저장" }).focus();
  await admin.keyboard.press("Enter");
  await expect(summary.getByRole("status")).toContainText(
    "발효 버터 250g 편성을 저장했습니다",
  );
  await expect(
    admin.getByRole("heading", { name: "편집 중: 발효 버터 250g" }),
  ).toBeVisible();
  await expect(
    admin.getByRole("button", { name: "이 상품 편성 저장" }),
  ).toBeDisabled();
  await check(admin, "admin-detail-saved");

  // 열린 상점 탭: 새로고침 없이 이 상품 상세만 바뀌고 숨김 표시는 상점에 없다
  await expect.poll(detailOrder(page)).toEqual(["story"]);
  await expect(page.locator(".previewHidden")).toHaveCount(0);
  await expect(page.locator("body")).toHaveAttribute("data-opened", "yes");
  await check(page, "shop-detail-saved");

  // 구매 영역은 그대로 쓴다: 가염을 골라 장바구니에 담는다(F1)
  await page.getByRole("radio", { name: /가염/ }).click();
  await page.getByRole("button", { name: "장바구니에 담기" }).click();
  await expect(page.locator("#feedback")).toContainText(
    "가염 1개를 담았습니다",
  );

  // 다른 상품 상세는 기존 배치다
  await page.goto("/#product/jam");
  await expect(
    page.getByRole("heading", { level: 1, name: "딸기 프리저브 120g" }),
  ).toBeVisible();
  await expect.poll(detailOrder(page)).toEqual(DEFAULT_DETAIL);

  // 새 체험을 시작하면 열린 상점 탭의 상세도 기본 배치다(F7)
  await page.goto("/#product/butter");
  await expect.poll(detailOrder(page)).toEqual(["story"]);
  await admin.getByRole("button", { name: "새 체험 시작" }).click();
  await admin
    .getByRole("group", { name: "체험을 처음 상태로 되돌릴까요?" })
    .getByRole("button", { name: "처음부터 다시 시작" })
    .click();
  await expect(admin.getByText("체험 계정 선택")).toBeVisible();
  await expect(page.locator(".hero h1")).toHaveText("말차와 얼 그레이");
  await page.goto("/#product/butter");
  await expect.poll(detailOrder(page)).toEqual(DEFAULT_DETAIL);
});

test.describe("F15 저장 실패와 되돌리기", () => {
  test.use({ allowedFailures: ["500 POST /api/admin/merch"] });

  test("F15 저장 중에는 다시 보낼 수 없고 실패하면 초안을 지킨다. 상품을 바꾸면 변경을 버리고, ‘이 상품 배치 되돌리기’는 그 상품만 기본값으로", async ({
    context,
    page,
    check,
  }) => {
    await page.goto("/#product/jam");
    await expect.poll(detailOrder(page)).toEqual(DEFAULT_DETAIL);
    const admin = await context.newPage();
    const preview = await openDetailMerch(admin);
    const saveButton = admin.getByRole("button", {
      name: /이 상품 편성 저장|저장 중/,
    });
    const result = admin.locator(".merchSave").getByRole("status");

    // 버터 파운드: 브랜드 이야기를 숨기고 저장해 둔다(되돌리기 뒤에도 남아야 한다)
    await choose(admin, preview, "cake", "버터 파운드 220g");
    await admin.getByRole("checkbox", { name: "브랜드 이야기 표시" }).uncheck();
    await saveButton.click();
    await expect(result).toContainText("버터 파운드 220g 편성을 저장했습니다");

    // 딸기 프리저브: 연결 상품에서 발효 버터를 빼고 브랜드 이야기를 위로
    await choose(admin, preview, "jam", "딸기 프리저브 120g");
    await expect(preview.locator(".pairs .card")).toHaveCount(2);
    // 뺀 상품은 접힌 ‘더 고르기’ 목록으로 옮겨지므로 체크 상태를 다시 확인하지 않고 누르기만 한다
    await admin.getByRole("checkbox", { name: /^발효 버터 250g/ }).click();
    await admin.getByRole("button", { name: "브랜드 이야기 위로" }).click();
    await expect.poll(detailOrder(preview)).toEqual(["story", "pairs"]);
    await expect(preview.locator(".pairs .card")).toHaveCount(1);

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
    await expect(saveButton).toHaveText("이 상품 편성 저장");
    await expect(saveButton).toBeEnabled();
    await expect.poll(detailOrder(preview)).toEqual(["story", "pairs"]);
    await expect(preview.locator(".pairs .card")).toHaveCount(1);
    await expect.poll(detailOrder(page)).toEqual(DEFAULT_DETAIL);
    await expect(page.locator(".pairs .card")).toHaveCount(2);
    await check(admin, "admin-detail-save-failed");
    await admin.unroute("**/api/admin/merch");

    // 저장하고, 열린 상점의 딸기 프리저브 상세가 바뀐다
    await saveButton.click();
    await expect(result).toContainText(
      "딸기 프리저브 120g 편성을 저장했습니다",
    );
    await expect.poll(detailOrder(page)).toEqual(["story", "pairs"]);
    await expect(page.locator(".pairs .card")).toHaveCount(1);

    // 저장하지 않은 변경을 두고 상품을 바꾸면, 변경을 버리고 이동할 수 있다
    await admin.getByRole("button", { name: "브랜드 이야기 아래로" }).click();
    await admin.getByRole("combobox", { name: "상품" }).selectOption("butter");
    await admin
      .getByRole("group", { name: /저장하지 않은 변경이 있습니다/ })
      .getByRole("button", { name: "변경 버리고 이동" })
      .click();
    await expect(
      admin.getByRole("heading", { name: "편집 중: 발효 버터 250g" }),
    ).toBeVisible();
    await expect(preview.getByRole("heading", { level: 1 })).toHaveText(
      "발효 버터 250g",
    );
    await expect(
      admin.getByRole("button", { name: "이 상품 배치 되돌리기" }),
    ).toBeDisabled();

    // 딸기 프리저브로 돌아오면 버린 변경 없이 저장값이다. 되돌리면 이 상품만 기본값이다
    await choose(admin, preview, "jam", "딸기 프리저브 120g");
    await expect.poll(detailOrder(preview)).toEqual(["story", "pairs"]);
    await admin.getByRole("button", { name: "이 상품 배치 되돌리기" }).click();
    await expect(result).toContainText(
      "딸기 프리저브 120g 배치를 기본값으로 되돌렸습니다",
    );
    await expect(
      admin.getByRole("heading", { name: "편집 중: 딸기 프리저브 120g" }),
    ).toBeVisible();
    await expect.poll(detailOrder(preview)).toEqual(DEFAULT_DETAIL);
    await expect.poll(detailOrder(page)).toEqual(DEFAULT_DETAIL);
    await expect(page.locator(".pairs .card")).toHaveCount(2);
    await check(page, "shop-detail-reset");
    await page.goto("/#product/cake");
    await expect(
      page.getByRole("heading", { level: 1, name: "버터 파운드 220g" }),
    ).toBeVisible();
    await expect.poll(detailOrder(page)).toEqual(["pairs"]);
  });
});
