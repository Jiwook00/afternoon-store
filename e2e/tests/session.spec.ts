import { expect, test } from "../support/fixtures";
import { placeOrder, signIn } from "../support/flows";

const sessionKey = "afternoon.session.v1";

for (const entry of ["상단", "푸터"]) {
  test(`F7 상점 ${entry}에서 새 체험을 시작하면 처음 상태의 홈으로 가고 열려 있던 관리자 탭도 처음으로 돌아간다`, async ({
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
    await expect(
      page.getByRole("link", { name: /장바구니\s*1/ }),
    ).toBeVisible();
    const before = await page.evaluate(
      (key) => localStorage.getItem(key),
      sessionKey,
    );

    // 관리자 탭: MD로 로그인해 둔다
    const admin = await context.newPage();
    await admin.goto("/admin.html");
    await signIn(admin, "MD");
    await expect(admin.getByRole("button", { name: "로그아웃" })).toBeVisible();

    const region =
      entry === "상단"
        ? page.getByRole("group", { name: "체험 도구" })
        : page.getByRole("contentinfo");
    const trigger = region.getByRole("button", { name: "새 체험 시작" });
    await trigger.click();
    const confirm = region.getByRole("group", {
      name: "체험을 처음 상태로 되돌릴까요?",
    });
    await expect(confirm).toContainText("샘플 주문 7건");
    await expect(confirm).toContainText("홈으로 이동");
    await expect(confirm).toBeInViewport({ ratio: 1 });
    const confirmId = await trigger.getAttribute("aria-controls");
    expect(confirmId).toBeTruthy();
    await expect(confirm).toHaveAttribute("id", confirmId ?? "");
    await expect(page.locator(`[id="${confirmId ?? ""}"]`)).toHaveCount(1);
    await check(page, "shop-confirm");

    // 취소하면 아무것도 바뀌지 않는다
    await confirm.getByRole("button", { name: "취소" }).click();
    await expect(confirm).toBeHidden();
    expect(
      await page.evaluate((key) => localStorage.getItem(key), sessionKey),
    ).toBe(before);
    await expect(
      page.getByRole("link", { name: /장바구니\s*1/ }),
    ).toBeVisible();

    // 확인하면 새 체험으로 홈이 다시 열린다
    await trigger.click();
    await confirm.getByRole("button", { name: "처음부터 다시 시작" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("link", { name: /장바구니\s*0/ }),
    ).toBeVisible();
    const after = await page.evaluate(
      (key) => localStorage.getItem(key),
      sessionKey,
    );
    expect(after).not.toBe(before);
    await check(page, "shop-after");
    await page.goto("/#orders");
    await expect(page.locator('main a[href^="#order/"]')).toHaveCount(0);

    // 열려 있던 관리자 탭: 이전 로그인은 쓸 수 없어 계정 선택으로 돌아온다
    await expect(admin.getByText("체험 계정 선택")).toBeVisible();
    await check(admin, "admin-after");
  });
}

test("F7 관리자에서 새 체험을 시작하면 계정 선택부터 다시 열리고 열려 있던 상점 탭도 처음으로 돌아간다", async ({
  context,
  page,
  check,
}) => {
  // 상점 탭: 장바구니에 하나 담아 둔다
  await page.goto("/#product/tea");
  await page.getByRole("button", { name: "장바구니에 담기" }).click();
  await expect(page.getByRole("link", { name: /장바구니\s*1/ })).toBeVisible();
  const before = await page.evaluate(
    (key) => localStorage.getItem(key),
    sessionKey,
  );

  // 관리자 탭: CS로 로그인한 뒤 상단 버튼을 누른다
  const admin = await context.newPage();
  await admin.goto("/admin.html");
  await signIn(admin, "CS");
  await admin.getByRole("button", { name: "새 체험 시작" }).click();
  const confirm = admin.getByRole("group", {
    name: "체험을 처음 상태로 되돌릴까요?",
  });
  await expect(confirm).toContainText("계정 선택부터 다시 시작");
  await check(admin, "admin-confirm");
  await confirm.getByRole("button", { name: "처음부터 다시 시작" }).click();

  await expect(admin.getByText("체험 계정 선택")).toBeVisible();
  const after = await admin.evaluate(
    (key) => localStorage.getItem(key),
    sessionKey,
  );
  expect(after).not.toBe(before);
  await check(admin, "admin-after");

  // 열려 있던 상점 탭: 장바구니가 비어 있다
  await expect(page.getByRole("link", { name: /장바구니\s*0/ })).toBeVisible();
  await check(page, "shop-after");
});
