import { expect, test } from "../support/fixtures";

// 토스 테스트 키가 없는 환경(CI)에서는 서버가 토스 주문을 만들지 못해 결제위젯이 뜨지 않는다.
// 실제 승인은 공개 주소에서 사람이 확인한다(합격 기준 G2).
const hasKeys = Boolean(
  process.env.TOSS_CLIENT_KEY && process.env.TOSS_SECRET_KEY,
);

test("F8 토스 주문서에서 결제위젯이 뜨고 결제 버튼까지 보인다", async ({
  page,
  check,
}) => {
  test.skip(
    !hasKeys,
    "토스 테스트 키(TOSS_CLIENT_KEY·TOSS_SECRET_KEY)가 없어 건너뜀",
  );

  await page.goto("/#product/tea");
  await page.getByRole("button", { name: "수량 늘리기" }).click();
  await page.getByRole("button", { name: "장바구니에 담기" }).click();
  await page.getByRole("link", { name: "장바구니 보기" }).click();
  await page.getByRole("link", { name: "주문하기" }).click();
  await check(page, "checkout");

  await page.getByRole("button", { name: "27,000원 결제하기" }).click();
  await expect(page.getByRole("heading", { name: "결제" })).toBeVisible();
  await expect(page.locator("#methods iframe").first()).toBeAttached({
    timeout: 30_000,
  });
  await expect(
    page.getByRole("button", { name: "27,000원 결제하기" }),
  ).toBeEnabled({
    timeout: 30_000,
  });
  await check(page, "toss-widget");
});
