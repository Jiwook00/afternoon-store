import { expect, test } from "../support/fixtures";
import { signIn } from "../support/flows";
import type { Page } from "@playwright/test";

/** 필터를 거친 주문 목록과 그 옆(390px은 아래)의 주문 상세 */
const picked = (page: Page) => page.getByRole("list", { name: "필터된 주문" });
const detail = (page: Page) => page.getByRole("region", { name: "주문 상세" });
const home = (page: Page) =>
  page
    .getByRole("navigation", { name: "관리자 메뉴" })
    .getByRole("button", { name: "오늘 할 일" });

test("F12 문의를 처리하면 미처리 문의 건수가 줄고, 업무를 마친 목록과 검색 결과 없음은 안내가 다르다(D7)", async ({
  page,
  check,
}) => {
  await page.goto("/admin.html");
  await signIn(page, "CS");
  await page.getByRole("button", { name: /^미처리 문의 1건/ }).click();
  await picked(page).getByRole("button").first().click();
  await expect(detail(page)).toContainText("배송 예정일 문의");
  await detail(page).getByRole("button", { name: "문의 처리 완료" }).click();
  await expect(detail(page)).toContainText("문의 처리 완료");
  await expect(
    detail(page).getByRole("button", { name: "문의 처리 완료" }),
  ).toHaveCount(0);

  // 원래 필터로 돌아오면 업무를 마쳤다는 안내
  await detail(page).getByRole("button", { name: "주문 목록" }).click();
  await expect(page.getByLabel("주문 상태")).toHaveValue("inquiry");
  await expect(picked(page)).toBeHidden();
  await expect(
    page.getByText("미처리 문의를 모두 처리했습니다."),
  ).toBeVisible();
  await check(page, "inquiry-done");

  // 검색 결과가 없으면 다른 안내와 검색어 지우기
  await page.getByLabel("주문 상태").selectOption("dispatch");
  await page.getByLabel("주문 검색").fill("없는 상품");
  await expect(
    page.getByText(/‘없는 상품’에 맞는 주문이 없습니다/),
  ).toBeVisible();
  await expect(page.getByText(/모두 처리했습니다/)).toBeHidden();
  await page.getByRole("button", { name: "검색어 지우기" }).click();
  await expect(page.getByLabel("주문 검색")).toHaveValue("");
  await expect(page.getByLabel("주문 검색")).toBeFocused();
  await expect(picked(page).getByRole("listitem")).toHaveCount(2);
  await check(page, "search-empty-cleared");

  await home(page).click();
  await expect(
    page.getByRole("button", { name: /^미처리 문의 0건/ }),
  ).toBeVisible();
});

test("F12 냉장 출고 대기 주문을 키보드로 열면 주문번호·결제 상태 → 포장 지시 → 다음 처리 순서이고, 처리 뒤 같은 주문에 새 상태와 다음 행동이 보인다(D3)", async ({
  page,
  check,
}) => {
  const wide = (page.viewportSize()?.width ?? 0) >= 1000;
  await page.goto("/admin.html");
  await signIn(page, "CS");

  await expect(page.getByRole("heading", { name: "오늘 할 일" })).toBeVisible();
  // 키보드로: 주문 메뉴 → 출고 대기 → 냉장만 보기 → 주문 열기 → 배송 준비 시작
  await page
    .getByRole("navigation", { name: "관리자 메뉴" })
    .getByRole("button", { name: "주문" })
    .focus();
  await page.keyboard.press("Enter");
  await page.getByLabel("주문 상태").selectOption("dispatch");
  await expect(picked(page).getByRole("listitem")).toHaveCount(2);
  await page.getByLabel("냉장만 보기").focus();
  await page.keyboard.press("Space");
  await expect(page.getByLabel("냉장만 보기")).toBeChecked();
  const order = picked(page).getByRole("button");
  await expect(order).toHaveCount(1);
  await order.focus();
  await page.keyboard.press("Enter");

  const pane = detail(page);
  await expect(pane.getByRole("heading", { level: 2 })).toBeFocused();
  await expect(pane.getByRole("heading")).toHaveText([
    "주문 상세",
    "결제 상태",
    "포장 지시",
    "다음 처리",
    "수령 정보",
    "개인정보 열람 기록",
  ]);
  await expect(pane).toContainText(/주문번호 [0-9a-f-]{36}/);
  await expect(pane).toContainText("결제 완료");
  await expect(pane).toContainText("냉장 포장");
  // 1280px은 필터 목록 옆, 390px은 상세만 쌓아 보인다
  if (wide) {
    await expect(picked(page)).toBeVisible();
    const list = await picked(page).boundingBox();
    const box = await pane.boundingBox();
    expect(box && list && box.x > list.x + list.width).toBe(true);
  } else {
    await expect(picked(page)).toBeHidden();
  }
  await check(page, "cold-detail");

  const reference = (await pane.getByText(/^주문번호 /).textContent()) ?? "";
  await pane.getByRole("button", { name: "배송 준비 시작" }).focus();
  await page.keyboard.press("Enter");
  await expect(pane.getByText(/^주문번호 /)).toHaveText(reference);
  await expect(pane).toContainText("주문 상태 배송준비중");
  await expect(pane.getByText("배송 준비 시작 완료")).toBeFocused();
  await expect(
    pane.getByRole("button", { name: "샘플 송장 등록 · 배송 시작" }),
  ).toBeVisible();
  await check(page, "packed");

  // 송장 등록도 키보드로
  await page.keyboard.press("Tab");
  await expect(
    pane.getByRole("button", { name: "샘플 송장 등록 · 배송 시작" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(pane).toContainText(/주문 상태 배송중 · 송장 SAMPLE-/);
  await expect(
    pane.getByRole("button", { name: "배송 완료 처리" }),
  ).toBeVisible();

  // ‘주문 목록’은 원래 필터(출고 대기 · 냉장만)로. 처리한 주문은 빠졌다
  await pane.getByRole("button", { name: "주문 목록" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("주문 상태")).toHaveValue("dispatch");
  await expect(page.getByLabel("냉장만 보기")).toBeChecked();
  await expect(
    page.getByText("냉장 출고 대기 주문을 모두 처리했습니다."),
  ).toBeVisible();
  await check(page, "back-to-filter");
});

test("F12 결제 확인 필요 주문은 승인 대조 전에 출고할 수 없고, 대조 뒤 같은 주문에서 출고를 이어 간다(D4)", async ({
  page,
  check,
}) => {
  await page.goto("/admin.html");
  await signIn(page, "CS");
  await page.getByRole("button", { name: /^결제 확인 필요/ }).click();
  await picked(page).getByRole("button").first().click();

  const pane = detail(page);
  await expect(pane).toContainText("결제 확인 필요");
  await expect(pane).toContainText(
    "승인 결과를 대조하기 전에는 출고할 수 없습니다.",
  );
  await expect(
    pane.getByRole("button", { name: "배송 준비 시작" }),
  ).toHaveCount(0);
  await check(page, "payment-blocked");

  await pane.getByRole("button", { name: "승인 대조·복구" }).click();
  await expect(pane.getByText("승인 대조 완료 · 출고 등록 1건")).toBeVisible();
  await expect(pane).toContainText("주문 상태 결제완료");
  await expect(
    pane.getByRole("button", { name: "배송 준비 시작" }),
  ).toBeVisible();
  await check(page, "payment-recovered");

  await pane.getByRole("button", { name: "주문 목록" }).click();
  await expect(page.getByLabel("주문 상태")).toHaveValue("payment");
  await expect(
    page.getByText("결제 확인 필요 주문을 모두 처리했습니다."),
  ).toBeVisible();
  await home(page).click();
  await expect(
    page.getByRole("button", { name: /^출고 대기 3건/ }),
  ).toBeVisible();
});

test("F12 수령인·주소는 사유를 고른 응답에서만 보이고 다시 들어오면 다시 가려지며, 열람 기록에는 사유와 시각만 남는다(D6·F4)", async ({
  page,
  check,
}) => {
  await page.goto("/admin.html");
  await signIn(page, "CS");
  await page.getByRole("button", { name: /^송장 등록 대기/ }).click();
  await picked(page).getByRole("button").first().click();

  const pane = detail(page);
  await expect(
    pane.getByText(/^수령인 박\*우 · 상세 주소 가려짐$/),
  ).toBeVisible();
  await pane.getByText("수령인·샘플 주소 확인").click();
  await pane.getByLabel("열람 사유").selectOption("배송지 변경 문의");
  await pane.getByRole("button", { name: "사유 기록 후 열람" }).click();
  await expect(pane.getByText(/^수령인 박지우 · /)).toBeVisible();
  const log = pane.getByRole("list", { name: "열람 기록" });
  await expect(log.getByRole("listitem")).toHaveCount(1);
  await expect(log).toContainText("배송지 변경 문의");
  await expect(log).not.toContainText("박지우");
  await check(page, "revealed");

  // 목록으로 나갔다가 다시 열면 다시 가려진다
  await pane.getByRole("button", { name: "주문 목록" }).click();
  await expect(page.getByLabel("주문 상태")).toHaveValue("tracking");
  await picked(page).getByRole("button").first().click();
  await expect(
    pane.getByText(/^수령인 박\*우 · 상세 주소 가려짐$/),
  ).toBeVisible();
  await expect(pane.getByText("박지우")).toHaveCount(0);
  await expect(log.getByRole("listitem")).toHaveCount(1);
  await check(page, "masked-again");
});
