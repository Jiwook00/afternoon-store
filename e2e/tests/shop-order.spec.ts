import { expect, test } from "../support/fixtures";

const portfolioNotice =
  "티엠지홀딩스 지원용 포트폴리오 · 테스트 결제 · 실제 판매 아님";

test("F1 홈 첫 화면에서 관리자 체험, 새 체험 시작, GitHub를 찾을 수 있다", async ({
  page,
  check,
}) => {
  await page.goto("/");
  const admin = page.getByRole("link", { name: "관리자 체험" });
  const reset = page
    .getByRole("group", { name: "체험 도구" })
    .getByRole("button", { name: "새 체험 시작" });
  const github = page.getByRole("link", { name: "코드·설계 보기 (GitHub)" });
  for (const control of [admin, reset, github]) {
    await expect(control).toBeInViewport({ ratio: 1 });
  }
  await expect(github).toHaveAttribute(
    "href",
    "https://github.com/Jiwook00/afternoon-store#처음-보신다면",
  );
  const footer = page.getByRole("contentinfo");
  await expect(
    footer.getByRole("link", { name: "관리자", exact: true }),
  ).toHaveAttribute("href", "/admin.html");
  await expect(
    footer.getByRole("button", { name: "새 체험 시작" }),
  ).toBeVisible();
  await check(page, "shop-home-navigation");

  await page.goto("/#product/tea");
  await expect(github).toHaveCount(0);
  await expect(admin).toBeInViewport({ ratio: 1 });
  await expect(reset).toBeInViewport({ ratio: 1 });
  await admin.click();
  await expect(page).toHaveURL(/\/admin\.html$/);
  await expect(page.getByText("체험 계정 선택")).toBeVisible();
  await expect(page.getByText(portfolioNotice, { exact: true })).toBeInViewport(
    {
      ratio: 1,
    },
  );
});

test("F1 홈에서 상품 상세·옵션·수량·장바구니·주문서·가상 결제·완료까지", async ({
  page,
  check,
}) => {
  // 홈: 포트폴리오 고지, 공유 설명, noindex
  await page.goto("/");
  await expect(page.getByText("오늘의 오후 한 상").first()).toBeVisible();
  await expect(page.getByText(portfolioNotice, { exact: true })).toBeInViewport(
    {
      ratio: 1,
    },
  );
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute(
    "content",
    new RegExp(portfolioNotice),
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex,nofollow",
  );
  await check(page, "home");

  // 상품 상세: 옵션과 수량
  await page
    .getByRole("link", { name: /Ceylon Day 얼 그레이/ })
    .first()
    .click();
  await expect(
    page.getByRole("button", { name: "장바구니에 담기" }),
  ).toBeVisible();
  await expect(page.getByRole("radio", { name: /^티백 20개/ })).toBeDisabled(); // 품절
  await page.getByRole("radio", { name: /^티백 10개/ }).click();
  await expect(page.getByRole("radio", { name: /^티백 10개/ })).toBeChecked();
  await page.getByRole("button", { name: "수량 늘리기" }).click();
  await expect(page.getByText("24,000원").first()).toBeVisible();
  await check(page, "product");

  // 장바구니: 24,000원은 배송비 기준(35,000원)에 못 미쳐 배송비가 붙는다
  await page.getByRole("button", { name: "장바구니에 담기" }).click();
  await page.getByRole("link", { name: "장바구니 보기" }).click();
  await expect(page.getByText("장바구니 2개")).toBeVisible();
  await expect(page.getByText("11,000원 더 담으면 무료배송")).toBeVisible();
  await expect(page.getByText("3,000원", { exact: true })).toBeVisible();
  await expect(page.getByText("27,000원", { exact: true })).toBeVisible();
  await check(page, "cart-with-shipping-fee");

  // 한 개 더 담아 36,000원이 되면 배송비가 없다
  await page.getByRole("button", { name: "얼 그레이 수량 늘리기" }).click();
  await expect(
    page.getByText("36,000원", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByText("무료배송으로 보내 드립니다")).toBeVisible();
  await expect(page.getByText("무료", { exact: true })).toBeVisible(); // 배송비 줄
  await check(page, "cart-free-shipping");

  // 주문서 → 가상 결제 → 주문 완료
  await page.getByRole("link", { name: "주문하기" }).click();
  await expect(page.getByText("결제 금액").first()).toBeVisible();
  await check(page, "checkout");
  await page
    .getByRole("button", { name: "결제창 없이 가상 결제로 주문" })
    .click();
  await expect(page.getByText("주문이 완료됐어요")).toBeVisible();
  await expect(page).toHaveURL(/#complete\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole("link", { name: /관리자에서 이 주문 보기/ }),
  ).toBeVisible();
  await check(page, "complete");
});
