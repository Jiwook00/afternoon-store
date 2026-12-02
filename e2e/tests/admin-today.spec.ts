import { expect, test } from "../support/fixtures";
import { currentRole, signIn } from "../support/flows";
import type { Page } from "@playwright/test";

/** 오늘 할 일의 업무 묶음. 내 업무가 먼저, 다른 역할 업무가 뒤다 */
const myWork = (page: Page) => page.getByRole("region", { name: /^내 업무/ });
const otherWork = (page: Page) =>
  page.getByRole("region", { name: "다른 역할 업무" });
/** 필터를 거친 주문 목록 */
const picked = (page: Page) => page.getByRole("list", { name: "필터된 주문" });
const home = (page: Page) =>
  page
    .getByRole("navigation", { name: "관리자 메뉴" })
    .getByRole("button", { name: "오늘 할 일" });

test("F11 CS 오늘 할 일은 내 업무를 먼저 1·2(냉장 1)·1·1 순서로 보이고, 각 항목이 그 조건의 주문 목록을 연다(D8)", async ({
  page,
  check,
}) => {
  await page.goto("/admin.html");
  await signIn(page, "CS");
  await expect(page.getByRole("heading", { name: "오늘 할 일" })).toBeVisible();

  // 현재 역할 → 내 업무 → 다른 역할 업무 순서
  const mine = myWork(page);
  await expect(mine).toHaveAccessibleName("내 업무 · CS");
  const jobs = mine.getByRole("button");
  await expect(jobs).toHaveText([
    /^결제 확인 필요 1건/,
    /^출고 대기 2건.*냉장 1건 포함/,
    /^냉장만 보기 1건/,
    /^송장 등록 대기 1건/,
    /^미처리 문의 1건/,
  ]);
  await expect(otherWork(page).getByRole("button")).toHaveText([
    /^품절·품절 임박 \d+개 옵션.*MD 담당 · 전환 필요/,
  ]);
  // 두 폭 모두 내 업무가 위에 있다
  const mineBox = await mine.boundingBox();
  const otherBox = await otherWork(page).boundingBox();
  expect(mineBox && otherBox && mineBox.y < otherBox.y).toBe(true);
  await check(page, "cs-today");

  // 각 항목은 그 조건의 목록을 연다. 건수와 목록의 주문 수가 같다
  const cases: [RegExp, string, boolean, number][] = [
    [/^결제 확인 필요/, "payment", false, 1],
    [/^출고 대기/, "dispatch", false, 2],
    [/^냉장만 보기/, "dispatch", true, 1],
    [/^송장 등록 대기/, "tracking", false, 1],
    [/^미처리 문의/, "inquiry", false, 1],
  ];
  for (const [name, status, cold, count] of cases) {
    await home(page).click();
    await mine.getByRole("button", { name }).click();
    await expect(
      page.getByRole("heading", { name: "주문 목록" }),
    ).toBeVisible();
    await expect(page.getByLabel("주문 상태")).toHaveValue(status);
    await expect(page.getByLabel("냉장만 보기")).toBeChecked({
      checked: cold,
    });
    await expect(picked(page).getByRole("listitem")).toHaveCount(count);
  }
  await check(page, "cs-inquiry-list");
});

test("F11 MD 오늘 할 일은 품절·품절 임박 옵션 수가 먼저이고, 누르면 같은 수의 옵션이 걸러진 목록이 열린다", async ({
  page,
  check,
}) => {
  await page.goto("/admin.html");
  await signIn(page, "MD");

  const low = myWork(page).getByRole("button", { name: /^품절·품절 임박/ });
  await expect(myWork(page)).toHaveAccessibleName("내 업무 · MD");
  await expect(low).toHaveText(
    /^품절·품절 임박 \d+개 옵션.*품절 \d+ · 임박 \d+/,
  );
  const count = Number(
    /(\d+)개 옵션/.exec((await low.textContent()) ?? "")?.[1],
  );
  expect(count).toBeGreaterThan(0);
  // CS 업무는 담당과 전환 필요를 함께 보인다
  const others = otherWork(page).getByRole("button");
  await expect(others).toHaveCount(4);
  for (const text of await others.allTextContents())
    expect(text).toContain("CS 담당 · 전환 필요");
  await check(page, "md-today");

  await low.click();
  await expect(page.getByRole("heading", { name: "상품 관리" })).toBeVisible();
  await expect(page.getByLabel("재고 범위")).toHaveValue("low");
  await expect(
    page
      .getByRole("region", { name: "상품 목록" })
      .getByRole("button", { name: / 수정$/ }),
  ).toHaveCount(count);
  await expect(currentRole(page)).toHaveText("현재 역할 MD");
  await check(page, "md-low");
});
