import { expect, test } from "../support/fixtures";
import { signIn } from "../support/flows";

const option = "말차 휘낭시에 4개입 상자 수정";

test("F13 오늘 할 일에서 임박 옵션을 수정하면 같은 필터의 목록과 업무 건수가 갱신된다", async ({
  page,
  check,
}) => {
  await page.goto("/admin.html");
  await signIn(page, "MD");
  const low = page.getByRole("button", { name: /^품절·품절 임박 \d+개 옵션/ });
  const count = Number(/(\d+)개 옵션/.exec(await low.innerText())?.[1]);
  await low.click();
  const list = page.getByRole("region", { name: "상품 목록" });
  const pick = list.getByRole("button", { name: option });
  await expect(
    list.getByRole("img", { name: "말차 휘낭시에 4개입" }),
  ).toBeVisible();
  await expect(list).toContainText("Uji Hours");
  await expect(pick).toContainText("2개");
  await expect(pick).toContainText("품절 임박");
  await check(page, "inventory-low");

  // 키보드로 필터를 바꾼 뒤 같은 옵션을 연다.
  const filter = list.getByLabel("재고 범위");
  // macOS 헤드리스 Chromium의 네이티브 팝업 대신 select의 키보드 문자 탐색을 쓴다.
  const keyboard = await page.context().newCDPSession(page);
  await filter.focus();
  await expect(filter).toBeFocused();
  await keyboard.send("Input.dispatchKeyEvent", {
    type: "char",
    text: "전",
    key: "전",
  });
  await expect(filter).toHaveValue("all");
  await filter.blur();
  await filter.focus();
  await expect(filter).toBeFocused();
  await keyboard.send("Input.dispatchKeyEvent", {
    type: "char",
    text: "품",
    key: "품",
  });
  await expect(filter).toHaveValue("low");
  await keyboard.detach();
  await pick.focus();
  await page.keyboard.press("Enter");
  const editor = page.getByRole("region", {
    name: "말차 휘낭시에 4개입 · 상자",
  });
  await expect(editor.getByLabel("옵션 재고")).toHaveValue("2");
  await expect(
    editor.getByRole("button", { name: "판매 상태 저장" }),
  ).toBeVisible();
  const editorBox = await editor.boundingBox();
  if (!editorBox) throw new Error("옵션 편집 영역이 표시되지 않았습니다.");
  if (page.viewportSize()?.width === 390) await expect(list).toBeHidden();
  else {
    const listBox = await list.boundingBox();
    if (!listBox) throw new Error("상품 목록이 표시되지 않았습니다.");
    expect(editorBox.x).toBeGreaterThan(listBox.x + listBox.width);
  }
  await check(page, "inventory-edit");

  await editor.getByLabel("옵션 재고").fill("3");
  await editor.getByRole("button", { name: "재고 저장" }).focus();
  await page.keyboard.press("Enter");
  const result = editor.getByText("재고를 저장했습니다. 2개 → 3개");
  await expect(result).toBeFocused();
  await check(page, "inventory-saved");
  await editor.getByRole("button", { name: "상품 목록" }).click();
  await expect(filter).toHaveValue("low");
  await expect(pick).toBeHidden();
  await expect(list.getByRole("button", { name: / 수정$/ })).toHaveCount(
    count - 1,
  );
  await filter.selectOption("nearly");
  await expect(list).toContainText("선택한 재고 범위에 맞는 옵션이 없습니다.");
  await page.getByRole("button", { name: "오늘 할 일", exact: true }).click();
  await expect(low).toContainText(`${String(count - 1)}개 옵션`);
  await low.click();
  await list.getByRole("button", { name: "얼 그레이 티백 20개 수정" }).click();
  await page.getByLabel("옵션 재고").fill("3");
  await page.getByRole("button", { name: "재고 저장" }).click();
  await expect(page.getByText("재고를 저장했습니다. 0개 → 3개")).toBeFocused();
  await page.getByRole("button", { name: "상품 목록", exact: true }).click();
  await expect(filter).toHaveValue("low");
  await expect(list).toContainText("품절·품절 임박 옵션을 모두 처리했습니다.");
});

test("F13·D2 상품 전체 판매중지는 재고를 유지하며 모든 옵션을 품절로 표시하고 숨김은 목록 집계에서 빠진다", async ({
  page,
  check,
}) => {
  await page.goto("/admin.html");
  await signIn(page, "MD");
  await page.getByRole("button", { name: "상품 관리" }).click();
  const list = page.getByRole("region", { name: "상품 목록" });
  const butter = list.getByRole("article").filter({
    has: page.getByRole("heading", { name: "발효 버터 250g", exact: true }),
  });
  await butter
    .getByRole("button", { name: "발효 버터 250g 무염 수정" })
    .click();
  const editor = page.getByRole("region", { name: "발효 버터 250g · 무염" });
  const sale = editor.getByLabel("상품 전체 판매 상태");
  const save = editor.getByRole("button", { name: "판매 상태 저장" });
  await editor.getByLabel("옵션 재고").fill("5");
  await sale.selectOption("판매중지");
  await save.click();
  await expect(
    editor.getByText("판매 상태를 저장했습니다. 판매중 → 판매중지"),
  ).toBeFocused();
  await expect(editor.getByLabel("옵션 재고")).toHaveValue("5");
  await check(page, "inventory-sale");
  await editor.getByRole("button", { name: "상품 목록" }).click();
  const filter = list.getByLabel("재고 범위");
  await filter.selectOption("low");
  await expect(butter).toContainText("판매 상태 · 판매중지");
  await expect(butter.getByRole("button")).toHaveText([
    "무염12개 · 품절",
    "가염7개 · 품절",
  ]);
  await butter
    .getByRole("button", { name: "발효 버터 250g 무염 수정" })
    .click();
  await sale.selectOption("숨김");
  await save.click();
  await expect(
    editor.getByText("판매 상태를 저장했습니다. 판매중지 → 숨김"),
  ).toBeFocused();
  await editor.getByRole("button", { name: "상품 목록" }).click();
  await expect(filter).toHaveValue("low");
  await expect(butter).toBeHidden();
});

test.describe("재고 동시 수정", () => {
  test.use({ allowedFailures: ["409 POST /api/admin/inventory"] });

  test("F13·D1 409이면 입력값과 최신 재고를 비교하고 최신 값으로 다시 저장할 수 있다", async ({
    page,
    check,
  }) => {
    await page.goto("/admin.html");
    await signIn(page, "MD");
    await page.getByRole("button", { name: "상품 관리", exact: true }).click();
    await page.getByRole("button", { name: option }).click();
    const stock = page.getByLabel("옵션 재고");
    await stock.fill("7");
    const session = await page.evaluate(() =>
      localStorage.getItem("afternoon.session.v1"),
    );
    const changed = await page.request.post("/api/admin/inventory", {
      headers: { "x-shop-session": session ?? "", "x-admin-demo": "1" },
      data: { key: "matcha-financier/box4", before: 2, qty: 4 },
    });
    expect(changed.ok()).toBe(true);
    await page.getByRole("button", { name: "재고 저장" }).click();
    await expect(page.locator("#message")).toHaveAttribute(
      "data-state",
      "error",
    );
    await expect(
      page.getByText("입력한 재고 7개 · 최신 재고 4개"),
    ).toBeFocused();
    await expect(stock).toHaveValue("7");
    await check(page, "inventory-conflict");
    await page.getByRole("button", { name: "최신 값으로 다시 편집" }).click();
    await expect(stock).toHaveValue("4");
    await expect(stock).toBeFocused();
    await stock.fill("7");
    await page.getByRole("button", { name: "재고 저장" }).click();
    await expect(
      page.getByText("재고를 저장했습니다. 4개 → 7개"),
    ).toBeFocused();
  });
});
