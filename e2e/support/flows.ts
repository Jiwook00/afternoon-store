// 여러 흐름이 같이 쓰는 조작
import { expect, type Page } from "@playwright/test";

export type Account = "CS" | "MD";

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

/** 역할 카드에서 코드를 받고, 샘플 인증함이 자동으로 채운 코드로 로그인한다(F9) */
export async function signIn(page: Page, account: Account): Promise<void> {
  await page.getByRole("button", { name: `${account} 코드 받기` }).click();
  await expect(page.getByLabel("인증 코드")).toHaveValue(/^\d{6}$/);
  await page.getByRole("button", { name: `${account}로 로그인` }).click();
  await expect(currentRole(page)).toHaveText(`현재 역할 ${account}`);
}

/** 관리자 메뉴의 현재 역할 표시 */
export function currentRole(page: Page) {
  return page
    .getByRole("navigation", { name: "관리자 메뉴" })
    .getByText(/^현재 역할/);
}
