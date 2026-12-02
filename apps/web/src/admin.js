import { art, brands, products } from "@afternoon/catalog";
import { detailEditor } from "./admin-detail.js";
import { merchEditor } from "./admin-merch.js";
import { mountFreshStart } from "./fresh-start.js";
import { currentSession, newId, sessionKey } from "./session.js";

const task = document.querySelector("#task");
const toolbar = document.querySelector("#toolbar");
const message = document.querySelector("#message");
const orderParam = new URLSearchParams(location.search).get("order");
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
let destination = uuid.test(orderParam) ? { order: orderParam } : null;
let role;

const money = (value) => value.toLocaleString("ko-KR") + "원";
const date = (value) => new Date(value).toLocaleString("ko-KR");
const saleLabel = (value) => (value === "판매중지" ? "품절" : value);

function element(tag, label) {
  const node = document.createElement(tag);
  if (label !== undefined) node.textContent = label;
  return node;
}
function button(label, work, busy) {
  const node = element("button", label);
  node.type = "button";
  node.onclick = () => perform(work, busy);
  return node;
}
function section(title, ...content) {
  task.replaceChildren(element("h1", title), ...content);
}
function updateShop() {
  localStorage.setItem("afternoon.shop-update.v1", newId());
}
async function api(path, body) {
  const response = await fetch("/api/admin/" + path, {
    method: body ? "POST" : "GET",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      "x-admin-demo": "1",
      "x-shop-session": currentSession(),
    },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Object.assign(
      new Error(data.message || "요청을 처리하지 못했습니다."),
      {
        status: response.status,
      },
    );
  return data;
}
/** 작업이 끝나 화면이 다시 열리면 포커스를 옮길 곳. 작업 중에는 화면이 inert라 바로 옮길 수 없다 */
let focusAfter = null;
/** 상태 줄: 불러오는 중·저장 중(busy), 실패(error), 완료(done)를 글자와 색으로 구별한다 */
function say(text, state = "") {
  message.textContent = text;
  message.dataset.state = state;
}
const saving = "저장 중입니다.";
async function perform(work, busy = "불러오는 중입니다.") {
  task.inert = toolbar.inert = true;
  say(busy, "busy");
  try {
    await work();
    if (message.textContent === busy) say("");
    else message.dataset.state = "done";
  } catch (error) {
    if (error.status === 401) accounts();
    say("처리하지 못했습니다. " + error.message, "error");
  } finally {
    task.inert = toolbar.inert = false;
    focusAfter?.focus();
    focusAfter = null;
  }
}

// ── 역할 선택과 샘플 인증(F9) ───────────────────────────────────────────
const roles = {
  MD: {
    title: "MD · 상품과 재고",
    work: "재고와 판매 상태를 확인하고 상점 홈의 진열과 문구를 편성합니다.",
    exampleTitle: "한 상 편성 예시",
    example:
      "품절 임박 옵션을 확인하고 ‘말차와 얼 그레이’ 한 상에 담을 상품과 순서를 고릅니다.",
    product: "matcha-financier",
    scope: "상품 관리와 편성은 MD 담당입니다.",
  },
  CS: {
    title: "CS · 주문과 배송",
    work: "결제를 확인하고 주문을 출고하며 고객 문의를 처리합니다.",
    exampleTitle: "냉장 출고 예시",
    example: "냉장 포장이 필요한 발효 버터 주문을 골라 배송 준비를 시작합니다.",
    product: "butter",
    scope: "주문·배송 업무는 CS 담당입니다.",
  },
};
/** 오늘 할 일의 업무. 다른 역할이 고르면 담당과 이유를 먼저 묻는다(F10) */
const jobs = {
  payment: {
    role: "CS",
    label: "결제 확인 필요",
    reason: "결제 확인은 CS 담당입니다.",
    place: "결제 확인 필요 목록",
  },
  dispatch: {
    role: "CS",
    label: "출고 대기",
    reason: "출고 처리는 CS 담당입니다.",
    place: "출고 대기 목록",
  },
  tracking: {
    role: "CS",
    label: "송장 등록 대기",
    reason: "송장 등록은 CS 담당입니다.",
    place: "송장 등록 대기 목록",
  },
  inquiry: {
    role: "CS",
    label: "미처리 문의",
    reason: "문의 처리는 CS 담당입니다.",
    place: "미처리 문의 목록",
  },
  low: {
    role: "MD",
    label: "품절·품절 임박",
    reason: "재고 관리는 MD 담당입니다.",
    place: "품절·품절 임박 목록",
  },
};
/** 샘플 인증함 코드의 유효시간. 서버(admin-auth.service)와 같은 3분 */
const codeMinutes = 3;
const expiredNote =
  "코드 유효시간 " + codeMinutes + "분이 지났습니다. 코드를 다시 받아 주세요.";
const wrongNote =
  "코드가 맞지 않습니다. 인증함의 코드를 확인하거나 코드를 다시 받아 주세요.";
let inboxTimer;
let cards = {};

/** 인증하면 무엇이 열리는지. 목적지가 없으면 그 역할의 오늘 할 일이다 */
function landing(account) {
  if (destination?.order)
    return account === "CS"
      ? "이 주문이 바로 열립니다"
      : "MD 오늘 할 일이 열립니다";
  if (destination?.filter && destination.role === account)
    return jobs[destination.filter].place + "이 열립니다";
  return account + " 오늘 할 일이 열립니다";
}
function accounts() {
  clearInterval(inboxTimer);
  toolbar.hidden = true;
  if (switchAsk.open) switchAsk.close();
  const first = destination?.order ? "CS" : (destination?.role ?? "MD");
  const lead = element(
    "p",
    destination?.order
      ? "주문 " +
          destination.order.slice(0, 8) +
          " 상세는 CS 업무입니다. CS로 로그인하면 " +
          landing("CS") +
          "."
      : destination?.role
        ? destination.role + "로 로그인하면 " + landing(destination.role) + "."
        : "역할을 고르면 샘플 인증함으로 코드가 옵니다. 로그인하면 그 역할의 오늘 할 일이 열립니다.",
  );
  lead.className = "lead";
  const grid = element("div");
  grid.className = "roleCards";
  cards = {};
  for (const account of first === "CS" ? ["CS", "MD"] : ["MD", "CS"])
    grid.append(roleCard(account, Boolean(destination) && account === first));
  section("체험 계정 선택", lead, grid);
}
function roleCard(account, recommended) {
  const info = roles[account];
  const card = element("article");
  card.className = "roleCard";
  card.setAttribute("aria-labelledby", "role-" + account);
  const head = element("div");
  head.className = "roleHead";
  const thumb = element("div");
  thumb.className = "roleArt";
  thumb.innerHTML = art(products.find((item) => item.id === info.product));
  const title = element("h2", info.title);
  title.id = "role-" + account;
  head.append(thumb, title);
  const example = element("div");
  example.className = "roleExample";
  example.append(
    element("strong", info.exampleTitle),
    element("p", info.example),
  );
  const get = button(account + " 코드 받기", () => sendCode(account));
  if (recommended) get.className = "primary";
  const slot = element("div");
  card.append(head, element("p", info.work), example, get, slot);
  cards[account] = { get, slot };
  return card;
}
/** 코드 발급 → 샘플 인증함 수신 → 입력란에 자동 입력. 다른 카드의 코드는 이 발급으로 무효가 된다 */
async function sendCode(account) {
  await api("login", { role: account });
  const { code } = await api("inbox");
  const expires = Date.now() + codeMinutes * 60_000;
  clearInterval(inboxTimer);
  for (const parts of Object.values(cards)) {
    parts.slot.replaceChildren();
    parts.get.hidden = false;
  }
  const { get, slot } = cards[account];
  get.hidden = true;

  const box = element("section");
  box.className = "inbox";
  box.setAttribute("aria-labelledby", "inbox-title");
  const heading = element("h3", "샘플 인증함");
  heading.id = "inbox-title";
  const received = element("p");
  const digits = element("strong", code);
  digits.className = "code";
  received.append(account + " 인증 코드 ", digits);
  const form = element("form");
  const label = element("label", "인증 코드 ");
  const input = element("input");
  Object.assign(input, {
    value: code,
    inputMode: "numeric",
    autocomplete: "one-time-code",
    maxLength: 6,
    required: true,
  });
  input.className = "codeInput";
  label.append(input);
  const submit = element("button", account + "로 로그인");
  submit.className = "primary";
  form.append(label, submit);
  const timer = element("p");
  timer.className = "timer";
  const alert = element("p");
  alert.className = "problems";
  alert.setAttribute("role", "alert");
  alert.hidden = true;
  const again = button("코드 다시 받기", () => sendCode(account));
  again.hidden = true;
  box.append(
    heading,
    received,
    element("small", "실제 운영에서는 이 코드가 담당자 휴대폰·메일로 갑니다."),
    form,
    timer,
    alert,
    again,
  );
  slot.append(box);

  const problem = (note) => {
    alert.hidden = again.hidden = false;
    alert.textContent = note;
  };
  const tick = () => {
    const left = Math.max(0, Math.ceil((expires - Date.now()) / 1000));
    timer.textContent = left
      ? "남은 시간 " +
        Math.floor(left / 60) +
        ":" +
        String(left % 60).padStart(2, "0")
      : "코드 만료";
    if (left) return;
    clearInterval(inboxTimer);
    problem(expiredNote);
  };
  tick();
  inboxTimer = setInterval(tick, 1000);

  form.onsubmit = (event) => {
    event.preventDefault();
    void perform(async () => {
      if (Date.now() >= expires) {
        problem(expiredNote);
        focusAfter = again;
        return;
      }
      if (!/^\d{6}$/.test(input.value)) {
        problem("인증 코드 여섯 자리를 입력해 주세요.");
        focusAfter = input;
        return;
      }
      let identity;
      try {
        identity = await api("verify", { code: input.value });
      } catch (error) {
        if (error.status !== 401) throw error;
        problem(wrongNote);
        focusAfter = input;
        return;
      }
      clearInterval(inboxTimer);
      await enter(identity.role);
    });
  };
  focusAfter = submit;
}

// ── 역할 전환(F10) ──────────────────────────────────────────────────────
const switchAsk = document.querySelector("#switchAsk");
let switchOpener = null;
let switchTarget = null;
/** 다른 역할의 업무를 고르면 담당과 이유를 먼저 보인다. 취소하면 화면을 건드리지 않는다 */
function askSwitch(opener, target, reason, place) {
  switchOpener = opener;
  switchTarget = target;
  document.querySelector("#switchReason").textContent = reason;
  document.querySelector("#switchTitle").textContent =
    target.role + "로 전환할까요?";
  document.querySelector("#switchNext").textContent =
    "전환하면 " +
    role +
    " 로그인이 끝나고, " +
    target.role +
    " 샘플 인증 뒤 " +
    place +
    "이 열립니다.";
  document.querySelector("#switchGo").textContent = target.role + "로 전환";
  switchAsk.showModal();
}
document.querySelector("#switchStay").onclick = () => switchAsk.close();
switchAsk.addEventListener("close", () => {
  if (switchTarget) switchOpener?.focus();
  switchOpener = switchTarget = null;
});
document.querySelector("#switchGo").onclick = () => {
  const target = switchTarget;
  switchTarget = null;
  switchAsk.close();
  void perform(() => {
    clearDestination();
    destination = target;
    accounts();
    return sendCode(target.role);
  });
};

async function signOut() {
  await api("logout", {});
  accounts();
}
async function enter(account) {
  role = account;
  toolbar.hidden = false;
  document.querySelector("#currentRole").textContent = "현재 역할 " + role;
  const menu = document.querySelector("#workspace");
  menu.textContent = role === "MD" ? "상품 관리" : "주문";
  menu.onclick = () => perform(() => openWorkspace());
  const merch = document.querySelector("#merch");
  merch.hidden = role !== "MD";
  merch.onclick = () =>
    perform(() => {
      clearDestination();
      return merchEditor({ api, section, perform, message, updateShop });
    });
  const detailMerch = document.querySelector("#detailMerch");
  detailMerch.hidden = role !== "MD";
  detailMerch.onclick = () =>
    perform(() => {
      clearDestination();
      return detailEditor({ api, section, perform, message, updateShop });
    });
  const switcher = document.querySelector("#switch");
  const other = role === "MD" ? "CS" : "MD";
  switcher.textContent = other + "로 전환";
  switcher.onclick = () =>
    askSwitch(
      switcher,
      { role: other },
      roles[other].scope,
      other + " 오늘 할 일",
    );
  document.querySelector("#home").onclick = () => perform(dashboard);
  document.querySelector("#logout").onclick = () => perform(signOut);

  if (destination?.order && role === "CS") {
    try {
      return await orders({}, destination.order);
    } catch (error) {
      if (error.status !== 404) throw error;
      await dashboard();
      say(error.message, "error");
      return;
    }
  }
  if (destination?.filter && destination.role === role) {
    return openWorkspace(destination.filter);
  }
  return dashboard();
}
function clearDestination() {
  destination = null;
  if (location.search) history.replaceState(null, "", location.pathname);
}
/** 오늘 할 일에서 고른 업무를 연다. CS 필터는 문자열(`dispatch`) 또는 `{ status, cold }` */
async function openWorkspace(filter) {
  clearDestination();
  if (role === "MD") return inventory(filter);
  return orders(typeof filter === "string" ? { status: filter } : filter);
}

// ── 오늘 할 일(F11): 현재 역할 → 내 업무별 건수 → 다른 역할 업무 ─────────
async function dashboard() {
  const [summary, stock] = await Promise.all([
    api("tasks"),
    role === "MD" ? api("inventory") : null,
  ]);
  if (!destination?.order || role === "CS") clearDestination();
  const hints = {
    payment: "승인 대조 전에는 출고할 수 없습니다",
    dispatch: summary.cold ? "냉장 " + summary.cold + "건 포함" : "",
  };
  if (stock) {
    const labels = stock.map(stockLabel);
    const count = (label) => labels.filter((value) => value === label).length;
    hints.low = "품절 " + count("품절") + " · 임박 " + count("품절 임박");
  }
  const keys = Object.keys(jobs);
  const mine = keys.filter((key) => jobs[key].role === role);
  const rest = keys.filter((key) => jobs[key].role !== role);
  const done = mine.every((key) => !summary[key]);

  function row(key) {
    const job = jobs[key];
    const count = summary[key];
    const item = element("li");
    const link = element(
      "button",
      job.label + " " + count + (key === "low" ? "개 옵션" : "건"),
    );
    link.type = "button";
    link.onclick = () =>
      role === job.role
        ? perform(() => openWorkspace(key))
        : askSwitch(
            link,
            { role: job.role, filter: key },
            job.reason,
            job.place,
          );
    const hint = count ? hints[key] : "남은 업무 없음";
    if (hint) link.append(element("small", hint));
    if (role !== job.role) {
      const owner = element("small", job.role + " 담당 · 전환 필요");
      owner.className = "owner";
      link.append(owner);
    }
    item.append(link);
    if (key === "dispatch" && role === "CS") {
      item.className = "split";
      item.append(
        button("냉장만 보기 " + summary.cold + "건", () =>
          openWorkspace({ status: "dispatch", cold: true }),
        ),
      );
    }
    return item;
  }
  function group(title, keysOf, tag) {
    const box = element("section");
    const heading = element("h2", title);
    heading.id = "work-" + (tag === "ol" ? "mine" : "rest");
    box.setAttribute("aria-labelledby", heading.id);
    const list = element(tag);
    list.className = "worklist";
    list.append(...keysOf.map(row));
    box.append(heading, list);
    return box;
  }
  section(
    "오늘 할 일",
    group("내 업무 · " + role, mine, "ol"),
    ...(done
      ? [element("p", "오늘 " + role + " 업무를 모두 마쳤습니다.")]
      : []),
    group("다른 역할 업무", rest, "ul"),
  );
}

// ── CS 주문(F12): 필터 목록 옆(390px은 아래)에 주문 상세 ──────────────────
/** [값, 이름, 조건, 업무를 마쳤을 때 안내의 주어] */
const orderFilters = [
  ["all", "전체", () => true],
  [
    "payment",
    "결제 확인 필요",
    (o) => o.stage === "승인 확인 중",
    "결제 확인 필요 주문을",
  ],
  ["dispatch", "출고 대기", (o) => o.stage === "결제완료", "출고 대기 주문을"],
  [
    "tracking",
    "송장 등록 대기",
    (o) => o.stage === "배송준비중",
    "송장 등록 대기 주문을",
  ],
  ["inquiry", "미처리 문의", (o) => o.inquiry && !o.closed, "미처리 문의를"],
  ["shipping", "배송중", (o) => o.stage === "배송중"],
  ["delivered", "배송완료", (o) => o.stage === "배송완료"],
  ["canceled", "취소완료", (o) => o.stage === "취소완료"],
];
const stageLabel = (stage) =>
  stage === "승인 확인 중" ? "결제 확인 필요" : stage;
/** 지금 단계에서 할 수 있는 처리와 그 이유 */
const nextSteps = {
  "승인 확인 중": [
    "승인 결과를 대조하기 전에는 출고할 수 없습니다.",
    ["승인 대조·복구", "recover"],
  ],
  결제완료: [
    "포장 지시대로 포장한 뒤 배송 준비를 시작합니다.",
    ["배송 준비 시작", "pack"],
  ],
  배송준비중: [
    "샘플 송장을 등록하면 배송이 시작되고 고객 주문 내역도 배송중이 됩니다.",
    ["샘플 송장 등록 · 배송 시작", "ship"],
  ],
  배송중: [
    "배송이 끝나면 배송 완료로 바꿉니다.",
    ["배송 완료 처리", "deliver"],
  ],
  배송완료: ["배송이 끝난 주문입니다. 남은 처리가 없습니다."],
  취소완료: ["취소한 주문입니다. 남은 처리가 없습니다."],
};
function options(select, choices) {
  for (const [value, label] of choices) select.add(new Option(label, value));
}
const shortDate = (value) =>
  new Date(value).toLocaleDateString("ko-KR", {
    month: "numeric",
    day: "numeric",
  });
/**
 * 주문 목록과 상세를 한 화면에 그린다.
 * @param {{ status?: string, cold?: boolean, query?: string }} [view] 필터
 * @param {string | null} [selected] 연 주문
 * @param {{ done?: string, focus?: "detail" | "list", from?: string }} [after] 처리 결과와 옮길 포커스
 */
async function orders(view = {}, selected = null, after = {}) {
  const state = { status: "all", cold: false, query: "", ...view };
  const path = "orders/" + selected;
  const [records, item, accessLog] = await Promise.all([
    api("orders"),
    selected ? api(path) : null,
    selected ? api(path + "/audit") : null,
  ]);
  if (selected) {
    destination = { order: selected };
    history.replaceState(null, "", "?order=" + encodeURIComponent(selected));
  } else clearDestination();

  const heading = element("h1", "주문 목록");
  heading.id = "orders-title";
  const select = element("select");
  options(
    select,
    orderFilters.map(([key, label, match]) => [
      key,
      label + " " + records.filter(match).length + "건",
    ]),
  );
  select.value = state.status;
  const statusLabel = element("label", "주문 상태 ");
  statusLabel.append(select);
  const cold = element("input");
  cold.type = "checkbox";
  cold.checked = state.cold;
  const coldLabel = element("label");
  coldLabel.className = "check";
  coldLabel.append(cold, "냉장만 보기");
  const search = element("input");
  Object.assign(search, {
    type: "search",
    value: state.query,
    placeholder: "주문번호·상품명",
  });
  const searchLabel = element("label", "주문 검색 ");
  searchLabel.append(search);
  const filters = element("div");
  filters.className = "filters";
  filters.append(statusLabel, coldLabel, searchLabel);
  const count = element("p");
  count.className = "count";
  count.setAttribute("aria-live", "polite");
  const list = element("ul");
  list.className = "orderPicks";
  list.setAttribute("aria-label", "필터된 주문");
  const empty = element("div");
  empty.className = "empty";

  function draw() {
    Object.assign(state, {
      status: select.value,
      cold: cold.checked,
      query: search.value.trim(),
    });
    const [, label, match, noun] = orderFilters.find(
      ([key]) => key === state.status,
    );
    const base = records.filter((o) => match(o) && (!state.cold || o.cold));
    const query = state.query.toLowerCase();
    const shown = base.filter(
      (o) =>
        !query ||
        o.id.startsWith(query) ||
        o.items.some((line) => line.name.toLowerCase().includes(query)),
    );
    list.replaceChildren(...shown.map(pickRow));
    list.hidden = !shown.length;
    count.textContent =
      (state.cold ? "냉장 " : "") + label + " " + shown.length + "건";
    const name = (state.cold ? "냉장 " : "") + (noun ?? label + " 주문을");
    empty.replaceChildren();
    if (!base.length)
      empty.append(
        element(
          "p",
          noun
            ? name + " 모두 처리했습니다."
            : name.slice(0, -1) + "이 없습니다.",
        ),
      );
    else if (!shown.length) {
      const clear = element("button", "검색어 지우기");
      clear.type = "button";
      clear.onclick = () => {
        search.value = "";
        draw();
        search.focus();
      };
      empty.append(
        element(
          "p",
          "‘" +
            state.query +
            "’에 맞는 주문이 없습니다. 검색어를 바꾸거나 지워 주세요.",
        ),
        clear,
      );
    }
  }
  function pickRow(order) {
    const row = element("li");
    const pick = element("button");
    pick.type = "button";
    pick.className = "orderPick";
    pick.dataset.order = order.id;
    if (order.id === selected) pick.setAttribute("aria-current", "true");
    pick.append(
      element(
        "strong",
        order.items[0].name +
          (order.items.length > 1
            ? " 외 " + (order.items.length - 1) + "종"
            : ""),
      ),
      element(
        "span",
        [
          stageLabel(order.stage),
          order.cold && "냉장",
          order.giftBag && "쇼핑백",
          order.inquiry && !order.closed && "문의",
        ]
          .filter(Boolean)
          .join(" · "),
      ),
      element(
        "small",
        [order.recipient, order.id.slice(0, 8), shortDate(order.created)].join(
          " · ",
        ),
      ),
    );
    pick.onclick = () =>
      perform(() => orders(state, order.id, { focus: "detail" }));
    row.append(pick);
    return row;
  }
  select.onchange = cold.onchange = search.oninput = draw;
  draw();

  const pane = element("div");
  pane.className = "orderList";
  pane.setAttribute("aria-labelledby", heading.id);
  pane.append(heading, filters, count, list, empty);
  const desk = element("div");
  desk.className = "orderDesk";
  desk.classList.toggle("open", Boolean(item));
  desk.append(
    pane,
    item
      ? orderDetail(item, accessLog, state, after.done)
      : Object.assign(
          element(
            "p",
            "주문을 고르면 결제 상태 → 포장 지시 → 다음 처리가 이 자리에 열립니다.",
          ),
          { className: "placeholder" },
        ),
  );
  task.replaceChildren(desk);

  if (after.focus === "detail")
    focusAfter = after.done
      ? desk.querySelector(".result")
      : desk.querySelector("#detail-title");
  if (after.focus === "list")
    focusAfter =
      list.querySelector(`[data-order="${CSS.escape(after.from ?? "")}"]`) ??
      select;
}

/** 주문번호·결제 상태 → 포장 지시 → 다음 처리 → 수령 정보 → 열람 기록 */
function orderDetail(item, accessLog, view, done) {
  const path = "orders/" + item.id;
  const box = element("section");
  box.className = "orderDetail";
  box.setAttribute("aria-labelledby", "detail-title");
  const back = button("주문 목록", () =>
    orders(view, null, { focus: "list", from: item.id }),
  );
  const title = element("h2", "주문 상세");
  title.id = "detail-title";
  title.tabIndex = -1;
  const reference = element("p", "주문번호 " + item.id);
  reference.className = "reference";

  const payment = element(
    "p",
    item.stage === "승인 확인 중"
      ? "결제 확인 필요 · 승인 결과 대조 전 · " + money(item.total)
      : item.stage === "취소완료"
        ? "가상 환불 완료 · " + money(item.refund?.amount ?? item.total)
        : "결제 완료 · " +
          (item.method === "toss" ? "토스 테스트 결제" : "가상 결제") +
          " · " +
          money(item.total),
  );
  payment.className = item.stage === "승인 확인 중" ? "flag" : "";
  const stage = element(
    "p",
    "주문 상태 " +
      [stageLabel(item.stage), item.tracking && "송장 " + item.tracking]
        .filter(Boolean)
        .join(" · "),
  );

  const packing = element("ul");
  packing.className = "packing";
  const notes = [
    item.cold && ["cold", "냉장 포장 · 아이스팩과 함께 냉장 상자에"],
    item.giftBag && ["gift", "쇼핑백 동봉 · 선물용 쇼핑백 1장"],
  ].filter(Boolean);
  if (!notes.length) notes.push(["plain", "상온 기본 포장"]);
  for (const [kind, text] of notes) {
    const note = element("li", text);
    note.dataset.kind = kind;
    packing.append(note);
  }
  const items = element("ul");
  for (const line of item.items)
    items.append(
      element("li", line.name + " · " + line.label + " × " + line.qty),
    );

  const [why, step] = nextSteps[item.stage] ?? ["남은 처리가 없습니다."];
  const actions = element("div");
  actions.className = "actions";
  const act = (label, run, report) =>
    button(
      label,
      async () => {
        const result = await run();
        updateShop();
        await orders(view, item.id, { focus: "detail", done: report(result) });
      },
      saving,
    );
  const change = ([label, action]) =>
    act(
      label,
      () =>
        api(path + "/action", {
          action,
          tracking:
            action === "ship" ? "SAMPLE-" + item.id.slice(0, 8) : undefined,
        }),
      (result) =>
        action === "recover"
          ? "승인 대조 완료 · 출고 등록 " + result.dispatch + "건"
          : label + " 완료",
    );
  if (step) {
    const main = change(step);
    main.className = "primary";
    actions.append(main);
  }
  if (item.stage === "결제완료" && item.method !== "toss")
    actions.append(change(["주문 취소 · 가상 환불", "cancel"]));
  const next = [];
  if (done) {
    const result = element("p", done);
    result.className = "result";
    result.tabIndex = -1;
    next.push(result);
  }
  next.push(element("p", why));
  if (item.refund)
    next.push(
      element(
        "p",
        "가상 환불 " +
          money(item.refund.amount) +
          " · 재고 복구 " +
          item.refund.items
            .map((line) => line.name + " " + line.label + " " + line.qty + "개")
            .join(", "),
      ),
    );
  if (item.inquiry) {
    next.push(
      element(
        "p",
        "고객 문의 " +
          item.inquiry +
          (item.closed ? " · 처리 완료" : " · 미처리"),
      ),
    );
    if (!item.closed)
      actions.append(
        act(
          "문의 처리 완료",
          () => api(path + "/resolve", {}),
          () => "문의 처리 완료",
        ),
      );
  }
  if (actions.children.length) next.push(actions);

  const recipient = element("p");
  const reveal = element("details");
  const form = element("form");
  const label = element("label", "열람 사유 ");
  const reason = element("select");
  reason.required = true;
  options(reason, [
    ["", "선택해 주세요"],
    ["배송지 확인 요청", "배송지 확인 요청"],
    ["배송지 변경 문의", "배송지 변경 문의"],
  ]);
  label.append(reason);
  form.append(label, element("button", "사유 기록 후 열람"));
  reveal.append(element("summary", "수령인·샘플 주소 확인"), form);
  const showRecipient = (data) => {
    recipient.textContent = "수령인 " + data.recipient + " · " + data.address;
  };
  showRecipient(item);
  const audit = element("ul");
  audit.setAttribute("aria-label", "열람 기록");
  function showAudit(entries) {
    audit.replaceChildren(
      ...entries.map((entry) =>
        element(
          "li",
          [date(entry.created), entry.account, entry.field, entry.reason].join(
            " · ",
          ),
        ),
      ),
    );
    if (!entries.length) audit.append(element("li", "열람 기록 0건"));
  }
  showAudit(accessLog);
  form.onsubmit = (event) => {
    event.preventDefault();
    void perform(async () => {
      const data = await api(path + "/address", { reason: reason.value });
      showAudit(await api(path + "/audit"));
      if (reveal.open) showRecipient(data);
      say(
        "열람 사유를 기록했습니다. 원문은 이 화면에만 보이고 다시 열면 가려집니다.",
      );
    }, saving);
  };
  reveal.ontoggle = () => {
    if (!reveal.open) showRecipient(item);
  };

  box.append(
    back,
    title,
    reference,
    element("h3", "결제 상태"),
    payment,
    stage,
    element("h3", "포장 지시"),
    packing,
    items,
    element("h3", "다음 처리"),
    ...next,
    element("h3", "수령 정보"),
    recipient,
    reveal,
    element("h3", "개인정보 열람 기록"),
    audit,
  );
  return box;
}

function stockLabel(item) {
  if (item.sale !== "판매중") return saleLabel(item.sale);
  if (item.stock === 0) return "품절";
  if (item.stock <= 2) return "품절 임박";
  return "정상";
}

async function inventory(filter, from) {
  let records = await api("inventory");
  let selected;
  const pane = element("section");
  pane.className = "orderList";
  pane.setAttribute("aria-label", "상품 목록");

  const controls = element("label", "재고 범위 ");
  const select = element("select");
  options(select, [
    ["all", "전체"],
    ["low", "품절·품절 임박"],
    ["nearly", "품절 임박"],
  ]);
  select.value = filter ?? "all";
  if (!select.value) select.value = "all";
  controls.append(select);
  const count = element("p");
  count.className = "count";
  count.setAttribute("aria-live", "polite");
  const groups = element("div");
  pane.append(controls, count, groups);
  const desk = element("div");
  desk.className = "orderDesk";
  const placeholder = element(
    "p",
    "옵션을 고르면 이 자리에서 재고와 판매 상태를 편집할 수 있습니다.",
  );
  placeholder.className = "placeholder";
  desk.append(pane, placeholder);

  function draw() {
    const low = records.filter((item) =>
      ["품절", "품절 임박"].includes(stockLabel(item)),
    );
    const shown =
      select.value === "all"
        ? records
        : select.value === "low"
          ? low
          : low.filter((item) => stockLabel(item) === "품절 임박");
    groups.replaceChildren();
    count.textContent = shown.length + "개 옵션";
    if (!shown.length) {
      groups.append(
        element(
          "p",
          select.value !== "all" && !low.length
            ? "품절·품절 임박 옵션을 모두 처리했습니다."
            : "선택한 재고 범위에 맞는 옵션이 없습니다.",
        ),
      );
    }

    for (const product of products) {
      const items = shown.filter((item) => item.productId === product.id);
      if (!items.length) continue;
      const card = element("article");
      card.className = "inventoryProduct";
      const photo = element("div");
      photo.className = "inventoryThumb";
      photo.innerHTML = art(product);
      const info = element("div");
      const brand = brands.find((brand) => brand.id === product.brand);
      info.append(
        element("small", brand.name),
        element("h2", product.name),
        element("p", "판매 상태 · " + items[0].sale),
      );
      for (const item of items) {
        const open = button("", () => {
          selected = item.key;
          const editor = inventoryEditor(
            item,
            () => inventory(select.value, item.key),
            reconcile,
          );
          desk.lastElementChild.replaceWith(editor);
          desk.classList.add("open");
          draw();
          focusAfter = editor.querySelector("h2");
        });
        open.className = "orderPick";
        open.dataset.option = item.key;
        open.setAttribute(
          "aria-label",
          item.product + " " + item.option + " 수정",
        );
        if (item.key === selected) open.setAttribute("aria-current", "true");
        const stock = element("span", item.stock + "개 · " + stockLabel(item));
        stock.id = "stock-" + item.key;
        open.setAttribute("aria-describedby", stock.id);
        open.append(element("strong", item.option), stock);
        info.append(open);
      }
      card.append(photo, info);
      groups.append(card);
    }
  }

  function reconcile(item, field, value) {
    records = records.map((row) =>
      (
        field === "sale"
          ? row.productId === item.productId
          : row.key === item.key
      )
        ? { ...row, [field]: value }
        : row,
    );
    draw();
  }

  select.onchange = draw;
  draw();
  section("상품 관리", desk);
  if (from)
    focusAfter =
      groups.querySelector(`[data-option="${CSS.escape(from)}"]`) ?? select;
}

function inventoryEditor(item, backToList, reconcile) {
  const box = element("section");
  box.className = "orderDetail inventoryEditor";
  box.setAttribute("aria-labelledby", "inventory-title");
  const title = element("h2", item.product + " · " + item.option);
  title.id = "inventory-title";
  title.tabIndex = -1;
  const summary = element("p");
  function updateSummary() {
    summary.textContent =
      "판매 상태 " +
      item.sale +
      " · " +
      item.stock +
      "개 · " +
      stockLabel(item);
  }
  updateSummary();

  const qty = element("input");
  Object.assign(qty, {
    type: "number",
    min: 0,
    max: 999,
    required: true,
    value: item.stock,
  });
  const sale = element("select");
  options(
    sale,
    ["판매중", "판매중지", "숨김"].map((value) => [value, value]),
  );
  sale.value = item.sale;

  function edit(field, control, label, saveLabel, path, payload, describe) {
    const form = element("form");
    const inputLabel = element("label", label + " ");
    inputLabel.append(control);
    const feedback = element("div");
    feedback.className = "inventoryFeedback";
    feedback.hidden = true;
    form.append(
      inputLabel,
      Object.assign(element("button", saveLabel), { className: "primary" }),
      feedback,
    );

    function showFeedback(text, className) {
      const result = element("p", text);
      result.className = className;
      result.tabIndex = -1;
      feedback.replaceChildren(result);
      feedback.hidden = false;
      focusAfter = result;
    }

    function apply(value) {
      item = { ...item, [field]: value };
      control.value = value;
      updateSummary();
      reconcile(item, field, value);
    }

    form.onsubmit = (event) => {
      event.preventDefault();
      if (task.inert) return;
      void perform(async () => {
        feedback.hidden = true;
        const before = item[field];
        const proposed =
          field === "stock" ? control.valueAsNumber : control.value;
        try {
          const result = await api(path, { before, ...payload(proposed) });
          updateShop();
          apply(result[field]);
          showFeedback(
            saveLabel.replace(" 저장", "를 저장했습니다. ") +
              describe(before) +
              " → " +
              describe(result[field]),
            "result",
          );
        } catch (error) {
          if (error.status !== 409) throw error;
          const latest = (await api("inventory")).find(
            (row) => row.key === item.key,
          )[field];
          showFeedback(
            "입력한 " +
              describe(proposed, true) +
              " · 최신 " +
              describe(latest, true),
            "flag",
          );
          feedback.append(
            button("최신 값으로 다시 편집", () => {
              apply(latest);
              feedback.hidden = true;
              focusAfter = control;
            }),
          );
          throw new Error(
            "다른 곳에서 값이 바뀌었습니다. 최신 값으로 다시 편집해 주세요.",
            {
              cause: error,
            },
          );
        }
      }, saving);
    };
    return form;
  }

  const preview = element("div");
  preview.className = "productPreview";
  preview.innerHTML = art(
    products.find((product) => product.id === item.productId),
  );
  preview.append(element("span", money(item.price)));
  box.append(
    button("상품 목록", backToList),
    title,
    summary,
    edit(
      "stock",
      qty,
      "옵션 재고",
      "재고 저장",
      "inventory",
      (qty) => ({ key: item.key, qty }),
      (value, named) => (named ? "재고 " : "") + value + "개",
    ),
    edit(
      "sale",
      sale,
      "상품 전체 판매 상태",
      "판매 상태 저장",
      "sale",
      (status) => ({ product: item.productId, status }),
      (value, named) => (named ? "판매 상태 " : "") + value,
    ),
    element("h3", "상점 미리보기"),
    preview,
  );
  return box;
}
async function restore() {
  try {
    await enter((await api("session")).role);
  } catch (error) {
    accounts();
    if (error.status !== 401) say(error.message, "error");
  }
}
window.addEventListener("pageshow", () => void restore());
window.addEventListener("storage", (event) => {
  if (event.key === sessionKey) location.reload();
});

const freshStart = document.querySelector("#freshStart");
const freshHost = document.querySelector(".masthead .page");
if (freshStart && freshHost) {
  mountFreshStart({
    trigger: freshStart,
    host: freshHost,
    note: "확인하면 관리자 로그인도 풀려 계정 선택부터 다시 시작합니다.",
    to: "/admin.html",
  });
}
