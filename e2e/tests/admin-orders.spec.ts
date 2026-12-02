import { expect, test } from "../support/fixtures";
import { currentRole, placeOrder, signIn } from "../support/flows";

test("F2 주문 완료 화면에서 클릭 3번으로 관리자 주문 상세까지", async ({
  page,
  check,
}) => {
  const orderId = await placeOrder(page);
  let clicks = 0;

  await page.getByRole("link", { name: /관리자에서 이 주문 보기/ }).click();
  clicks += 1;
  await expect(page.getByText("체험 계정 선택")).toBeVisible();
  // 주문에서 들어오면 CS 카드가 먼저다
  await expect(page.getByRole("article").first()).toContainText("CS");
  await check(page, "account");

  await page.getByRole("button", { name: "CS 코드 받기" }).click();
  clicks += 1;
  await expect(page.getByLabel("인증 코드")).toHaveValue(/^\d{6}$/);
  await check(page, "code");

  await page.getByRole("button", { name: "CS로 로그인" }).click();
  clicks += 1;
  await expect(page.getByRole("heading", { name: "주문 상세" })).toBeVisible();
  await expect(page.getByText(orderId)).toBeVisible();
  await expect(currentRole(page)).toHaveText("현재 역할 CS");
  await check(page, "order-detail");

  expect(clicks).toBeLessThanOrEqual(3);
});

test("F3 CS가 배송을 처리하면 상점 주문 내역이 배송중이 된다", async ({
  page,
  check,
}) => {
  const orderId = await placeOrder(page);
  await page.goto(`/admin.html?order=${orderId}`);
  await signIn(page, "CS");
  await expect(page.getByText(orderId)).toBeVisible();

  await page.getByRole("button", { name: "배송 준비 시작" }).click();
  // 목록이 상세 옆(390px은 숨김)에 함께 있으므로 상세의 상태 줄을 본다
  await expect(page.getByText("주문 상태 배송준비중")).toBeVisible();
  await page
    .getByRole("button", { name: "샘플 송장 등록 · 배송 시작" })
    .click();
  await expect(page.getByText(/배송중 · 송장 SAMPLE-/)).toBeVisible();
  await check(page, "shipping");

  // 같은 브라우저의 상점 주문 내역
  await page.goto("/#orders");
  const row = page.locator(`a[href="#order/${orderId}"]`);
  await expect(row).toBeVisible();
  await expect(row.getByText("배송중", { exact: true })).toBeVisible();
  await check(page, "shop-orders");
});

test("F4 CS가 사유를 남기면 수령인 원문이 보이고 열람 기록이 남는다", async ({
  page,
  check,
}) => {
  const orderId = await placeOrder(page);
  await page.goto(`/admin.html?order=${orderId}`);
  await signIn(page, "CS");

  // 처음에는 가려져 있다
  await expect(page.getByText(/수령인 샘\*+객/)).toBeVisible();
  await expect(page.getByText("샘플고객")).toBeHidden();
  await expect(page.getByText("열람 기록 0건")).toBeVisible();
  await check(page, "masked");

  await page.getByText("수령인·샘플 주소 확인").click();
  await page.getByLabel("열람 사유").selectOption("배송지 확인 요청");
  await page.getByRole("button", { name: "사유 기록 후 열람" }).click();

  await expect(page.getByText(/수령인 샘플고객/)).toBeVisible();
  await expect(page.getByText("열람 기록 0건")).toBeHidden();
  await expect(
    page.getByRole("listitem").filter({ hasText: /CS .*배송지 확인 요청/ }),
  ).toHaveCount(1);
  await check(page, "revealed");
});
