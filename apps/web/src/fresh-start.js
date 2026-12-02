// 새 체험 시작: 장바구니·주문·재고·편성을 처음 상태로 되돌리는 진입점.
// 실수로 누르지 않게 화면 안에서 한 번 더 묻고, 확인하면 새 체험 공간으로 다시 연다.
// @ts-check
import { startFresh } from "./session.js";

/**
 * @param {object} options
 * @param {HTMLButtonElement} options.trigger 고유 ID가 붙은 확인 줄 열기 버튼
 * @param {HTMLElement} options.host 확인 줄을 붙일 곳
 * @param {string} options.note 확인하면 어디로 가는지 알리는 문장
 * @param {string} options.to 확인한 뒤 다시 열 주소
 */
export function mountFreshStart({ trigger, host, note, to }) {
  const box = document.createElement("div");
  box.className = "freshConfirm";
  box.setAttribute("role", "group");
  box.id = `${trigger.id}-confirm`;
  box.hidden = true;

  const title = document.createElement("b");
  title.id = `${trigger.id}-title`;
  title.textContent = "체험을 처음 상태로 되돌릴까요?";
  box.setAttribute("aria-labelledby", title.id);

  const text = document.createElement("span");
  text.className = "freshText";
  text.textContent = `담아 둔 장바구니, 주문, 바꿔 둔 재고·편성이 모두 지워지고 샘플 주문 7건이 있는 처음 상태로 돌아갑니다. ${note}`;

  const actions = document.createElement("div");
  actions.className = "freshActions";
  const ok = document.createElement("button");
  ok.type = "button";
  ok.className = "button small primary";
  ok.textContent = "처음부터 다시 시작";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "button small";
  cancel.textContent = "취소";
  actions.append(ok, cancel);

  box.append(title, text, actions);
  host.append(box);
  trigger.setAttribute("aria-controls", box.id);
  trigger.setAttribute("aria-expanded", "false");

  /** @param {boolean} returnFocus */
  function close(returnFocus) {
    box.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (returnFocus) trigger.focus();
  }

  trigger.addEventListener("click", () => {
    if (!box.hidden) {
      close(true);
      return;
    }
    box.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    // 되돌릴 수 없는 쪽이 아니라 취소에 포커스를 둔다
    cancel.focus();
  });
  cancel.addEventListener("click", () => {
    close(true);
  });
  ok.addEventListener("click", () => {
    startFresh();
    // 이 탭은 저장소 변경 알림을 받지 않으므로 직접 다시 연다(다른 탭은 알림으로 바뀐다)
    location.assign(to);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !box.hidden) close(true);
  });
  document.addEventListener("click", (event) => {
    const target = event.target;
    if (box.hidden || !(target instanceof Node)) return;
    if (!box.contains(target) && !trigger.contains(target)) close(false);
  });
}
