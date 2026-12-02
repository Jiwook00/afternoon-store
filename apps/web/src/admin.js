import { art, brands, products } from "@afternoon/catalog";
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
function button(label, work) {
  const node = element("button", label);
  node.type = "button";
  node.onclick = () => perform(work);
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
async function perform(work) {
  task.inert = toolbar.inert = true;
  message.textContent = "";
  try {
    await work();
  } catch (error) {
    if (error.status === 401) accounts();
    message.textContent = error.message;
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
    scope: "상품·재고와 편성은 MD 담당입니다.",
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
  menu.textContent = role === "MD" ? "상품·재고" : "주문";
  menu.onclick = () => perform(() => openWorkspace());
  const merch = document.querySelector("#merch");
  merch.hidden = role !== "MD";
  merch.onclick = () =>
    perform(() => {
      clearDestination();
      return merchEditor({ api, section, perform, message, updateShop });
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
      return await orderDetail(destination.order);
    } catch (error) {
      if (error.status !== 404) throw error;
      await dashboard();
      message.textContent = error.message;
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
async function openWorkspace(filter) {
  clearDestination();
  return role === "MD" ? inventory(filter) : orders(filter);
}
async function dashboard() {
  const summary = await api("tasks");
  if (!destination?.order || role === "CS") clearDestination();
  const rows = [
    ["dispatch", summary.dispatch, "냉장 " + summary.cold + "건 포함"],
    ["tracking", summary.tracking],
    ["inquiry", summary.inquiry],
    ["low", summary.low],
  ];
  if (summary.payment) rows.unshift(["payment", summary.payment]);
  const list = element("ul");
  list.className = "worklist";
  for (const [filter, count, hint] of rows) {
    const job = jobs[filter];
    const row = element("li");
    const link = element(
      "button",
      job.label + " " + count + (filter === "low" ? "개 옵션" : "건"),
    );
    link.type = "button";
    link.onclick = () =>
      role === job.role
        ? perform(() => openWorkspace(filter))
        : askSwitch(link, { role: job.role, filter }, job.reason, job.place);
    if (hint) link.append(element("small", hint));
    if (role !== job.role) {
      const owner = element("small", job.role + " 담당 · 전환 필요");
      owner.className = "owner";
      link.append(owner);
    }
    row.append(link);
    list.append(row);
  }
  section("오늘 할 일", list);
}

const orderFilters = [
  ["all", "전체", () => true],
  ["payment", "결제 확인 필요", (o) => o.stage === "승인 확인 중"],
  ["dispatch", "출고 대기", (o) => o.stage === "결제완료"],
  ["tracking", "송장 등록 대기", (o) => o.stage === "배송준비중"],
  ["inquiry", "미처리 문의", (o) => o.inquiry && !o.closed],
  ["shipping", "배송중", (o) => o.stage === "배송중"],
  ["delivered", "배송완료", (o) => o.stage === "배송완료"],
  ["canceled", "취소완료", (o) => o.stage === "취소완료"],
];
const stageLabel = (stage) =>
  stage === "승인 확인 중" ? "결제 확인 필요" : stage;
function table(headers) {
  const grid = element("table");
  const head = grid.createTHead().insertRow();
  for (const label of headers) {
    const cell = element("th", label);
    cell.scope = "col";
    head.append(cell);
  }
  const wrapper = element("div");
  wrapper.className = "tablewrap";
  wrapper.append(grid);
  return { wrapper, body: grid.createTBody() };
}
function cells(row, values) {
  for (const value of values) row.insertCell().append(value);
}
function options(select, choices) {
  for (const [value, label] of choices) select.add(new Option(label, value));
}
async function orders(filter = "all") {
  const records = await api("orders");
  const control = element("label", "주문 상태 ");
  const select = element("select");
  options(select, orderFilters);
  select.value = filter;
  control.append(select);
  const grid = table(["주문", "상태", "수령인", "출고 정보"]);
  const empty = element("p", "해당하는 주문이 없습니다.");
  function draw() {
    grid.body.replaceChildren();
    const match = orderFilters.find(([key]) => key === select.value)[2];
    for (const order of records.filter(match)) {
      const name = button(
        order.items[0].name +
          (order.items.length > 1
            ? " 외 " + (order.items.length - 1) + "종"
            : ""),
        () => orderDetail(order.id, select.value),
      );
      name.className = "text-button";
      name.setAttribute("aria-label", name.textContent + " 주문 " + order.id);
      const reference = element("div");
      reference.append(
        name,
        element("small", order.id),
        element("small", date(order.created)),
      );
      cells(grid.body.insertRow(), [
        reference,
        stageLabel(order.stage),
        order.recipient,
        [
          order.cold && "냉장",
          order.giftBag && "쇼핑백",
          order.inquiry && !order.closed && "문의",
        ]
          .filter(Boolean)
          .join(" · ") || "—",
      ]);
    }
    grid.wrapper.hidden = !grid.body.rows.length;
    empty.hidden = !grid.wrapper.hidden;
  }
  select.onchange = draw;
  section("주문 목록", control, grid.wrapper, empty);
  draw();
}
function orderAction(item, label, action, filter) {
  return button(label, async () => {
    const path = "orders/" + item.id;
    const result = await api(path + "/action", {
      action,
      tracking: action === "ship" ? "SAMPLE-" + item.id.slice(0, 8) : undefined,
    });
    updateShop();
    await orderDetail(item.id, filter);
    message.textContent =
      action === "recover"
        ? "승인 대조 완료 · 출고 등록 " + result.dispatch + "건"
        : label + " 처리 완료";
  });
}
async function orderDetail(id, filter = "all") {
  const path = "orders/" + id;
  const [item, records] = await Promise.all([api(path), api(path + "/audit")]);
  destination = { order: id };
  history.replaceState(null, "", "?order=" + encodeURIComponent(id));
  const caption = element("p", id);
  caption.className = "reference";
  const shipping = element(
    "p",
    [
      stageLabel(item.stage),
      item.tracking && "송장 " + item.tracking,
      item.cold && "냉장 포장",
      item.giftBag && "쇼핑백",
    ]
      .filter(Boolean)
      .join(" · "),
  );
  const items = element("ul");
  for (const line of item.items)
    items.append(
      element("li", line.name + " · " + line.label + " × " + line.qty),
    );
  const actions = element("div");
  actions.className = "actions";
  const states = {
    결제완료: ["배송 준비 시작", "pack"],
    배송준비중: ["샘플 송장 등록 · 배송 시작", "ship"],
    배송중: ["배송 완료 처리", "deliver"],
    "승인 확인 중": ["승인 대조·복구", "recover"],
  };
  if (states[item.stage])
    actions.append(orderAction(item, ...states[item.stage], filter));
  if (item.stage === "결제완료" && item.method !== "toss")
    actions.append(
      orderAction(item, "주문 취소 · 가상 환불", "cancel", filter),
    );
  if (item.inquiry && !item.closed) {
    actions.append(
      button("문의 처리 완료", async () => {
        await api(path + "/resolve", {});
        await orderDetail(id, filter);
        message.textContent = "문의를 처리했습니다.";
      }),
    );
  }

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
  showAudit(records);
  form.onsubmit = (event) => {
    event.preventDefault();
    void perform(async () => {
      const data = await api(path + "/address", { reason: reason.value });
      showAudit(await api(path + "/audit"));
      if (reveal.open) showRecipient(data);
      message.textContent = "열람 사유를 기록했습니다.";
    });
  };
  reveal.ontoggle = () => {
    if (!reveal.open) showRecipient(item);
  };

  const back = button("주문 목록", () => openWorkspace(filter));
  const orderSummary = [
    back,
    caption,
    shipping,
    items,
    element("p", "결제 금액 " + money(item.total)),
  ];
  if (item.refund) {
    orderSummary.push(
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
  }
  if (item.inquiry)
    orderSummary.push(
      element("p", item.inquiry + (item.closed ? " · 처리 완료" : " · 미처리")),
    );
  section(
    "주문 상세",
    ...orderSummary,
    actions,
    element("h2", "수령 정보"),
    recipient,
    reveal,
    element("h2", "개인정보 열람 기록"),
    audit,
  );
}

function stockLabel(item) {
  if (item.sale !== "판매중") return saleLabel(item.sale);
  if (item.stock === 0) return "품절";
  if (item.stock <= 2) return "품절 임박";
  return "판매중";
}
async function inventory(filter) {
  const records = await api("inventory");
  const controls = element("label", "재고 범위 ");
  const select = element("select");
  options(select, [
    ["all", "전체"],
    ["low", "품절·품절 임박"],
  ]);
  select.value = filter === "low" ? "low" : "all";
  controls.append(select);
  const groups = element("div");
  function draw() {
    groups.replaceChildren();
    for (const brand of brands) {
      const items = records.filter(
        (item) =>
          item.brand === brand.id &&
          (select.value !== "low" ||
            ["품절", "품절 임박"].includes(stockLabel(item))),
      );
      if (!items.length) continue;
      const title = element("h2", brand.name);
      const grid = table(["상품", "옵션", "재고", "판매 상태"]);
      for (const item of items) {
        const open = button(item.product, () =>
          inventoryEditor(item, select.value),
        );
        open.className = "text-button brand-mark";
        open.dataset.brand = brand.id;
        open.setAttribute(
          "aria-label",
          item.product + " " + item.option + " 수정",
        );
        cells(grid.body.insertRow(), [
          open,
          item.option,
          item.stock + "개",
          stockLabel(item),
        ]);
      }
      groups.append(title, grid.wrapper);
    }
    if (!groups.children.length)
      groups.append(element("p", "해당하는 옵션이 없습니다."));
  }
  select.onchange = draw;
  section("상품·재고", controls, groups);
  draw();
}
function inventoryEditor(item, filter) {
  const back = button("상품·재고 목록", () => inventory(filter));
  const qty = element("input");
  Object.assign(qty, {
    type: "number",
    min: 0,
    max: 999,
    required: true,
    value: item.stock,
  });
  const qtyLabel = element("label", "옵션 재고 ");
  qtyLabel.append(qty);
  const stockForm = element("form");
  stockForm.append(qtyLabel, element("button", "재고 저장"));
  stockForm.onsubmit = (event) => {
    event.preventDefault();
    void perform(async () => {
      const result = await api("inventory", {
        key: item.key,
        before: item.stock,
        qty: qty.valueAsNumber,
      });
      updateShop();
      inventoryEditor({ ...item, stock: result.stock }, filter);
      message.textContent =
        "재고를 저장했습니다. " + item.stock + "개 → " + result.stock + "개";
    });
  };
  const sale = element("select");
  options(
    sale,
    ["판매중", "판매중지", "숨김"].map((value) => [value, saleLabel(value)]),
  );
  sale.value = item.sale;
  const saleLabelNode = element("label", "상품 전체 판매 상태 ");
  saleLabelNode.append(sale);
  const saleForm = element("form");
  saleForm.append(saleLabelNode, element("button", "판매 상태 저장"));
  saleForm.onsubmit = (event) => {
    event.preventDefault();
    void perform(async () => {
      const result = await api("sale", {
        product: item.productId,
        before: item.sale,
        status: sale.value,
      });
      updateShop();
      inventoryEditor({ ...item, sale: result.sale }, filter);
      message.textContent = "판매 상태를 저장했습니다.";
    });
  };

  const preview = element("div");
  preview.className = "productPreview";
  preview.innerHTML = art(
    products.find((product) => product.id === item.productId),
  );
  preview.append(
    element("strong", item.product),
    element("span", money(item.price)),
    element("span", stockLabel(item) + " · " + item.stock + "개"),
  );
  section(
    item.product + " · " + item.option,
    back,
    stockForm,
    saleForm,
    element("h2", "상점 미리보기"),
    preview,
  );
}
async function restore() {
  try {
    await enter((await api("session")).role);
  } catch (error) {
    accounts();
    if (error.status !== 401) message.textContent = error.message;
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
