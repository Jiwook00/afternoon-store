import { expect, test } from "../support/fixtures";
import { placeOrder, signIn } from "../support/flows";

const sessionKey = "afternoon.session.v1";

test("F7 새 체험이 시작되면 열려 있던 상점·관리자 탭이 모두 새 세션으로 바뀐다", async ({
  context,
  page,
  check,
}) => {
  // 상점 탭: 주문 하나를 하고, 장바구니에 하나 담아 둔다
  await placeOrder(page);
  await page.goto("/#orders");
  await expect(page.locator('main a[href^="#order/"]')).toHaveCount(1);
  await page.goto("/#product/tea");
  await page.getByRole("button", { name: "장바구니에 담기" }).click();
  await expect(page.getByRole("link", { name: /장바구니\s*1/ })).toBeVisible();
  const before = await page.evaluate(
    (key) => localStorage.getItem(key),
    sessionKey,
  );
  await check(page, "shop-before");

  // 관리자 탭: MD로 로그인해 둔다
  const admin = await context.newPage();
  await admin.goto("/admin.html");
  await signIn(admin, "MD");
  await expect(admin.getByRole("button", { name: "로그아웃" })).toBeVisible();
  await check(admin, "admin-before");

  // 세 번째 탭에서 새 체험을 시작한다: 이 세션의 장바구니를 지우고 새 세션 id를 쓴다
  const starter = await context.newPage();
  await starter.goto("/#shop");
  await starter.evaluate((key) => {
    for (const name of ["afternoon.cart.v1", "afternoon.pending.v1"]) {
      localStorage.removeItem(`${name}.${localStorage.getItem(key) ?? ""}`);
    }
    localStorage.setItem(key, crypto.randomUUID());
  }, sessionKey);
  const after = await starter.evaluate(
    (key) => localStorage.getItem(key),
    sessionKey,
  );
  expect(after).not.toBe(before);
  await starter.close();

  // 상점 탭: 새 세션으로 다시 열려 장바구니가 비고 이전 세션의 주문이 보이지 않는다
  await expect(page.getByRole("link", { name: /장바구니\s*0/ })).toBeVisible();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), sessionKey),
  ).toBe(after);
  await page.goto("/#orders");
  await expect(page.locator('main a[href^="#order/"]')).toHaveCount(0);
  await check(page, "shop-after");

  // 관리자 탭: 이전 세션의 로그인은 이 세션에서 쓸 수 없어 계정 선택으로 돌아온다
  await expect(admin.getByText("체험 계정 선택")).toBeVisible();
  await check(admin, "admin-after");
});
