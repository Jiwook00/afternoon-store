import { expect, test } from "../support/fixtures";
import { signIn } from "../support/flows";

test("F5 MD가 옵션 재고를 0으로 바꾸면 열려 있던 상점 탭이 새로고침 없이 품절을 보여 준다", async ({
  context,
  page,
  check,
}) => {
  // 상점 탭: 바움쿠헨 상세를 열어 둔다
  await page.goto("/#product/matcha-baum");
  await expect(
    page.getByRole("button", { name: "장바구니에 담기" }),
  ).toBeEnabled();
  // 새로고침했다면 사라지는 표시. 아래에서 그대로 남아 있어야 한다
  await page.evaluate(() => {
    document.body.dataset.opened = "yes";
  });
  await check(page, "shop-before");

  // 관리자 탭: MD가 재고를 0으로 저장한다
  const admin = await context.newPage();
  await admin.goto("/admin.html");
  await signIn(admin, "MD");
  await admin.getByRole("button", { name: "상품 관리" }).click();
  await admin
    .getByRole("button", { name: "말차 바움쿠헨 3개입 상자 수정" })
    .click();
  await admin.getByLabel("옵션 재고").fill("0");
  await check(admin, "admin-stock");
  await admin.getByRole("button", { name: "재고 저장" }).click();
  await expect(admin.getByText(/저장/).first()).toBeVisible();

  // 상점 탭이 새로고침 없이 품절을 보여 준다
  await expect(page.getByRole("button", { name: "품절" })).toBeDisabled();
  await expect(page.locator("body")).toHaveAttribute("data-opened", "yes");
  await check(page, "shop-soldout");
});

test("F6 MD가 편성 제목·배지·진열 순서를 바꾸면 상점에 바로 반영되고 되돌리면 기본값이 된다", async ({
  context,
  page,
  check,
}) => {
  const newTitle = "점검용 한 상";
  const productIds = () =>
    page
      .locator('main a[href^="#product/"]')
      .evaluateAll((links) => [
        ...new Set(
          links.map((link) =>
            link.getAttribute("href")?.slice("#product/".length),
          ),
        ),
      ]);

  // 상점 탭: 홈을 열어 둔다
  await page.goto("/");
  await expect(page.getByText("말차와 얼 그레이").first()).toBeVisible();

  const admin = await context.newPage();
  await admin.goto("/admin.html");
  await signIn(admin, "MD");
  await admin.getByRole("button", { name: "홈 편성", exact: true }).click();

  // 오늘의 오후 한 상: 첫 세트 제목
  await admin.getByRole("tab", { name: /^오늘의 오후 한 상/ }).click();
  await admin.getByRole("textbox", { name: /^제목/ }).first().fill(newTitle);
  // 상품 진열: 얼 그레이를 한 칸 올리고, 발효 버터에 배지를 단다
  await admin.getByRole("tab", { name: /상품 진열·문구/ }).click();
  await admin
    .locator("ol.order")
    .getByRole("button", { name: "얼 그레이 위로" })
    .click();
  await admin
    .getByRole("button", { name: /발효 버터 250g\s*Le Blanc/ })
    .click();
  await admin.getByRole("radio", { name: "한정" }).check();
  await check(admin, "admin-before-save");
  await admin.getByRole("button", { name: "홈 편성 저장" }).click();
  await expect(admin.getByText(/건을 저장했습니다/)).toBeVisible();
  await check(admin, "admin-saved");

  // 열려 있던 상점 탭에 바로 보인다(새로고침 없음)
  await expect(page.getByText(newTitle).first()).toBeVisible();
  await check(page, "shop-home-changed");
  await page.goto("/#all");
  await expect
    .poll(productIds)
    .toEqual([
      "matcha-financier",
      "tea",
      "butter",
      "cake",
      "matcha-baum",
      "butter-cookie",
      "tea-gift",
      "matcha-powder",
      "jam",
    ]);
  await expect(
    page.locator('main a[href="#product/butter"]').first(),
  ).toContainText("한정");
  await check(page, "shop-all-changed");

  // 전체 기본 편성으로 되돌린다
  await admin
    .getByRole("button", { name: "전체 기본 편성으로 되돌리기" })
    .click();
  await admin.getByRole("button", { name: /^정말 되돌리기/ }).click();
  await expect(admin.getByText(/기본 편성으로 되돌렸습니다/)).toBeVisible();

  await expect
    .poll(productIds)
    .toEqual([
      "matcha-financier",
      "butter",
      "tea",
      "cake",
      "matcha-baum",
      "butter-cookie",
      "tea-gift",
      "matcha-powder",
      "jam",
    ]);
  await expect(
    page.locator('main a[href="#product/butter"]').first(),
  ).not.toContainText("한정");
  await page.goto("/");
  await expect(page.getByText("말차와 얼 그레이").first()).toBeVisible();
  await expect(page.getByText(newTitle)).toBeHidden();
  await check(page, "shop-home-default");
});
