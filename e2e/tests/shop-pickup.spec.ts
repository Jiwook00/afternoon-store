import { expect, test } from "../support/fixtures";

const virtualStore = "가상 매장 · 방문할 수 없습니다";

test("F17 매장 페이지에서 매장 픽업으로 장바구니 → 픽업 시간 → 가상 결제 → 완료의 픽업 번호 → 주문 내역 '픽업 준비중'", async ({
  page,
  check,
}) => {
  // 매장에서 받을 수 있는 상품(Uji Hours)만 담는다. 19,000원이라 배송이면 배송비가 붙는 금액이다
  await page.goto("/#product/matcha-baum");
  await page.getByRole("button", { name: "장바구니에 담기" }).click();

  // 매장 페이지의 '매장 픽업 주문'은 매장 픽업을 고른 장바구니로 간다
  await page.goto("/#store/uji-hours-tea-house");
  await page.getByRole("link", { name: "매장 픽업 주문" }).click();
  await expect(page).toHaveURL(/#cart$/);
  const receive = page.getByRole("group", { name: "받는 방법" });
  await expect(receive.getByRole("radio", { name: /매장 픽업/ })).toBeChecked();
  const summary = page.locator(".summary");
  await expect(summary.getByText("19,000원 더 담으면")).toHaveCount(0);
  await expect(summary.getByText("19,000원", { exact: true })).toHaveCount(2); // 상품 금액 = 결제 예정 금액
  await check(page, "cart-pickup");

  // 택배로 바꾸면 배송비가 붙고, 다시 매장 픽업이면 없다
  await receive.getByRole("radio", { name: /택배 배송/ }).check();
  await expect(summary.getByText("22,000원", { exact: true })).toBeVisible();
  await receive.getByRole("radio", { name: /매장 픽업/ }).check();
  await expect(summary.getByText("22,000원", { exact: true })).toHaveCount(0);

  // 주문서: 배송지 대신 매장과 픽업 시간
  await page.getByRole("link", { name: "주문하기" }).click();
  await expect(page.getByLabel("받을 곳")).toHaveCount(0);
  const pickupBlock = page.getByRole("region", { name: "매장 픽업" });
  await expect(pickupBlock.getByText("Uji Hours 티 하우스")).toBeVisible();
  await expect(pickupBlock.getByText(virtualStore)).toBeVisible();
  const time = page.getByLabel("픽업 시간");
  // 오늘·내일 중 주문 1시간 뒤부터. 마지막(내일 19:30)은 언제 주문해도 고를 수 있다
  const options = await time.locator("option").allTextContents();
  expect(options.length).toBeGreaterThanOrEqual(17);
  expect(options.at(-1)).toMatch(/19:30$/);
  await time.selectOption({ index: options.length - 1 });
  const picked = await time.locator("option:checked").getAttribute("value");
  expect(picked).toMatch(/^\d{4}-\d{2}-\d{2}T19:30\+09:00$/);
  await expect(page.getByText("19,000원 결제하기")).toBeVisible();
  await check(page, "checkout-pickup");

  await page
    .getByRole("button", { name: "결제창 없이 가상 결제로 주문" })
    .click();
  await expect(page.getByText("주문이 완료됐어요")).toBeVisible();
  const id = /#complete\/([0-9a-f-]{36})$/.exec(page.url())?.[1] ?? "";
  expect(id).not.toBe("");

  // 완료: 픽업 번호(주문번호 앞 4자리 대문자)·시간·매장 페이지 링크
  const done = page.getByRole("region", { name: "매장 픽업" });
  await expect(done.getByText(id.slice(0, 4).toUpperCase())).toBeVisible();
  await expect(done.getByText(/19:30/)).toBeVisible();
  await expect(
    done.getByRole("link", { name: "Uji Hours 티 하우스" }),
  ).toHaveAttribute("href", "#store/uji-hours-tea-house");
  await expect(page.getByText("픽업 준비중").first()).toBeVisible();
  await check(page, "complete-pickup");

  // 주문 내역
  await page.getByRole("link", { name: "주문 내역 보기" }).click();
  const row = page.locator(`a[href="#order/${id}"]`);
  await expect(row.getByText("픽업 준비중")).toBeVisible();
  await expect(row.getByText("19,000원")).toBeVisible();
  await check(page, "orders-pickup");
});

test("F17 매장에서 받을 수 없는 상품이 섞이면 '매장 픽업'을 고를 수 없고 그 상품 이름과 이유를 보여 준다", async ({
  page,
  check,
}) => {
  await page.goto("/#product/matcha-baum");
  await page.getByRole("button", { name: "장바구니에 담기" }).click();
  await page.goto("/#product/jam");
  await page.getByRole("button", { name: "장바구니에 담기" }).click();

  await page.goto("/#store/uji-hours-tea-house");
  await page.getByRole("link", { name: "매장 픽업 주문" }).click();
  const receive = page.getByRole("group", { name: "받는 방법" });
  await expect(
    receive.getByRole("radio", { name: /매장 픽업/ }),
  ).toBeDisabled();
  await expect(receive.getByRole("radio", { name: /택배 배송/ })).toBeChecked();
  await expect(receive.getByText(/딸기 프리저브 120g/)).toBeVisible();
  await expect(
    receive.getByText(/Uji Hours 상품만 매장에서 받을 수 있습니다/),
  ).toBeVisible();
  await check(page, "cart-pickup-blocked");

  // 받을 수 없는 상품을 빼면 고를 수 있다
  await page
    .locator('.lineItem[data-key="jam/small"]')
    .getByRole("button", { name: "삭제" })
    .click();
  await expect(receive.getByRole("radio", { name: /매장 픽업/ })).toBeEnabled();
});
