import { expect, test } from "../support/fixtures";
import { currentRole, placeOrder, signIn } from "../support/flows";

const sessionKey = "afternoon.session.v1";

test("F9 일반 진입은 역할 카드에서 코드를 받아 키보드만으로 그 역할의 오늘 할 일까지", async ({
  page,
  check,
}) => {
  await page.goto("/admin.html");
  await expect(page.getByText("체험 계정 선택")).toBeVisible();

  // 두 카드에 역할의 업무 예시가 보인다. 일반 진입은 MD가 먼저다
  const cards = page.getByRole("article");
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toContainText("MD");
  await expect(cards.nth(0)).toContainText("한 상 편성");
  await expect(cards.nth(1)).toContainText("CS");
  await expect(cards.nth(1)).toContainText("냉장 출고");
  // 인증 전에는 업무 메뉴가 없다
  await expect(
    page.getByRole("navigation", { name: "관리자 메뉴" }),
  ).toBeHidden();
  await check(page, "cards");

  // 키보드로 코드 받기 → 샘플 인증함 수신·자동 입력 → 로그인 버튼에 포커스
  await page.getByRole("button", { name: "MD 코드 받기" }).focus();
  await page.keyboard.press("Enter");
  const inbox = page.getByRole("region", { name: "샘플 인증함" });
  await expect(inbox).toContainText("MD 인증 코드");
  await expect(page.getByLabel("인증 코드")).toHaveValue(/^\d{6}$/);
  await expect(page.getByRole("button", { name: "MD로 로그인" })).toBeFocused();
  await check(page, "inbox");

  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "오늘 할 일" })).toBeVisible();
  await expect(currentRole(page)).toHaveText("현재 역할 MD");
  await check(page, "md-today");
});

test.describe("F9 인증 실패와 만료", () => {
  test.use({ allowedFailures: ["401 POST /api/admin/verify"] });

  test("F9 틀린 코드와 3분 만료는 이유와 ‘코드 다시 받기’를 보이고, 다시 받은 코드로 로그인한다", async ({
    page,
    check,
  }) => {
    await page.clock.install();
    await page.goto("/admin.html");
    await page.getByRole("button", { name: "CS 코드 받기" }).click();
    const code = page.getByLabel("인증 코드");
    await expect(code).toHaveValue(/^\d{6}$/);

    // 틀린 코드: 서버가 거절하고 업무는 열리지 않는다
    const sent = await code.inputValue();
    const wrong = sent.replace(/^./, (digit) =>
      String((Number(digit) + 1) % 10),
    );
    await code.fill(wrong);
    await page.getByRole("button", { name: "CS로 로그인" }).click();
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("코드가 맞지 않습니다");
    const again = page.getByRole("button", { name: "코드 다시 받기" });
    await expect(again).toBeVisible();
    await expect(page.getByText("체험 계정 선택")).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "관리자 메뉴" }),
    ).toBeHidden();
    await check(page, "wrong-code");

    // 다시 받으면 새 코드가 자동으로 들어가고 안내가 사라진다
    await again.click();
    await expect(code).toHaveValue(/^\d{6}$/);
    await expect(alert).toBeHidden();

    // 3분이 지나면 만료를 알리고 로그인 대신 다시 받기를 안내한다
    await page.clock.fastForward("03:01");
    await expect(alert).toContainText("유효시간 3분이 지났습니다");
    await page.getByRole("button", { name: "CS로 로그인" }).click();
    await expect(alert).toContainText("유효시간 3분이 지났습니다");
    await expect(
      page.getByRole("navigation", { name: "관리자 메뉴" }),
    ).toBeHidden();
    await check(page, "expired");

    await again.click();
    await expect(alert).toBeHidden();
    await page.getByRole("button", { name: "CS로 로그인" }).click();
    await expect(
      page.getByRole("heading", { name: "오늘 할 일" }),
    ).toBeVisible();
    await expect(currentRole(page)).toHaveText("현재 역할 CS");
    await check(page, "cs-today");
  });
});

test("F9 주문에서 인증한 뒤 뒤로 가면 주문 완료, 앞으로 가면 다시 인증하지 않고 같은 주문", async ({
  page,
  check,
}) => {
  const orderId = await placeOrder(page);
  await page.getByRole("link", { name: /관리자에서 이 주문 보기/ }).click();
  await expect(
    page.getByText(/CS로 로그인하면 이 주문이 바로 열립니다/),
  ).toBeVisible();
  await signIn(page, "CS");
  await expect(page.getByText(orderId)).toBeVisible();

  await page.goBack();
  await expect(page.getByText("주문이 완료됐어요")).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "주문 상세" })).toBeVisible();
  await expect(page.getByText(orderId)).toBeVisible();
  await expect(currentRole(page)).toHaveText("현재 역할 CS");
  await check(page, "forward");
});

test("F10 MD가 CS 업무를 고르면 담당과 이유를 묻고, ‘현재 업무 계속’은 입력·필터·위치를 그대로 둔다", async ({
  page,
  check,
}) => {
  await page.goto("/admin.html");
  await signIn(page, "MD");

  // 오늘 할 일에서 CS 업무를 고른다
  const dispatch = page.getByRole("button", { name: /^출고 대기/ });
  await dispatch.click();
  const ask = page.getByRole("dialog", { name: "CS로 전환할까요?" });
  await expect(ask).toContainText("출고 처리는 CS 담당입니다.");
  await expect(
    ask.getByRole("button", { name: "현재 업무 계속" }),
  ).toBeFocused();
  await check(page, "ask");
  await ask.getByRole("button", { name: "현재 업무 계속" }).click();
  await expect(ask).toBeHidden();
  await expect(dispatch).toBeFocused();
  await expect(page.getByRole("heading", { name: "오늘 할 일" })).toBeVisible();
  await expect(currentRole(page)).toHaveText("현재 역할 MD");

  // 필터와 입력 중인 값: 메뉴의 전환 버튼에서 Esc로 취소해도 그대로다
  await page.getByRole("button", { name: "상품·재고" }).click();
  await page.getByLabel("재고 범위").selectOption("low");
  await page
    .getByRole("button", { name: "말차 휘낭시에 4개입 상자 수정" })
    .click();
  await page.getByLabel("옵션 재고").fill("5");
  await page
    .getByRole("navigation", { name: "관리자 메뉴" })
    .getByRole("button", { name: "CS로 전환" })
    .click();
  await expect(ask).toContainText("주문·배송 업무는 CS 담당입니다.");
  await page.keyboard.press("Escape");
  await expect(ask).toBeHidden();
  await expect(page.getByLabel("옵션 재고")).toHaveValue("5");
  await expect(currentRole(page)).toHaveText("현재 역할 MD");
  await page.getByRole("button", { name: "상품·재고 목록" }).click();
  await expect(page.getByLabel("재고 범위")).toHaveValue("low");
  await check(page, "kept");
});

test("F10 ‘CS로 전환’은 CS 인증 뒤 출고 대기 목록을 열고 MD 세션은 끝난다", async ({
  page,
  check,
}) => {
  await page.goto("/admin.html");
  await signIn(page, "MD");
  let clicks = 0;

  await page.getByRole("button", { name: /^출고 대기/ }).click();
  clicks += 1;
  const ask = page.getByRole("dialog", { name: "CS로 전환할까요?" });
  await ask.getByRole("button", { name: "CS로 전환" }).click();
  clicks += 1;
  // 다시 인증하는 동안 업무 메뉴를 쓰지 않고, 어디로 가는지 알린다
  await expect(
    page.getByRole("navigation", { name: "관리자 메뉴" }),
  ).toBeHidden();
  await expect(
    page.getByText(/CS로 로그인하면 출고 대기 목록이 열립니다/),
  ).toBeVisible();
  await expect(page.getByLabel("인증 코드")).toHaveValue(/^\d{6}$/);
  await check(page, "switch-code");
  await page.getByRole("button", { name: "CS로 로그인" }).click();
  clicks += 1;

  await expect(page.getByRole("heading", { name: "주문 목록" })).toBeVisible();
  await expect(page.getByLabel("주문 상태")).toHaveValue("dispatch");
  await expect(currentRole(page)).toHaveText("현재 역할 CS");
  expect(clicks).toBe(3);
  await check(page, "dispatch");

  // 같은 쿠키의 세션은 이제 CS다(MD 세션은 교체됐다)
  const session = await page.evaluate(
    (key) => localStorage.getItem(key),
    sessionKey,
  );
  const identity = await page.request.get("/api/admin/session", {
    headers: { "x-shop-session": session ?? "" },
  });
  expect(await identity.json()).toEqual({ role: "CS" });
});

test("F10 CS가 MD 업무를 고르면 MD로 인증한 뒤 품절·품절 임박 목록이 열린다", async ({
  page,
  check,
}) => {
  await page.goto("/admin.html");
  await signIn(page, "CS");

  await page.getByRole("button", { name: /^품절·품절 임박/ }).click();
  const ask = page.getByRole("dialog", { name: "MD로 전환할까요?" });
  await expect(ask).toContainText("재고 관리는 MD 담당입니다.");
  await check(page, "ask");
  await ask.getByRole("button", { name: "MD로 전환" }).click();
  await expect(
    page.getByText(/MD로 로그인하면 품절·품절 임박 목록이 열립니다/),
  ).toBeVisible();
  await page.getByRole("button", { name: "MD로 로그인" }).click();

  await expect(page.getByRole("heading", { name: "상품·재고" })).toBeVisible();
  await expect(page.getByLabel("재고 범위")).toHaveValue("low");
  await expect(currentRole(page)).toHaveText("현재 역할 MD");
  await check(page, "low");
});
