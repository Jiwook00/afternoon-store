// 여러 흐름이 같이 쓰는 조작
import { expect, type Page } from "@playwright/test";

export type Account = "CS" | "MD";

const accountLabel: Record<Account, string> = {
  CS: "CS · 주문과 배송",
  MD: "MD · 상품과 재고",
};

/** 얼 그레이 2개를 가상 결제로 주문하고 주문번호를 돌려준다 */
export async function placeOrder(page: Page): Promise<string> {
  await page.goto("/#product/tea");
  await page.getByRole("button", { name: "수량 늘리기" }).click();
  await page.getByRole("button", { name: "장바구니에 담기" }).click();
  await page.getByRole("link", { name: "장바구니 보기" }).click();
  await page.getByRole("link", { name: "주문하기" }).click();
  await page
    .getByRole("button", { name: "결제창 없이 가상 결제로 주문" })
    .click();
  await expect(page.getByText("주문이 완료됐어요")).toBeVisible();
  const id = /#complete\/([0-9a-f-]{36})$/.exec(page.url())?.[1];
  if (!id) throw new Error("주문 완료 주소에서 주문번호를 찾지 못했습니다");
  return id;
}

/** 관리자 화면에서 계정을 고르고 화면에 보이는 샘플 코드로 인증한다 */
export async function signIn(page: Page, account: Account): Promise<void> {
  await page.getByRole("button", { name: accountLabel[account] }).click();
  await page.getByRole("button", { name: /샘플 코드 \d+로 인증/ }).click();
  await expect(page.getByText(/로그인 확인/)).toBeHidden();
}
